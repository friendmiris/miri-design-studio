import {sanitizeHtml} from "/html-design.js?v=9";

const dataPattern=/^data:(?:image\/|font\/|application\/)/i;
const abs=(url,base)=>{try{const u=new URL(url,base);return u.protocol==="https:"?u.href:"";}catch{return "";}};
const cssUrlRe=/url\(\s*(['"]?)(.*?)\1\s*\)/gis;
const cssImports=/@import\s+(?:url\([^)]*\)|["'][^"']*["'])[^;]*;?/gi;
function cssUrls(css,base){return [...String(css).matchAll(cssUrlRe)].map(m=>m[2].trim()).filter(v=>!v.startsWith("#")&&!dataPattern.test(v)).map(v=>abs(v,base)).filter(Boolean);}
async function api(payload){
 const r=await fetch("/api/web-import",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...payload,authorized:true}),cache:"no-store"});
 let data;try{data=await r.json();}catch{throw Error("가져오기 서버에 연결하지 못했어요.");}
 if(!r.ok||data.error)throw Error(data.error||"웹사이트를 가져오지 못했어요.");
 return data;
}
function safeLink(url,base){if(!url)return "";if(url.startsWith("#"))return url;if(/^(mailto:|tel:)/i.test(url))return url;try{const parsed=new URL(url,base);return ["http:","https:"].includes(parsed.protocol)&&!parsed.username&&!parsed.password?parsed.href:"";}catch{return "";}}
export async function importWebsite(url,width,onProgress){
 onProgress("웹페이지 HTML을 읽고 있어요…");
 const result=await api({mode:"page",url});
 const doc=new DOMParser().parseFromString(result.html,"text/html"),base=result.url,cache=new Map();
 let attempts=0,total=0,missing=0,skipped=0;
 const load=async urls=>{
   const fresh=[...new Set(urls)].filter(u=>u&&!cache.has(u));
   const requested=fresh.slice(0,Math.max(0,50-attempts));skipped+=fresh.length-requested.length;
   for(let i=0;i<requested.length;i+=8){
     const targets=requested.slice(i,i+8);attempts+=targets.length;
     onProgress("스타일·이미지를 가져오는 중 ("+attempts+"개)…");
     const batch=await api({mode:"assets",url:base,targets});
     for(const u of targets){const a=batch.assets?.[u];if(a?.value&&total+a.value.length<17_000_000){cache.set(u,a);total+=a.value.length;}else{cache.set(u,null);missing++;}}
   }
   for(const u of fresh.slice(requested.length))cache.set(u,null);
 };
 const links=[...doc.querySelectorAll('link[rel~="stylesheet"]')];
 const styleLinks=links.map(el=>abs(el.getAttribute("data-web-href")||"",base));
 await load(styleLinks);
 for(let i=0;i<links.length;i++){
  const el=links[i],a=cache.get(styleLinks[i]);if(a?.kind==="css"){const style=doc.createElement("style");style.textContent=a.value;style.dataset.webCssBase=a.url;const media=el.getAttribute("media");if(media)style.media=media;el.replaceWith(style);}else el.remove();
 }
 doc.querySelectorAll("link,script,iframe,object,embed,base,template,noscript,meta[http-equiv],video,audio").forEach(n=>n.remove());
 const styles=[...doc.querySelectorAll("style,[style]")],images=[...doc.querySelectorAll("img")];
 const cssTargets=styles.flatMap(el=>cssUrls(el.tagName==="STYLE"?el.textContent:el.getAttribute("style"),el.dataset.webCssBase||base));
 const imgTargets=images.map(el=>{let src=el.getAttribute("src")||el.getAttribute("data-web-src")||el.getAttribute("data-src")||el.getAttribute("data-lazy-src")||"";if(!src){src=(el.getAttribute("data-web-srcset")||"").split(",")[0].trim().split(/\s+/)[0];}return dataPattern.test(src)?src:abs(src,base);});
 await load([...cssTargets,...imgTargets.filter(v=>!dataPattern.test(v))]);
 for(const el of styles){const styleBase=el.dataset.webCssBase||base,source=el.tagName==="STYLE"?el.textContent:el.getAttribute("style");const css=String(source).replace(cssImports,"").replace(cssUrlRe,(all,q,u)=>{u=u.trim();if(dataPattern.test(u)||u.startsWith("#"))return all;const a=cache.get(abs(u,styleBase));return a?.kind==="data"?'url("'+a.value+'")':'url("")';});if(el.tagName==="STYLE")el.textContent=css;else el.setAttribute("style",css);delete el.dataset.webCssBase;}
 images.forEach((el,i)=>{const src=imgTargets[i],asset=cache.get(src);if(dataPattern.test(src))el.setAttribute("src",src);else if(asset?.kind==="data"&&/^data:image\//.test(asset.value))el.setAttribute("src",asset.value);else{el.removeAttribute("src");el.dataset.miriMissingImage="1";}for(const k of ["data-web-src","data-web-srcset","srcset","loading","data-src","data-lazy-src"])el.removeAttribute(k);});
 for(const el of doc.querySelectorAll("a,area")){const link=safeLink(el.getAttribute("href"),base);if(link)el.setAttribute("href",link);else el.removeAttribute("href");}
 // Strip live form behavior and sensitive prefilled input values.
 doc.querySelectorAll("input,textarea,select").forEach(el=>{el.removeAttribute("value");el.removeAttribute("checked");if(el.tagName==="TEXTAREA")el.textContent="";el.removeAttribute("name");});
 doc.body.setAttribute("data-miri-web","1");doc.body.setAttribute("data-miri-web-width",String(width));
 let viewport=doc.querySelector("meta[name=viewport]");if(!viewport){viewport=doc.createElement("meta");viewport.name="viewport";doc.head.append(viewport);}viewport.content="width=device-width, initial-scale=1";
 const content=doc.body.textContent.trim();if(content.length<12&&!doc.body.querySelector("img[src],svg,canvas"))throw Error("이 사이트는 자바스크립트로 화면을 만드는 방식이에요. 브라우저 HTML 가져오기를 사용해주세요.");
 const htmlSource=sanitizeHtml("<!doctype html>\n"+doc.documentElement.outerHTML);
 const cleanUrl=new URL(base);cleanUrl.search="";cleanUrl.hash="";
 return {htmlSource,originalHtml:result.originalHtml,originalBase:base,title:doc.title.trim()||cleanUrl.hostname,sourceUrl:cleanUrl.href,missing:missing+skipped,assetCount:attempts};
}
// Executed only when the user manually runs the bookmark on their own page.
// No upload, login cookies, localStorage, or password values are copied.
async function captureRuntime(){
 if(!confirm("현재 사이트의 화면을 로컬 HTML 파일로 저장합니다. 본인 소유이거나 편집·재사용 허가를 받은 사이트에서만 사용하세요. 화면에 보이는 개인정보가 포함될 수 있으니 저장 전 확인해주세요."))return;
 const originals=[document.documentElement,...document.documentElement.querySelectorAll("*")],tree=document.documentElement.cloneNode(true),copies=[tree,...tree.querySelectorAll("*")];
 if(originals.length>5000){alert("페이지가 너무 복잡합니다. 필요한 하위 페이지에서 다시 실행해주세요.");return;}
 const body=tree.querySelector("body"),head=tree.querySelector("head");let skipped=0,total=0;const memo=new Map();
 const dataUrl=async value=>{
  if(!value)return "";if(value.startsWith("data:"))return value;
  let url;try{url=new URL(value,location.href).href;}catch{return "";}
  if(memo.has(url))return memo.get(url);if(memo.size>=70)return "";
  const task=(async()=>{try{if(!/^https?:/.test(url)||total>12_000_000)return "";const res=await fetch(url,{credentials:"omit",signal:AbortSignal.timeout(6000)});if(!res.ok)return "";if(Number(res.headers.get("content-length")||0)>2_000_000)return "";const blob=await res.blob();if(blob.size>2_000_000||!/^image\//.test(blob.type)&&!/^font\//.test(blob.type))return "";const data=await new Promise(ok=>{const reader=new FileReader();reader.onload=()=>ok(reader.result);reader.onerror=()=>ok("");reader.readAsDataURL(blob)});total+=String(data).length;return String(data);}catch{return "";}})();memo.set(url,task);return task;
 };
 // Computed styles preserve the visible page even when stylesheet CORS blocks
 // the source CSS. Layout remains native HTML, but snapshot responsiveness varies.
 const props=["display","position","top","right","bottom","left","width","height","min-width","min-height","max-width","max-height","margin","padding","box-sizing","overflow","overflow-x","overflow-y","float","clear","flex","flex-direction","flex-wrap","align-items","align-self","justify-content","gap","grid-template-columns","grid-template-rows","grid-column","grid-row","order","border","border-top","border-bottom","border-radius","box-shadow","background-color","background-image","background-size","background-position","background-repeat","color","font-family","font-size","font-weight","font-style","line-height","letter-spacing","text-align","text-decoration","text-transform","white-space","word-break","opacity","transform","transform-origin","z-index","object-fit","object-position","visibility","vertical-align"];
 const jobs=[];
 for(let i=0;i<originals.length;i++){
   const original=originals[i],copy=copies[i],tag=original.tagName.toLowerCase();if(i>0&&!tree.contains(copy))continue;if(tag==="input"&&String(original.type).toLowerCase()==="hidden"){copy.remove();continue;}
   for(const attr of [...copy.attributes])if(/^on/i.test(attr.name)||/^data-/i.test(attr.name)||["srcset","action","formaction","srcdoc","target","ping","autofocus","autoplay","value","checked","selected","name"].includes(attr.name.toLowerCase()))copy.removeAttribute(attr.name);
   if(["script","iframe","object","embed","base","link","style","template","noscript","video","audio","source","track","canvas"].includes(tag)){copy.remove();continue;}
   if(tag==="textarea")copy.textContent="";
   if(tag==="img"){const originalSrc=original.currentSrc||original.src;copy.removeAttribute("src");jobs.push(async()=>{const src=await dataUrl(originalSrc);if(src)copy.setAttribute("src",src);else skipped++;});}
   if(tag==="a"){try{const u=new URL(original.getAttribute("href")||"",location.href);if(["https:","http:","mailto:","tel:"].includes(u.protocol))copy.setAttribute("href",u.href);else copy.removeAttribute("href");}catch{copy.removeAttribute("href");}}
   if(i>0&&original instanceof HTMLElement&&tag!=="head"&&tag!=="meta"&&tag!=="title"){
    const s=getComputedStyle(original);if(tag!=="body"&&(s.display==="none"||original.hidden)){copy.remove();continue;}for(const prop of props){const v=s.getPropertyValue(prop);if(!v)continue;if(prop==="background-image"&&/url\(/i.test(v)){copy.style.setProperty(prop,"none");jobs.push(async()=>{const urls=[...v.matchAll(/url\(\s*(['"]?)(.*?)\1\s*\)/gi)];let output=v;for(const m of urls){const data=await dataUrl(m[2]);if(data)output=output.replace(m[0],'url("'+data+'")');else{output=output.replace(m[0],"none");skipped++;}}copy.style.setProperty(prop,output);});}else copy.style.setProperty(prop,v);}
    copy.style.setProperty("animation","none");copy.style.setProperty("transition","none");
    if(tag==="body"){copy.style.removeProperty("height");copy.style.removeProperty("width");copy.style.removeProperty("min-height");}
    // Native pseudo-elements often carry visible visual ornaments.
    for(const pseudo of ["::before","::after"]){const cs=getComputedStyle(original,pseudo),content=cs.content;if(content&&content!=="none"&&content!=="normal"&&/^["']/.test(content)&&tag!=="img"&&tag!=="input"){const span=document.createElement("span");span.textContent=content.slice(1,-1);for(const prop of props)if(prop!=="background-image")span.style.setProperty(prop,cs.getPropertyValue(prop));if(pseudo==="::before")copy.prepend(span);else copy.append(span);}}
   }
 }
 for(let i=0;i<jobs.length;i+=6)await Promise.all(jobs.slice(i,i+6).map(f=>f()));
 for(const e of tree.querySelectorAll("meta[http-equiv],meta[name=refresh]"))e.remove();
 const viewport=document.createElement("meta");viewport.name="viewport";viewport.content="width=device-width, initial-scale=1";head.append(viewport);body.dataset.miriWeb="1";body.dataset.miriWebWidth=String(innerWidth);
 // Prevent any script from being run in the file, even if a custom element is present.
 const security=document.createElement("meta");security.httpEquiv="Content-Security-Policy";security.content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; form-action 'none'; base-uri 'none'";head.prepend(security);
 const html="<!doctype html>\n"+tree.outerHTML;if(html.length>24_000_000){alert("HTML 파일이 너무 큽니다. 페이지를 나누어 주세요.");return;}
 const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([html],{type:"text/html;charset=utf-8"}));a.download=(document.title||location.hostname).replace(/[\\/:*?"<>|]/g,"_")+"-MIRI.html";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
 alert("HTML을 저장했어요. MIRI Design Studio에서 이 파일을 가져오세요."+ (skipped?" 일부 외부 이미지 "+skipped+"개는 생략됐어요.":""));
}
export const bookmarklet=()=> "javascript:"+encodeURIComponent("("+captureRuntime.toString()+")()");

export function demoWebsite(){
 return '<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>Studio Demo</title><meta name="viewport" content="width=device-width, initial-scale=1"><style>*{box-sizing:border-box}body{margin:0;font-family:Arial,"Malgun Gothic",sans-serif;background:#f7f7f2;color:#142b28}header{display:flex;justify-content:space-between;align-items:center;padding:24px 7%;border-bottom:1px solid #d6dfd6}nav{display:flex;gap:24px}a{color:inherit;text-decoration:none}main{padding:70px 7%}h1{font-size:clamp(42px,7vw,100px);line-height:1.05;letter-spacing:-.06em;margin:12px 0 24px}p{font-size:19px;line-height:1.7}section{display:grid;grid-template-columns:1fr 1fr;align-items:center;gap:60px}.hero-art{height:360px;display:flex;align-items:center;justify-content:center;background:#cfdfcb;border-radius:32px;position:relative;overflow:hidden}.orb{width:200px;height:200px;border-radius:50%;background:linear-gradient(150deg,#95aa75,#e1ecc8);box-shadow:20px 10px 80px #788960}.button{display:inline-block;padding:17px 28px;background:#183a33;color:#fff;border-radius:8px;font-weight:bold}.cards{margin-top:90px;display:grid;grid-template-columns:repeat(3,1fr);gap:18px}.card{padding:28px;background:white;border-radius:18px;border:1px solid #e0e6dc}.card h2{font-size:24px}footer{padding:36px 7%;border-top:1px solid #d6dfd6}@media(max-width:700px){header{display:block}nav{margin-top:16px;gap:12px}section{grid-template-columns:1fr;gap:30px}.hero-art{height:240px}.cards{grid-template-columns:1fr;margin-top:36px}main{padding-top:32px}}</style></head><body data-miri-web="1" data-miri-web-width="1280"><header><strong>EVERGREEN STUDIO</strong><nav><a href="#about">소개</a><a href="#program">프로그램</a><a href="mailto:hello@example.com">문의</a></nav></header><main><section id="about"><div><p style="color:#63835c;font-weight:bold;letter-spacing:.2em">CREATE · CONNECT · GROW</p><h1>새로운 나,<br>새로운 시작.</h1><p>하나의 아이디어가 더 나은 일상을 만드는 공간. 당신의 이야기를 함께 시작해요.</p><a class="button" href="#program">프로그램 살펴보기</a></div><div class="hero-art"><div class="orb"></div></div></section><div class="cards" id="program"><article class="card"><h2>Discover</h2><p>나의 가능성을 발견하는 시간</p></article><article class="card"><h2>Connect</h2><p>서로의 경험을 나누는 만남</p></article><article class="card"><h2>Grow</h2><p>작은 변화가 만드는 성장</p></article></div></main><footer>EVERGREEN STUDIO · 디자인 편집 예제</footer></body></html>';
}
export function staticHtml(source,title){
 const doc=new DOMParser().parseFromString(sanitizeHtml(source),"text/html");
 doc.querySelectorAll("*").forEach(el=>{for(const attr of [...el.attributes])if(attr.name.startsWith("data-miri-")||attr.name.startsWith("data-web-"))el.removeAttribute(attr.name);});
 doc.querySelectorAll("[contenteditable],script,meta[http-equiv]").forEach(el=>{if(el.tagName==="SCRIPT"||el.tagName==="META")el.remove();else el.removeAttribute("contenteditable");});
 if(!doc.title)doc.title=title||"MIRI Website";
 let viewport=doc.querySelector("meta[name=viewport]");if(!viewport){viewport=doc.createElement("meta");viewport.name="viewport";viewport.content="width=device-width, initial-scale=1";doc.head.append(viewport);}
 const meta=doc.createElement("meta");meta.httpEquiv="Content-Security-Policy";meta.content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; script-src 'none'; form-action 'none'; base-uri 'none'";doc.head.prepend(meta);
 return "<!doctype html>\n"+doc.documentElement.outerHTML;
}
const crcTable=Uint32Array.from({length:256},(_,i)=>{let c=i;for(let j=0;j<8;j++)c=(c&1)?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
function crc32(data){let c=0xffffffff;for(let i=0;i<data.length;i++)c=crcTable[(c^data[i])&255]^(c>>>8);return (c^0xffffffff)>>>0;}
export function makeZip(files){
 const enc=new TextEncoder(),parts=[],central=[];let pos=0,totalCentral=0;
 for(const [path,content] of Object.entries(files)){
  const name=enc.encode(path),bytes=typeof content==="string"?enc.encode(content):content,crc=crc32(bytes);
  const local=new Uint8Array(30+name.length),l=new DataView(local.buffer);l.setUint32(0,0x04034b50,true);l.setUint16(4,20,true);l.setUint16(6,0x800,true);l.setUint16(12,33,true);l.setUint32(14,crc,true);l.setUint32(18,bytes.length,true);l.setUint32(22,bytes.length,true);l.setUint16(26,name.length,true);local.set(name,30);parts.push(local,bytes);
  const cd=new Uint8Array(46+name.length),d=new DataView(cd.buffer);d.setUint32(0,0x02014b50,true);d.setUint16(4,20,true);d.setUint16(6,20,true);d.setUint16(8,0x800,true);d.setUint16(14,33,true);d.setUint32(16,crc,true);d.setUint32(20,bytes.length,true);d.setUint32(24,bytes.length,true);d.setUint16(28,name.length,true);d.setUint32(42,pos,true);cd.set(name,46);central.push(cd);pos+=local.length+bytes.length;totalCentral+=cd.length;
 }
 const end=new Uint8Array(22),e=new DataView(end.buffer);e.setUint32(0,0x06054b50,true);e.setUint16(8,central.length,true);e.setUint16(10,central.length,true);e.setUint32(12,totalCentral,true);e.setUint32(16,pos,true);
 return new Blob([...parts,...central,end],{type:"application/zip"});
}
export function deploymentPackage(pages,name){
 const files={};pages.forEach((p,i)=>{files["site/"+(i===0?"index.html":"page-"+(i+1)+".html")]=staticHtml(p.source,p.title||name);});
 files["site/vercel.json"]=JSON.stringify({framework:null,cleanUrls:false},null,2)+"\n";
 files["deploy-vercel.cmd"]='@echo off\r\nchcp 65001 >nul\r\ntitle MIRI Website - Vercel deploy\r\ncd /d "%~dp0site"\r\nwhere npx >nul 2>nul\r\nif errorlevel 1 (\r\n  echo Install Node.js LTS first: https://nodejs.org/\r\n  pause\r\n  exit /b 1\r\n)\r\necho Deploy this folder as a NEW Vercel project, or select an existing project only if you intend to replace it.\r\nchoice /M "Continue to Vercel CLI production deployment"\r\nif errorlevel 2 exit /b 0\r\ncall npx --yes vercel@latest deploy --prod\r\nif errorlevel 1 echo Deployment failed. Review the CLI error above.\r\npause\r\n';
 files["README.txt"]="MIRI WEBSITE DEPLOYMENT — "+name+"\r\n\r\n1. 압축을 풀고 site/index.html을 브라우저로 열어 최종 디자인을 확인합니다.\r\n2. Vercel (Windows): Node.js LTS를 설치한 후 deploy-vercel.cmd를 더블클릭합니다. Vercel CLI에서 로그인/프로젝트 선택을 진행하세요. 새 프로젝트를 권장합니다.\r\n   Mac/Linux: 터미널에서 site 폴더로 이동한 뒤 npx --yes vercel@latest deploy --prod 실행.\r\n   문서: https://vercel.com/docs/cli/deploy\r\n3. GitHub Pages: 새 저장소를 만들고 site 폴더 안의 파일을 저장소 루트에 업로드합니다. Settings > Pages에서 Deploy from a branch, main / (root)를 선택합니다. 공개 설정에 유의하세요.\r\n   문서: https://docs.github.com/en/pages/getting-started-with-github-pages/creating-a-github-pages-site\r\n4. 새 배포 주소를 MIRI Design Studio > 배포 탭에 등록할 수 있습니다.\r\n\r\n페이지별 파일: 첫 페이지 index.html, 두 번째부터 page-2.html, page-3.html 등.\r\n페이지 연결은 편집기에서 링크 주소를 해당 파일 이름으로 입력합니다.\r\n이 패키지는 정적 HTML입니다. 원본 로그인, 서버, 데이터베이스, JS 동작은 포함되지 않습니다. 공개 전 내용과 권리를 확인하세요.\r\n";
 return makeZip(files);
}
