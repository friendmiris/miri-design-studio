// Keep the unexecuted original separate from the script-free visual editor.
// Only export the original on an explicit function-preserving download.
const parse=s=>new DOMParser().parseFromString(String(s||''),'text/html');
const html=d=>'<!doctype html>\n'+d.documentElement.outerHTML;
const key=e=>e?.getAttribute('data-miri-node')||'';
const index=d=>new Map([...d.querySelectorAll('[data-miri-node]')].map(e=>[key(e),e]));
const leaf=e=>e&&[...e.children].every(n=>n.tagName==='BR');
const pathOk=p=>typeof p==='string'&&p.length<=500&&!p.startsWith('/')&&!p.includes('\\')&&!p.split('/').some(x=>!x||x==='.'||x==='..'||x.startsWith('.'))&&!/[\x00-\x1f]/.test(p);
export function tagOriginal(source){
 const d=parse(source);let i=0;for(const el of [d.body,...d.body.querySelectorAll('*')])el.setAttribute('data-miri-node','origin-'+(++i));return html(d);
}
export function normalizeFunctional(value){
 if(!value||typeof value.original!=='string'||typeof value.baseline!=='string'||value.original.length>6_000_000||value.baseline.length>18_000_000)return null;
 const assets={};let size=value.original.length+value.baseline.length;
 for(const [name,data] of Object.entries(value.assets||{})){if(!pathOk(name)||typeof data!=='string'||!/^data:[^,]*;base64,/.test(data)||name.toLowerCase()==='index.html')continue;size+=data.length;if(size>23_000_000)return null;assets[name]=data;}
 if(size+value.baseline.length>26_000_000)return null;
 let base='';try{const u=new URL(value.baseUrl);if(u.protocol==='https:'&&!u.username&&!u.password){u.search='';u.hash='';base=u.href;}}catch{}
 return {original:value.original,baseline:value.baseline,baseUrl:base,assets,missing:Math.max(0,Math.min(500,Number(value.missing)||0))};
}
export function rememberFunctional(original,baseline,meta={}){return normalizeFunctional({original,baseline,...meta});}
function styles(oldEl,newEl,target){
 if(!oldEl.style||!newEl.style||!target.style)return;const keys=new Set([...Array.from(oldEl.style),...Array.from(newEl.style)]);for(const prop of keys){const val=newEl.style.getPropertyValue(prop),pri=newEl.style.getPropertyPriority(prop);if(val===oldEl.style.getPropertyValue(prop)&&pri===oldEl.style.getPropertyPriority(prop))continue;if(val)target.style.setProperty(prop,val,pri);else target.style.removeProperty(prop);}
}
function replaceLeaf(target,edited,d){
 const keep=[...target.childNodes].filter(n=>n.nodeType===1&&n.tagName!=='BR');
 if(!keep.length){target.replaceChildren(...[...edited.childNodes].filter(n=>n.nodeType===3||n.nodeType===1&&n.tagName==='BR').map(n=>d.importNode(n,true)));return;}
 // Keep embedded original script/template nodes, even if the editor cannot see them.
 for(const n of [...target.childNodes])if(n.nodeType===3||n.nodeType===1&&n.tagName==='BR')n.remove();
 target.prepend(...[...edited.childNodes].filter(n=>n.nodeType===3||n.nodeType===1&&n.tagName==='BR').map(n=>d.importNode(n,true)));
}
const editableAttrs=['src','href','alt','title','width','height','class','id','fill','stroke','viewBox'];
function copyChanges(prev,next,target,d){
 styles(prev,next,target);
 for(const attr of editableAttrs){const before=prev.getAttribute(attr),after=next.getAttribute(attr);if(before===after)continue;if(after===null)target.removeAttribute(attr);else target.setAttribute(attr,after);if(attr==='src'&&target.tagName==='IMG')target.removeAttribute('srcset');}
 if(leaf(prev)&&leaf(next)&&prev.innerHTML!==next.innerHTML)replaceLeaf(target,next,d);
}
function stripEditor(d){
 for(const el of d.querySelectorAll('*'))for(const attr of [...el.attributes])if(attr.name.startsWith('data-miri-')||attr.name.startsWith('data-web-'))el.removeAttribute(attr.name);
}
function absolutize(d,base){
 // Do not install a new <base> that would unexpectedly redirect local navigation and API calls.
 let root=base;const baseEl=d.querySelector('base[href]');if(baseEl){try{root=new URL(baseEl.getAttribute('href'),base).href;baseEl.setAttribute('href',root);}catch{}}
 const url=v=>{if(!v||/^(#|data:|blob:|mailto:|tel:|javascript:)/i.test(v))return v;try{const u=new URL(v,root);return /^https?:$/.test(u.protocol)?u.href:v;}catch{return v;}};
 for(const el of d.querySelectorAll('[src],[href],[poster]'))for(const a of ['src','href','poster'])if(el.hasAttribute(a)&&!(el.tagName==='BASE'&&a==='href'))el.setAttribute(a,url(el.getAttribute(a)));
 for(const el of d.querySelectorAll('style,[style]')){const css=el.tagName==='STYLE'?el.textContent:el.getAttribute('style');const rewritten=css.replace(/url\(\s*(['"]?)(.*?)\1\s*\)/gis,(all,q,v)=>'url("'+url(v.trim()).replace(/"/g,'%22')+'")');if(el.tagName==='STYLE')el.textContent=rewritten;else el.setAttribute('style',rewritten);}
 for(const el of d.querySelectorAll('[srcset]')){const v=el.getAttribute('srcset');if(v&&!v.includes('data:'))el.setAttribute('srcset',v.split(',').map(x=>{const [a,...rest]=x.trim().split(/\s+/);return [url(a),...rest].join(' ');}).join(', '));}
}
export function functionalHtml(page){
 const f=normalizeFunctional(page.functionalSource);if(!f)throw Error('원본 코드가 보관되지 않았어요. HTML 파일이나 URL을 다시 가져와 주세요.');
 const original=parse(f.original),base=parse(f.baseline),current=parse(page.htmlSource),raw=index(original),before=index(base),after=index(current);if(!raw.has(key(base.body)))raw.set(key(base.body),original.body);
 // Mixed text spans generated by the editor correspond to direct text nodes in the original.
 for(const [id,old] of before){
  if(raw.has(id)||!old.hasAttribute('data-miri-text-part'))continue;
  const parent=raw.get(key(old.parentElement));if(!parent)continue;
  // Pair direct text nodes in their original order, without altering untouched DOM.
  const matches=[...parent.childNodes].filter(n=>n.nodeType===3&&n.textContent.trim());
  const match=matches.find(n=>n.textContent===old.textContent&&!n.__miriUsed)||matches.find(n=>!n.__miriUsed);if(!match)continue;match.__miriUsed=true;
  const now=after.get(id);if(!now){match.remove();continue;}
  const hasStyle=old.getAttribute('style')!==now.getAttribute('style');
  if(!hasStyle){if(old.textContent!==now.textContent)match.textContent=now.textContent;continue;}
  const span=original.createElement('span');span.textContent=now.textContent;span.style.cssText=now.style.cssText;match.replaceWith(span);
 }
 // Keep original nodes, attributes, original scripts and their order. Apply only design changes.
 for(const [id,prev] of before){const target=raw.get(id),next=after.get(id);if(!target)continue;if(!next){if(target!==original.body)target.remove();continue;}copyChanges(prev,next,target,original);}
 for(const [id,node] of after){if(before.has(id)||node===current.body)continue;const parent=raw.get(key(node.parentElement));if(!parent)continue;const fresh=original.importNode(node,true);const next=node.nextElementSibling&&raw.get(key(node.nextElementSibling));if(next&&next.parentNode===parent)parent.insertBefore(fresh,next);else parent.append(fresh);}
 // Export original code, not the editor's CSP or selection handles.
 stripEditor(original);if(f.baseUrl)absolutize(original,f.baseUrl);return html(original);
}
function bytes(data){const binary=atob(data.slice(data.indexOf(',')+1));return Uint8Array.from(binary,x=>x.charCodeAt(0));}
export function functionalPackageFiles(page){
 const f=normalizeFunctional(page.functionalSource);if(!f)throw Error('기능을 보관한 원본 HTML을 먼저 가져와 주세요.');
 const files=Object.create(null);for(const [path,data] of Object.entries(f.assets))if(pathOk(path)&&!['index.html','vercel.json'].includes(path.toLowerCase()))files['site/'+path]=bytes(data);
 files['site/index.html']=functionalHtml(page);
 files['site/vercel.json']=JSON.stringify({framework:null,cleanUrls:false},null,2);
 files['README.txt']='기능 유지 웹사이트\n\n1. site 폴더 전체를 배포하세요. index.html과 JS/CSS/이미지 파일의 상대경로를 유지합니다.\n2. 배포 전 압축을 풀고 index.html의 원래 스크립트를 검토하고 버튼/업로드/다운로드를 테스트하세요. 로컬 파일 실행이 안 되면 테스트용 정적 호스팅에서 확인하세요.\n3. Vercel: site 폴더를 새 프로젝트로 배포합니다. GitHub Pages: site 폴더의 내용을 저장소 루트에 올립니다.\n4. 원본 서버, 로그인, API, 데이터베이스, React 빌드 소스는 포함되지 않습니다. URL에서 가져온 외부 파일은 기존 주소에 의존할 수 있습니다. 원본 코드를 복사/배포할 권한과 데이터 전송 동작을 확인하세요.\n';
 return files;
}
