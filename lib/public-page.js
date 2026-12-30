// Small, bounded, unauthenticated public-site reader. Never forwards visitor credentials.
import https from 'node:https';
import { lookup } from 'node:dns/promises';
import { parse, serialize } from 'parse5';

const hosting = ['vercel.app','netlify.app','pages.dev','github.io','chatgpt.site','web.app','firebaseapp.com','onrender.com','surge.sh'];
const assetHosts = new Set(['fonts.googleapis.com','fonts.gstatic.com','cdn.jsdelivr.net','unpkg.com','cdnjs.cloudflare.com','images.unsplash.com']);
const maximumHtml = 1100000;
const maximumFile = 1200000;
const maximumBatch = 2400000;

function parseHttps(value) {
  if (typeof value !== 'string' || value.length > 4096) throw Error('올바른 HTTPS 주소를 입력해주세요.');
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443') || url.hostname.endsWith('.')) throw Error('공개 HTTPS 페이지만 가져올 수 있어요.');
  url.hash = '';
  return url;
}
export function publicPageUrl(value) {
  const url = parseHttps(value);
  if (!hosting.some(suffix => url.hostname.endsWith('.'+suffix)) && url.hostname !== 'example.com') throw Error('직접 URL 가져오기를 지원하지 않는 주소예요. HTML 파일 또는 브라우저 HTML 저장을 이용해주세요.');
  return url;
}
export function publicAssetUrl(value, base) {
  const url = parseHttps(value);
  if (url.origin !== base.origin && !assetHosts.has(url.hostname)) throw Error('다른 도메인의 이미지·스타일은 직접 가져올 수 없어요.');
  return url;
}
export function isPublicV4(address) {
  const a=address.split('.').map(Number);
  if(a.length!==4 || a.some(n=>!Number.isInteger(n)||n<0||n>255)) return false;
  const [x,y,z]=a;
  return !(x===0||x===10||x===127||x>=224||x===100&&y>=64&&y<=127||x===169&&y===254||x===172&&y>=16&&y<=31||x===192&&(y===168||y===0&&(z===0||z===2)||y===88&&z===99)||x===198&&(y===18||y===19||y===51&&z===100)||x===203&&y===0&&z===113);
}
async function publicIpv4(host, deadline) {
  let timer;
  try{
    const records=await Promise.race([lookup(host,{all:true,family:4}),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('DNS 연결 시간 초과')),Math.max(1,deadline-Date.now()));})]);
    if(!records.length||records.some(r=>!isPublicV4(r.address)))throw Error('공개 IP 주소를 확인하지 못했어요.');
    return records[0].address;
  }finally{clearTimeout(timer);}
}
async function readOnce(url, limit, accept, deadline) {
  const address=await publicIpv4(url.hostname,deadline);
  return await new Promise((resolve,reject)=>{
    const remaining=deadline-Date.now();
    if(remaining<1){reject(Error('가져오기 시간이 초과됐어요.'));return;}
    let timer;
    const req=https.request(url,{
      method:'GET',agent:false,
      headers:{Accept:accept,'Accept-Encoding':'identity','User-Agent':'MIRI-Design-Studio/1.0 (public static page import)'},
      lookup:(_host,opts,callback)=>opts.all?callback(null,[{address,family:4}]):callback(null,address,4)
    },res=>{
      const status=res.statusCode||0;
      if(status>=300&&status<400){res.destroy();resolve({redirect:res.headers.location,status});return;}
      if(status<200||status>=300){res.destroy();reject(Error('사이트가 HTTP '+status+' 응답을 반환했어요.'));return;}
      if(res.headers['content-encoding']&&res.headers['content-encoding']!=='identity'){res.destroy();reject(Error('압축 응답을 직접 가져올 수 없어요.'));return;}
      if(Number(res.headers['content-length']||0)>limit){res.destroy();reject(Error('파일이 너무 커요.'));return;}
      let size=0;const chunks=[];
      res.on('data',chunk=>{size+=chunk.length;if(size>limit){res.destroy(Error('파일이 너무 커요.'));return;}chunks.push(chunk);});
      res.on('end',()=>resolve({url,bytes:Buffer.concat(chunks),mime:String(res.headers['content-type']||'').split(';')[0].trim().toLowerCase()}));
      res.on('error',reject);
      res.on('aborted',()=>reject(Error('원본 사이트 연결이 중단됐어요.')));
    });
    timer=setTimeout(()=>req.destroy(Error('가져오기 시간이 초과됐어요.')),remaining);
    req.on('error',reject);req.on('close',()=>clearTimeout(timer));req.end();
  });
}
async function fetchBounded(initial, limit, check, accept, deadline) {
  let url=initial;
  for(let n=0;n<4;n++){
    const response=await readOnce(url,limit,accept,deadline);
    if(response.status){if(!response.redirect)throw Error('리디렉션 주소가 없어요.');url=check(new URL(response.redirect,url).href);continue;}
    return response;
  }
  throw Error('리디렉션이 너무 많아요.');
}
function visit(node, fn) {
  if(node.tagName) fn(node);
  for(const child of node.childNodes||[]) visit(child,fn);
  if(node.content) visit(node.content,fn);
}
const removeTags=new Set(['script','iframe','frame','object','embed','applet','base','template','noscript','foreignobject','video','audio','source','track']);
const noAttributes=new Set(['action','formaction','srcdoc','ping','target','autofocus','autoplay','poster','background','value','checked','selected']);
export function prepareMarkup(markup){
  const doc=parse(markup);let sequence=0;
  visit(doc,node=>{node.attrs=node.attrs.filter(a=>a.name!=='data-miri-node');node.attrs.push({name:'data-miri-node',value:'origin-'+(++sequence)});});
  const originalHtml=serialize(doc);
  const clean=parse(originalHtml);
  function scrub(parent){
    if(!parent.childNodes)return;
    parent.childNodes=parent.childNodes.filter(node=>{
      if(!node.tagName)return true;
      const tag=node.tagName.toLowerCase(),attrs=node.attrs||[];
      if(removeTags.has(tag)||tag==='meta'&&attrs.some(a=>a.name==='http-equiv'||a.name==='name'&&a.value.toLowerCase()==='refresh'))return false;
      const next=[];
      for(const attr of attrs){
        const name=attr.name.toLowerCase(),value=attr.value;
        if(name.startsWith('on')||noAttributes.has(name))continue;
        if(name==='srcset'){if(tag==='img')next.push({name:'data-web-srcset',value});continue;}
        if(name==='src'&&!/^data:image\/(png|jpeg|webp|gif|svg\+xml|bmp|avif);/i.test(value)){if(tag==='img')next.push({name:'data-web-src',value});continue;}
        if(name==='href'&&tag==='link'){next.push({name:'data-web-href',value});continue;}
        if((name==='href'||name==='xlink:href')&&tag!=='a'&&tag!=='area'&&!value.startsWith('#')&&!/^data:image\//i.test(value))continue;
        next.push(attr);
      }
      node.attrs=next;
      if(tag==='textarea')node.childNodes=[];
      scrub(node);return true;
    });
  }
  scrub(clean);
  return {html:serialize(clean),originalHtml};
}
export async function fetchPage(value,deadline){
  const result=await fetchBounded(publicPageUrl(value),maximumHtml,publicPageUrl,'text/html,application/xhtml+xml',deadline);
  if(!['text/html','application/xhtml+xml'].includes(result.mime))throw Error('HTML 웹페이지 주소를 입력해주세요.');
  const prepared=prepareMarkup(result.bytes.toString('utf8'));
  if(Buffer.byteLength(JSON.stringify(prepared),'utf8')>3800000)throw Error('HTML이 너무 커요. 브라우저 HTML 저장을 이용해주세요.');
  return {...prepared,url:result.url.href};
}
export async function fetchAssetBatch(value,targets,deadline){
  const base=publicPageUrl(value);
  if(!Array.isArray(targets)||targets.length>8)throw Error('이미지·스타일 요청 개수가 너무 많아요.');
  const results=Object.create(null);let used=0;
  for(let i=0;i<targets.length;i+=4){
    await Promise.all(targets.slice(i,i+4).map(async target=>{
      if(typeof target!=='string'||target.length>4096)return;
      try{
        const r=await fetchBounded(publicAssetUrl(target,base),maximumFile,v=>publicAssetUrl(v,base),'text/css,image/*,font/*,application/font-woff,application/octet-stream',deadline);
        const isCss=r.mime==='text/css';
        const isImage=/^image\/(png|jpeg|webp|gif|svg\+xml|bmp|avif|x-icon|vnd.microsoft.icon)$/.test(r.mime);
        const isFont=/^(font\/(woff2?|ttf|otf)|application\/(font-woff|x-font-ttf|x-font-opentype|vnd.ms-fontobject))$/.test(r.mime)||(r.mime==='application/octet-stream'&&/\.(woff2?|ttf|otf)$/i.test(r.url.pathname));
        if(!isCss&&!isImage&&!isFont)throw Error('지원하지 않는 파일 형식');
        const encoded=isCss?r.bytes.toString('utf8'):'data:'+(isFont&&r.mime==='application/octet-stream'?'font/woff2':r.mime)+';base64,'+r.bytes.toString('base64');
        const size=Buffer.byteLength(JSON.stringify(encoded),'utf8');if(used+size>maximumBatch)throw Error('파일 용량 한도를 넘었어요.');used+=size;
        results[target]={kind:isCss?'css':'data',value:encoded,url:r.url.href};
      }catch(e){results[target]={error:e.message||'가져오기 실패'};}
    }));
  }
  return results;
}
