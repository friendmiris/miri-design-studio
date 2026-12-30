import {tagOriginal} from "/functional-source.js?v=9";
// Import a user-selected Chrome "Webpage, Complete" folder. No network requests.
const FILE_MAX=3_000_000,TOTAL_MAX=15_000_000;
const normalize=path=>{const parts=[];for(const p of path.replace(/\\/g,'/').split('/')){if(!p||p==='.')continue;if(p==='..'){if(!parts.length)return '';parts.pop();}else parts.push(p);}return parts.join('/');};
const dirname=path=>path.split('/').slice(0,-1).join('/');
const readData=file=>new Promise((resolve,reject)=>{let r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=reject;r.readAsDataURL(file);});
const mime=path=>({png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',gif:'image/gif',webp:'image/webp',svg:'image/svg+xml',bmp:'image/bmp',avif:'image/avif',woff:'font/woff',woff2:'font/woff2',ttf:'font/ttf',otf:'font/otf'})[path.split('.').pop().toLowerCase()];
export async function importSavedWebsite(files,progress=()=>{}){
 const map=new Map([...files].map(f=>[normalize(f.webkitRelativePath||f.name),f]));
 const htmls=[...map.keys()].filter(p=>/\.html?$/i.test(p)).sort((a,b)=>a.split('/').length-b.split('/').length);
 if(!htmls.length)throw Error('선택한 폴더에 HTML 파일이 없어요.');
 const main=htmls[0],near=htmls.filter(p=>p.split('/').length===main.split('/').length);if(near.length>1)throw Error('HTML 파일이 여러 개 있어요. 가져올 웹페이지 하나만 들어 있는 전용 폴더를 선택해주세요.');
 if(map.get(main).size>FILE_MAX)throw Error('HTML은 3MB 이하로 저장한 페이지를 선택해주세요.');
 const originalHtml=tagOriginal(await map.get(main).text()),doc=new DOMParser().parseFromString(originalHtml,'text/html'),cache=new Map();let total=0,missing=0;
 function resolve(url,base){let clean=String(url).trim().replace(/^['"]|['"]$/g,'');if(!clean||/^(?:[a-z][a-z0-9+.-]*:|\/\/|\/|#)/i.test(clean))return '';try{clean=decodeURIComponent(clean.split(/[?#]/)[0]);}catch{}const key=normalize(dirname(base)+'/'+clean);return map.has(key)?key:'';}
 async function asset(url,base){if(/^data:(image|font)\//i.test(url))return url;if(url.startsWith('#'))return url;let key=resolve(url,base),f=map.get(key),type=mime(key||'');if(!f||!type){missing++;return '';}if(cache.has(key))return cache.get(key);if(f.size>FILE_MAX||total+f.size>TOTAL_MAX){missing++;return '';}total+=f.size;let val=await readData(new Blob([f],{type}));cache.set(key,val);return val;}
 async function css(source,base,depth=0){source=String(source).slice(0,2_000_000);const imports=[...source.matchAll(/@import\s+(?:url\(\s*(['"]?)(.*?)\1\s*\)|(['"])(.*?)\3)[^;]*;/gis)];for(const m of imports){const path=resolve(m[2]||m[4],base),file=map.get(path);let body='';if(depth<2&&file&&file.size<1_000_000)body=await css(await file.text(),path,depth+1);else missing++;source=source.replace(m[0],body);}const matches=[...source.matchAll(/url\(\s*(['"]?)(.*?)\1\s*\)/gis)];for(const m of matches){const val=await asset(m[2].trim(),base);source=source.replace(m[0],'url("'+val+'")');}return source;}
 progress('저장된 CSS와 이미지를 연결하는 중…');
 for(const el of [...doc.querySelectorAll('link[rel~="stylesheet"]')]){const key=resolve(el.getAttribute('href'),main),f=map.get(key);if(!f||f.size>2_000_000){missing++;el.remove();continue;}const style=doc.createElement('style');style.textContent=await css(await f.text(),key);if(el.media)style.media=el.media;el.replaceWith(style);}
 for(const el of [...doc.querySelectorAll('style')])el.textContent=await css(el.textContent,main);
 for(const el of [...doc.querySelectorAll('[style]')])el.setAttribute('style',await css(el.getAttribute('style'),main));
 for(const el of [...doc.querySelectorAll('img')]){const url=el.getAttribute('src')||el.getAttribute('data-src');if(url){const val=await asset(url,main);if(val)el.setAttribute('src',val);else el.removeAttribute('src');}el.removeAttribute('srcset');}
 doc.querySelectorAll('script,iframe,object,embed,base').forEach(e=>e.remove());doc.body.dataset.miriWeb='1';
 // Keep user-selected public client assets in their relative locations. Never include .env, hidden files or server source.
 const assets={},prefix=dirname(main)+'/',ext=/\.(?:js|mjs|css|png|jpe?g|gif|webp|svg|bmp|avif|ico|woff2?|ttf|otf|wasm|mp3|wav|ogg|mp4|webm)$/i;let originalBytes=0,assetMissing=0;
 for(const [path,file] of map){if(path===main||!path.startsWith(prefix)||!ext.test(path))continue;const relative=path.slice(prefix.length);if(relative.split('/').some(k=>k.startsWith('.')||/^(?:secret|credentials|private[-_]?key)/i.test(k)))continue;if(file.size>FILE_MAX||originalBytes+file.size>8_000_000){assetMissing++;continue;}try{assets[relative]=await readData(new Blob([file],{type:file.type||'application/octet-stream'}));originalBytes+=file.size;}catch{assetMissing++;}}
 return {htmlSource:'<!doctype html>\n'+doc.documentElement.outerHTML,originalHtml,assets,title:doc.title||map.get(main).name.replace(/\.html?$/i,''),missing,assetMissing};
}
