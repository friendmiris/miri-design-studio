import { fetchPage, fetchAssetBatch } from '../lib/public-page.js';

const buckets = new Map();
let active = 0;
function consume(key) {
  const now=Date.now();
  for(const [k,v] of buckets)if(v.until<now)buckets.delete(k);
  if(buckets.size>=1000&&!buckets.has(key))return false;
  const entry=buckets.get(key)||{count:0,until:now+60000};
  if(entry.count>=40)return false;
  entry.count++;buckets.set(key,entry);return true;
}
export default async function handler(req,res){
  res.setHeader('Cache-Control','private, no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  const reply=(status,data)=>res.status(status).json(data);
  if(req.method!=='POST')return reply(405,{error:'POST 요청만 지원합니다.'});
  try{
    if(new URL(String(req.headers.origin||'')).host!==req.headers.host)return reply(403,{error:'동일한 작업실에서 요청해주세요.'});
  }catch{return reply(403,{error:'동일한 작업실에서 요청해주세요.'});}
  if(!String(req.headers['content-type']||'').includes('application/json')||Number(req.headers['content-length']||0)>65536)return reply(400,{error:'잘못된 요청입니다.'});
  let data;try{data=typeof req.body==='string'?JSON.parse(req.body):req.body;}catch{return reply(400,{error:'올바른 JSON 요청이 아닙니다.'});}
  if(!data||JSON.stringify(data).length>65536||data.authorized!==true)return reply(400,{error:'수정·재사용 권한을 확인해주세요.'});
  if(active>=8||!consume(String(req.headers['x-vercel-forwarded-for']||req.socket?.remoteAddress||'unknown')))return reply(429,{error:'요청이 많아요. 1분 뒤 다시 시도해주세요.'});
  active++;
  try{
    const deadline=Date.now()+12000;
    if(data.mode==='page')return reply(200,await fetchPage(data.url,deadline));
    if(data.mode==='assets')return reply(200,{assets:await fetchAssetBatch(data.url,data.targets,deadline)});
    return reply(400,{error:'지원하지 않는 요청입니다.'});
  }catch(e){return reply(400,{error:e.message||'웹페이지 가져오기 실패'});}
  finally{active--;}
}
