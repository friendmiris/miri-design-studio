// Native HTML design editing. User HTML runs in a script-free, network-isolated frame.
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const number=(v,f=0)=>Number.isFinite(parseFloat(v))?parseFloat(v):f;
const id=()=>globalThis.crypto?.randomUUID?.()||'n-'+Math.random().toString(36).slice(2);
const rootOf=doc=>doc.body.hasAttribute('data-miri-web')?doc.body:doc.querySelector('[data-document-role="page"],[data-miri-page],#page,.design-page,.poster,.page')||doc.body;
const skipTags=new Set(['STYLE','SCRIPT','META','LINK','HEAD','TITLE','BR','WBR','SOURCE','TRACK','TEMPLATE','NOSCRIPT','DEFS']);
const elementOk=el=>el&&el.nodeType===1&&!skipTags.has(el.tagName.toUpperCase())&&!el.closest('[data-miri-ui]')&&!(el.namespaceURI==='http://www.w3.org/2000/svg'&&el.tagName.toLowerCase()!=='svg');
export function safeHref(value){const v=String(value||'').trim();if(!v||v.startsWith('//')||/[\u0000-\u0020]/.test(v))return '';try{const url=new URL(v,'https://miri.invalid/');return ['https:','http:','mailto:','tel:'].includes(url.protocol)&&!url.username&&!url.password?v:'';}catch{return '';}}
function cleanCss(css){return String(css||'').replace(/@import\s+(?:url\([^)]*\)|["'][^"']*["'])[^;]*;?/gi,'').replace(/url\(\s*(['"]?)(.*?)\1\s*\)/gis,(all,q,url)=>/^(data:(?:image|font|application\/font|application\/octet-stream)\/|data:application\/|#)/i.test(url.trim())?all:'url("")');}
export function sanitizeHtml(source){
 const doc=new DOMParser().parseFromString(String(source||''),'text/html');
 doc.querySelectorAll('script,iframe,frame,frameset,object,embed,applet,portal,base,link,template,meta[http-equiv],meta[name="refresh"],[data-miri-ui],[data-miri-portable],foreignObject').forEach(el=>el.remove());
 for(const el of doc.querySelectorAll('*')){
  for(const attr of [...el.attributes]){
   let n=attr.name.toLowerCase(),v=attr.value.trim();
   if(/^on/i.test(n)||['srcdoc','action','formaction','target','ping','autofocus','autoplay','srcset','poster','background','data-miri-selected','data-miri-editing'].includes(n)){el.removeAttribute(attr.name);continue;}
   if(n==='contenteditable'){if(v.toLowerCase()!=='false')el.setAttribute('data-miri-original-edit','1');el.removeAttribute(attr.name);continue;}
   if(n==='src'&&!(el.tagName==='IMG'&&/^data:image\/(?:png|jpeg|webp|gif|svg\+xml|bmp|avif);/i.test(v))){if(el.tagName==='IMG')el.setAttribute('data-miri-missing-image','1');el.removeAttribute(attr.name);}
   if((n==='href'||n==='xlink:href')&&!v.startsWith('#')&&!/^data:image\//i.test(v)&&!(n==='href'&&['A','AREA'].includes(el.tagName)&&safeHref(v)))el.removeAttribute(attr.name);
   if(n==='style')el.setAttribute('style',cleanCss(v));
  }
  if(el.tagName==='STYLE')el.textContent=cleanCss(el.textContent);
 }
 // Make mixed inline text independently selectable without flattening nested HTML.
 for(const el of doc.body.querySelectorAll('div,p,span,h1,h2,h3,h4,h5,h6,a,button,li,td,th,label,section,article,header,footer,nav,main')){
  if(![...el.children].some(c=>c.tagName!=='BR'))continue;
  for(const child of [...el.childNodes])if(child.nodeType===3&&child.textContent.trim()){
   const part=doc.createElement('span');part.dataset.miriTextPart='1';part.style.cssText='display:inline;font:inherit;color:inherit;letter-spacing:inherit;text-decoration:inherit';part.textContent=child.textContent;child.replaceWith(part);
  }
 }
 // A unique stable editor ID for each display element. Original HTML id/class are preserved.
 const seen=new Set();
 for(const el of [doc.body,...doc.body.querySelectorAll('*')]){if(!elementOk(el))continue;let n=el.getAttribute('data-miri-node');if(!n||seen.has(n)||!/^[a-zA-Z0-9_-]{1,100}$/.test(n))n=id();seen.add(n);el.setAttribute('data-miri-node',n);}
 let charset=doc.head.querySelector('meta[charset]');if(!charset){charset=doc.createElement('meta');charset.setAttribute('charset','utf-8');doc.head.prepend(charset);}
 return '<!doctype html>\n'+doc.documentElement.outerHTML;
}
const policy="default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; media-src 'none'; connect-src 'none'; form-action 'none'; base-uri 'none';";
export function frameSource(source,{editing=false,printing=false,width=794,height=1123}={}){
 const doc=new DOMParser().parseFromString(sanitizeHtml(source),'text/html');
 const meta=doc.createElement('meta');meta.httpEquiv='Content-Security-Policy';meta.content=policy;meta.dataset.miriUi='1';doc.head.prepend(meta);
 const style=doc.createElement('style');style.dataset.miriUi='1';
 style.textContent=(editing?'html:has(body:not([data-miri-web])),body:not([data-miri-web]){scrollbar-width:none!important}body:not([data-miri-web])::-webkit-scrollbar{display:none!important}body:not([data-miri-web]){overflow:hidden!important} [data-miri-selected]{outline:2px solid #7958e2!important;outline-offset:1px!important;cursor:move!important;}[data-miri-editing]{outline:2px solid #7958e2!important;cursor:text!important;user-select:text!important;}[contenteditable="plaintext-only"]{user-select:text!important}':'')+'\n@page{size:'+width/96*25.4+'mm '+height/96*25.4+'mm;margin:0;}@media print{[data-miri-ui]{display:none!important}[data-miri-selected],[data-miri-editing]{outline:none!important}*{-webkit-print-color-adjust:exact!important;print-color-adjust:exact!important}}';
 doc.head.append(style);
 return '<!doctype html>\n'+doc.documentElement.outerHTML;
}
export async function prepareHtml(source,{width,height}={}){
 if(String(source).length>24_000_000)throw Error('HTML 파일은 24MB 이하로 가져와 주세요.');
 const html=sanitizeHtml(source),frame=document.createElement('iframe');const parsed=new DOMParser().parseFromString(html,'text/html'),web=parsed.body.hasAttribute('data-miri-web');if(web){width=clamp(number(width||parsed.body.dataset.miriWebWidth,1280),320,2500);height=clamp(number(height,width<600?844:900),320,3000);}
 frame.setAttribute('sandbox','allow-same-origin');frame.style.cssText='position:fixed;left:-20000px;top:0;width:'+clamp(number(width,1168),100,5000)+'px;height:'+clamp(number(height,1600),100,5000)+'px;visibility:hidden;border:0';
 try{
  await new Promise((resolve,reject)=>{let timer=setTimeout(()=>reject(Error('HTML을 읽는 중 시간이 초과됐어요.')),10000);frame.onload=()=>{clearTimeout(timer);resolve();};frame.onerror=()=>{clearTimeout(timer);reject(Error('HTML을 읽지 못했어요.'));};frame.srcdoc=frameSource(html);document.body.append(frame);});
  const doc=frame.contentDocument,root=rootOf(doc),r=root.getBoundingClientRect(),body=doc.body;
  const w=width?number(width):root!==body?Math.max(r.width,100):Math.max(body.scrollWidth,doc.documentElement.scrollWidth,1080);
  const h=height?number(height):root!==body?Math.max(r.height,100):Math.max(body.scrollHeight,body.getBoundingClientRect().height,240);
  return {htmlSource:html,width:clamp(Math.ceil(w),100,5000),height:clamp(Math.ceil(h),100,5000),kind:'html',web};
 }finally{frame.remove();}
}
export function blankHtml(width=794,height=1123){
 return '<!doctype html><html lang="ko"><head><meta charset="utf-8"><style>*{box-sizing:border-box}html,body{margin:0}#page{position:relative;width:'+width+'px;height:'+height+'px;background:#fff;overflow:hidden;font-family:Arial,"Malgun Gothic",sans-serif;color:#202b42}</style></head><body><main id="page" data-document-role="page"></main></body></html>';
}
export function demoHtml(){
 return '<!doctype html><html lang="ko"><head><meta charset="utf-8"><style>*{box-sizing:border-box}html,body{margin:0;font-family:Arial,"Malgun Gothic",sans-serif}#page{position:relative;width:794px;height:1123px;overflow:hidden;background:#faf7f0;color:#193d53}.card{position:absolute;left:70px;top:275px;width:654px;border-radius:28px;background:#fff;padding:48px;box-shadow:0 16px 40px #253c4119}.pill{position:absolute;left:70px;top:75px;border-radius:20px;background:#e7c5aa;padding:12px 22px;font-weight:bold}.title{position:absolute;left:70px;top:145px;font-size:60px;font-weight:800;margin:0}.circle{position:absolute;width:170px;height:170px;border-radius:50%;background:#e8ae91;right:-45px;top:-30px}.line{height:4px;background:#e8ae91;width:84px}.footer{position:absolute;left:70px;top:970px;font-size:24px;color:#53646a}</style></head><body><main id="page" data-document-role="page"><div class="circle"></div><div class="pill">MIRI DESIGN</div><h1 class="title" contenteditable="true">새로운 시작</h1><section class="card"><div class="line"></div><h2 contenteditable="true" style="font-size:42px">우리의 이야기</h2><p contenteditable="true" style="font-size:27px;line-height:1.6">이 문구를 더블클릭해 바꿔보세요.<br>각 요소를 드래그하여 이동할 수 있어요.</p><div style="background:#193d53;color:#fff;padding:20px 28px;border-radius:15px;display:inline-block;font-size:22px">행사 안내</div></section><div class="footer">2027 · 새로운 도전</div></main></body></html>';
}
function cssColor(value,fallback='#ffffff'){const m=String(value||'').match(/rgba?\(([^)]+)\)/);if(!m)return /^#[\da-f]{6}$/i.test(value)?value:fallback;const x=m[1].split(/[, /]+/).map(Number);return '#'+x.slice(0,3).map(n=>Math.round(clamp(n,0,255)).toString(16).padStart(2,'0')).join('');}
const editableText=el=>!!el&&!['IMG','SVG','INPUT','VIDEO','AUDIO','HR'].includes(el.tagName.toUpperCase())&&(el.textContent.trim()||el.hasAttribute('data-miri-original-edit')||el.tagName==='P'||el.tagName==='SPAN');
const leafText=el=>editableText(el)&&[...el.children].every(n=>n.tagName==='BR');
function label(el){
 const tag=el.tagName.toLowerCase(),own=[...el.childNodes].filter(n=>n.nodeType===3).map(n=>n.textContent).join(' ').trim().replace(/\s+/g,' ');
 if(el.getAttribute('data-label'))return el.getAttribute('data-label').slice(0,64);
 if(tag==='img')return el.getAttribute('alt')||'이미지';
 if(own)return own.slice(0,54);
 let cls=Array.from(el.classList||[]).slice(0,2).join('.');return (el.id?'#'+el.id:cls?'.'+cls:tag).slice(0,64);
}
function translation(el,win){const text=win.getComputedStyle(el).translate||'none',parts=text.split(/\s+/);const toPx=(v,base)=>String(v).endsWith('%')?number(v)*base/100:number(v);return text==='none'?[0,0]:[toPx(parts[0],el.offsetWidth),toPx(parts[1],el.offsetHeight)];}
function position(el,win){const r=el.getBoundingClientRect(),root=rootOf(el.ownerDocument),rr=root.getBoundingClientRect(),t=translation(el,win);return {x:r.left-rr.left,y:r.top-rr.top,w:el.offsetWidth||r.width,h:el.offsetHeight||r.height,tx:t[0],ty:t[1]};}
const isLocked=el=>el?.getAttribute('data-miri-locked')==='1';
export class NativeHtmlEditor{
 constructor({onChange,onSelect,onShortcut,onSave,onImage,toast}){Object.assign(this,{onChange,onSelect,onShortcut,onSave,onImage,toast});this.frame=null;this.doc=null;this.pageId=null;this.lastSource=null;this.selectedId=null;this.editing=null;this.drag=null;this.clipboard=null;this.timer=null;}
 mount(stage,page){
  if(this.frame&&this.frame.parentNode===stage&&this.pageId===page.id&&this.lastSource===page.htmlSource){this.frame.style.width=page.width+'px';this.frame.style.height=page.height+'px';this.updateHandle();return;}
  this.unmount();this.pageId=page.id;this.lastSource=page.htmlSource;this.selectedId=null;let frame=document.createElement('iframe');this.frame=frame;
  frame.className='native-html-frame';frame.title='HTML 원본 편집 영역';frame.setAttribute('sandbox','allow-same-origin allow-modals');frame.style.cssText='display:block;border:0;width:'+page.width+'px;height:'+page.height+'px;background:#fff';
  frame.onload=()=>{if(this.frame!==frame)return;this.doc=frame.contentDocument;this.win=frame.contentWindow;this.root=rootOf(this.doc);this.setup();this.onSelect?.();};
  frame.srcdoc=frameSource(page.htmlSource,{editing:true,width:page.width,height:page.height});stage.replaceChildren(frame);
 }
 unmount(){clearTimeout(this.timer);this.timer=null;this.doc=null;this.win=null;this.root=null;this.selectedId=null;this.editing=null;this.drag=null;this.frame?.remove();this.frame=null;this.pageId=null;this.lastSource=null;}
 getSelected(){return this.doc&&this.selectedId?this.doc.querySelector('[data-miri-node="'+CSS.escape(this.selectedId)+'"]'):null;}
 nodes(){return this.root?[this.root,...this.root.querySelectorAll('[data-miri-node]')].filter(elementOk):[];}
 assignNodes(el){for(let n of [el,...el.querySelectorAll('*')])if(elementOk(n))n.setAttribute('data-miri-node',id());}
 setup(){
  const d=this.doc,w=this.win;
  // Avoid form submissions and navigation while editing.
  d.addEventListener('submit',e=>e.preventDefault(),true);
  d.addEventListener('click',e=>{if(e.target.closest('a,button,input[type=submit],input[type=button]'))e.preventDefault();},true);
  const handle=d.createElement('div');handle.dataset.miriUi='1';handle.setAttribute('aria-label','요소 크기 변경');handle.style.cssText='all:initial!important;position:fixed!important;width:13px!important;height:13px!important;background:#7958e2!important;border:2px solid white!important;box-sizing:border-box!important;z-index:2147483647!important;cursor:nwse-resize!important;display:none!important;touch-action:none!important';d.body.append(handle);this.handle=handle;
  d.addEventListener('pointerdown',e=>this.down(e),true);
  d.addEventListener('pointermove',e=>this.move(e),true);
  d.addEventListener('pointerup',e=>this.up(e),true);
  d.addEventListener('pointercancel',e=>this.up(e),true);
  d.addEventListener('dblclick',e=>{if(this.editing)return;let el=this.pick(e.target);if(el&&leafText(el)&&el!==this.root){e.preventDefault();this.startEdit(el);}},true);
  d.addEventListener('focusout',e=>{if(this.editing&&!this.editing.contains(e.relatedTarget))this.finish();},true);
  d.addEventListener('input',()=>{if(this.editing){clearTimeout(this.timer);this.timer=setTimeout(()=>this.commit(),250);}},true);
  d.addEventListener('paste',e=>{if(!this.editing)return;e.preventDefault();const text=e.clipboardData?.getData('text/plain')||'';d.execCommand('insertText',false,text);},true);
  d.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){e.preventDefault();this.finish();this.onSave?.();return;}if(this.editing){if(e.key==='Escape'){e.preventDefault();this.finish();}return;}this.shortcut(e);},true);
  w.addEventListener('scroll',()=>this.updateHandle());w.addEventListener('resize',()=>this.updateHandle());
 }
 pick(target){if(!target?.closest)return null;let el=target.closest('[data-miri-node]');if(!el||!this.root?.contains(el)&&el!==this.root)return null;return el;}
 select(node,notify=true){if(!this.doc)return;let el=typeof node==='string'?this.doc.querySelector('[data-miri-node="'+CSS.escape(node)+'"]'):node;if(this.editing&&el!==this.editing)this.finish();this.doc.querySelectorAll('[data-miri-selected]').forEach(n=>n.removeAttribute('data-miri-selected'));this.selectedId=el?.getAttribute('data-miri-node')||null;if(el)el.setAttribute('data-miri-selected','1');this.updateHandle();if(notify)this.onSelect?.();}
 updateHandle(){if(!this.handle||!this.doc)return;const el=this.getSelected();if(!el||el===this.root||isLocked(el)||this.editing||this.win.getComputedStyle(el).display==='none'){this.handle.style.setProperty('display','none','important');return;}const r=el.getBoundingClientRect();this.handle.style.setProperty('display','block','important');this.handle.style.setProperty('left',r.right-7+'px','important');this.handle.style.setProperty('top',r.bottom-7+'px','important');}
 startEdit(el=this.getSelected()){if(!el||!leafText(el)||isLocked(el)||el===this.root){this.toast?.('하위 텍스트 요소를 선택하여 수정하세요.');return;}this.select(el);this.editing=el;el.setAttribute('data-miri-editing','1');el.setAttribute('contenteditable','plaintext-only');this.updateHandle();el.focus();const sel=this.win.getSelection();if(sel){const range=this.doc.createRange();range.selectNodeContents(el);sel.removeAllRanges();sel.addRange(range);}this.onSelect?.();}
 finish(){clearTimeout(this.timer);this.timer=null;if(this.editing){let el=this.editing;this.editing=null;el.removeAttribute('contenteditable');el.removeAttribute('data-miri-editing');try{el.blur();}catch{}}this.commit();this.updateHandle();}
 down(e){
  if(e.button!==0||!this.doc)return;if(this.editing&&this.editing.contains(e.target))return;if(this.editing)this.finish();
  const resize=e.target===this.handle;let el=resize?this.getSelected():this.pick(e.target);if(e.altKey&&el?.parentElement&&el!==this.root)el=this.pick(el.parentElement)||el;
  if(!el){this.select(null);return;}
  this.select(el);if(el===this.root||isLocked(el))return;
  let t=translation(el,this.win),r=position(el,this.win);this.drag={el,resize,x:e.clientX,y:e.clientY,tx:t[0],ty:t[1],w:r.w,h:r.h,moved:false,pointer:e.pointerId};
  e.preventDefault();try{e.target.setPointerCapture(e.pointerId)}catch{}
 }
 move(e){const d=this.drag;if(!d||e.pointerId!==d.pointer)return;let dx=e.clientX-d.x,dy=e.clientY-d.y;if(!d.moved&&Math.abs(dx)+Math.abs(dy)<3)return;d.moved=true;e.preventDefault();
  if(d.resize){if(this.win.getComputedStyle(d.el).display==='inline')d.el.style.setProperty('display','inline-block','important');d.el.style.setProperty('box-sizing','border-box','important');let w=Math.max(2,d.w+dx),h=Math.max(2,d.h+dy);if(e.shiftKey)h=w*d.h/Math.max(1,d.w);d.el.style.setProperty('width',w+'px','important');d.el.style.setProperty('height',h+'px','important');}
  else d.el.style.setProperty('translate',(d.tx+dx)+'px '+(d.ty+dy)+'px','important');
  this.updateHandle();
 }
 up(e){const d=this.drag;if(!d||d.pointer!==e.pointerId)return;this.drag=null;if(d.moved){this.commit();this.onSelect?.();}this.updateHandle();}
 source(){if(!this.doc)return this.lastSource||'';let tree=this.doc.documentElement.cloneNode(true);tree.querySelectorAll('[data-miri-ui]').forEach(el=>el.remove());tree.querySelectorAll('[data-miri-selected],[data-miri-editing],[contenteditable]').forEach(el=>{el.removeAttribute('data-miri-selected');el.removeAttribute('data-miri-editing');el.removeAttribute('contenteditable');});return '<!doctype html>\n'+tree.outerHTML;}
 commit(){if(!this.doc)return;let html=this.source();if(html!==this.lastSource){this.lastSource=html;this.onChange?.(html,this.pageId);}}
 mutate(fn){this.finish();fn();this.commit();this.updateHandle();this.onSelect?.();}
 setStyle(prop,val){const el=this.getSelected();if(!el)return;this.mutate(()=>el.style.setProperty(prop,val,'important'));}
 setPosition(axis,val){const el=this.getSelected();if(!el||el===this.root||isLocked(el))return;const p=position(el,this.win);let x=p.tx+(axis==='x'?val-p.x:0),y=p.ty+(axis==='y'?val-p.y:0);this.setStyle('translate',x+'px '+y+'px');}
 resize(axis,val){const el=this.getSelected();if(!el)return;this.mutate(()=>{if(this.win.getComputedStyle(el).display==='inline')el.style.setProperty('display','inline-block','important');el.style.setProperty('box-sizing','border-box','important');el.style.setProperty(axis,Math.max(1,val)+'px','important');});}
 setText(val){const el=this.getSelected();if(!el||!leafText(el))return;this.mutate(()=>{el.replaceChildren();String(val).split('\n').forEach((line,i)=>{if(i)el.append(this.doc.createElement('br'));el.append(this.doc.createTextNode(line));});});}
 setImage(src,replace=false){if(!this.root)return;let el=this.getSelected();if(replace&&el?.tagName==='IMG'){this.mutate(()=>{el.src=src;el.removeAttribute('data-miri-missing-image');});return;}this.add('image',src);}
 add(type,src){if(!this.root)return;this.mutate(()=>{let el=this.doc.createElement(type==='image'?'img':type==='link'?'a':'div');let r=this.root.getBoundingClientRect(),w=Math.max(100,Math.min(r.width*.4,320)),h=100;if(this.win.getComputedStyle(this.root).position==='static')this.root.style.position='relative';
  el.style.cssText='position:absolute;left:'+Math.round(r.width*.3)+'px;top:'+Math.round(r.height*.3)+'px;width:'+w+'px;height:'+h+'px;box-sizing:border-box;';
  if(type==='link'){el.textContent='버튼 문구';el.setAttribute('href','#');el.style.cssText+='display:flex;align-items:center;justify-content:center;width:220px;height:64px;background:#6749c4;color:#fff;border-radius:10px;text-decoration:none;font-size:24px;font-weight:700;';}
  else if(type==='text'||type==='heart'){el.textContent=type==='heart'?'♥':'텍스트를 입력하세요';el.style.fontSize=type==='heart'?'72px':'32px';el.style.fontWeight='700';el.style.color=type==='heart'?'#d94b84':'#203350';el.style.height='auto';}
  else if(type==='image'){el.src=src;el.alt='추가 이미지';el.style.objectFit='contain';el.style.height='auto';el.style.maxHeight=Math.min(r.height*.5,600)+'px';}
  else{el.style.background='#cabdf5';if(type==='ellipse'){el.style.width='120px';el.style.height='120px';el.style.borderRadius='50%';}else if(type==='line'){el.style.height='4px';}else el.style.borderRadius='8px';}
  this.assignNodes(el);this.root.append(el);this.select(el,false);
 });}
 action(action){
  const el=this.getSelected();if(!el)return;
  if(action==='edit'){this.startEdit(el);return;}
  if(action==='parent'){if(el!==this.root)this.select(this.pick(el.parentElement)||this.root);return;}
  if(action==='replace'){this.onImage?.(true);return;}
  if(action==='lock'){this.mutate(()=>{el.toggleAttribute('data-miri-locked',!isLocked(el));if(el.hasAttribute('data-miri-locked'))el.setAttribute('data-miri-locked','1');});return;}
  if(el===this.root||isLocked(el)){this.toast?.('잠금 또는 페이지 요소는 이동·삭제할 수 없어요.');return;}
  if(action==='duplicate'){this.mutate(()=>{let copy=el.cloneNode(true);for(let n of [copy,...copy.querySelectorAll('[id]')])n.removeAttribute('id');copy.removeAttribute('data-miri-locked');this.assignNodes(copy);let t=translation(el,this.win);copy.style.setProperty('translate',(t[0]+18)+'px '+(t[1]+18)+'px','important');el.after(copy);this.select(copy,false);});}
  else if(action==='delete'){this.mutate(()=>{el.remove();this.select(null,false);});}
  else if(action==='front'||action==='back'){this.mutate(()=>{if(this.win.getComputedStyle(el).position==='static')el.style.setProperty('position','relative','important');let z=number(this.win.getComputedStyle(el).zIndex,0);el.style.setProperty('z-index',String(action==='front'?z+10:z-10),'important');});}
 }
 shortcut(e){
  const ctrl=e.ctrlKey||e.metaKey,k=e.key.toLowerCase(),el=this.getSelected();
  if(ctrl&&(k==='z'||k==='y')){e.preventDefault();this.onShortcut?.(k==='y'||e.shiftKey?'redo':'undo');return;}
  if(ctrl&&k==='d'){e.preventDefault();this.action('duplicate');return;}
  if(ctrl&&k==='c'&&el){e.preventDefault();this.clipboard=el.cloneNode(true);return;}
  if(ctrl&&k==='v'&&this.clipboard){e.preventDefault();this.mutate(()=>{let copy=this.clipboard.cloneNode(true);for(const n of [copy,...copy.querySelectorAll('[id]')])n.removeAttribute('id');this.assignNodes(copy);copy.style.setProperty('translate','18px 18px','important');this.root.append(copy);this.select(copy,false);});return;}
  if(e.key==='Escape'){e.preventDefault();this.finish();this.select(null);return;}
  if((e.key==='Delete'||e.key==='Backspace')&&el&&el!==this.root&&!isLocked(el)){e.preventDefault();this.action('delete');return;}
  if(el&&el!==this.root&&!isLocked(el)&&['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();const t=translation(el,this.win),n=e.shiftKey?10:1;this.setStyle('translate',(t[0]+(e.key==='ArrowLeft'?-n:e.key==='ArrowRight'?n:0))+'px '+(t[1]+(e.key==='ArrowUp'?-n:e.key==='ArrowDown'?n:0))+'px');}
 }
 renderLayers(container){
  if(!this.doc){container.innerHTML='<p class="subtle">HTML을 불러오는 중…</p>';return;}
  const nodes=this.nodes().slice(0,1500);container.replaceChildren();
  const note=document.createElement('p');note.className='subtle';note.textContent='원본 HTML 요소 '+nodes.length+'개 · 하위 요소를 선택하거나 Alt+클릭으로 그룹을 선택하세요.';container.append(note);
  const search=document.createElement('input');search.type='search';search.className='html-layer-search';search.placeholder='요소 이름 검색';search.setAttribute('aria-label','HTML 요소 검색');container.append(search);
  const list=document.createElement('div');container.append(list);
  const show=()=>{let q=search.value.toLowerCase();list.replaceChildren();for(const el of nodes){let name=label(el);if(q&&!name.toLowerCase().includes(q))continue;let row=document.createElement('div');row.className='html-layer-row '+(el.getAttribute('data-miri-node')===this.selectedId?'active':'');let depth=0,n=el;while(n!==this.root&&n.parentElement&&depth<7){depth++;n=n.parentElement;}row.style.paddingLeft=(6+depth*10)+'px';
    let b=document.createElement('button');b.className='html-layer-name';b.textContent=(el===this.root?'페이지':el.tagName.toLowerCase())+' · '+name;b.title=name;b.onclick=()=>this.select(el);row.append(b);
    let vis=document.createElement('button');vis.className='html-layer-action';vis.textContent=this.win.getComputedStyle(el).display==='none'?'○':'◉';vis.title='표시/숨기기';vis.disabled=el===this.root;vis.onclick=()=>this.mutate(()=>{if(el.style.display==='none')el.style.removeProperty('display');else el.style.setProperty('display','none','important');});row.append(vis);
    let lock=document.createElement('button');lock.className='html-layer-action';lock.textContent=isLocked(el)?'🔒':'🔓';lock.title='잠금 변경';lock.onclick=()=>{this.select(el);this.action('lock');};row.append(lock);list.append(row);
   }};
  search.oninput=show;show();
 }
 renderProperties(container,page,onPage){
  if(!this.doc){container.innerHTML='<p class="subtle">HTML 원본을 불러오는 중…</p>';return;}
  const el=this.getSelected(),f=(label,key,value,type='number',attrs='')=>'<label class="field">'+label+'<input data-hprop="'+key+'" type="'+type+'" value="'+esc(value)+'" '+attrs+'></label>',action=(a,l)=>'<button class="small-btn" data-ha="'+a+'">'+l+'</button>';
  let h='<div class="html-mode-note"><strong>HTML 원본 편집</strong><small>원본 요소와 CSS 유지</small></div>';
  if(!el||el===this.root){h+='<div class="section"><div class="section-title">페이지 크기</div><div class="form-grid">'+f('너비','pageW',page.width)+f('높이','pageH',page.height)+'</div><p class="subtle">화면 크기를 변경합니다. 고정 크기 HTML은 아래에서 페이지 자체 크기도 바꿀 수 있어요.</p><button class="full-btn" data-ha="root">페이지 요소 선택</button></div>';if(!el){h+='<div class="empty-box">원본 HTML에서 요소를 클릭하세요. 더블클릭으로 텍스트 수정, 드래그로 이동, Alt+클릭으로 상위 그룹 선택이 가능합니다.</div>';container.innerHTML=h;container.querySelector('[data-ha="root"]').onclick=()=>this.select(this.root);container.querySelectorAll('[data-hprop]').forEach(i=>i.onchange=()=>onPage(i.dataset.hprop,clamp(number(i.value,794),100,5000)));return;}}
  const cs=this.win.getComputedStyle(el),p=position(el,this.win),isRoot=el===this.root;
  h+='<div class="section"><div class="section-title">'+esc(el.tagName.toLowerCase())+' · '+esc(label(el))+'</div><div class="html-actions">'+(!isRoot?action('parent','상위 그룹'):'')+action('lock',isLocked(el)?'잠금 해제':'잠금')+(!isRoot?action('duplicate','복제')+action('delete','삭제')+action('front','앞으로')+action('back','뒤로'):'')+'</div></div>';
  if(editableText(el)&&!isRoot){h+='<div class="section"><div class="section-title">텍스트</div>'+(leafText(el)?'<button class="full-btn accent" data-ha="edit">본문 직접 수정</button>':'')+(leafText(el)?'<label class="field">내용<textarea data-hprop="text" rows="3">'+esc(el.innerText??el.textContent)+'</textarea></label>':'<p class="subtle">하위 요소는 각각 클릭하거나 그룹으로 편집하세요.</p>')+'<label class="field">글꼴<input data-hprop="font-family" value="'+esc(cs.fontFamily)+'"></label><div class="form-grid">'+f('글자 크기','font-size',number(cs.fontSize,24))+f('글자색','color',cssColor(cs.color,'#202020'),'color')+'</div><div class="toggle-row">'+action('bold',number(cs.fontWeight,400)>550?'굵게 ✓':'굵게')+action('italic',cs.fontStyle==='italic'?'기울임 ✓':'기울임')+action('left','왼쪽')+action('center','가운데')+action('right','오른쪽')+'</div></div>';}
  h+='<div class="section"><div class="section-title">위치와 크기</div><div class="form-grid">'+(!isRoot?f('X','x',Math.round(p.x))+f('Y','y',Math.round(p.y)):'')+f('너비','width',Math.round(p.w))+f('높이','height',Math.round(p.h))+f('회전 추가 (°)','rotate',number(cs.rotate))+f('불투명도 (%)','opacity',Math.round(number(cs.opacity,1)*100))+'</div></div>';
  h+='<div class="section"><div class="section-title">색 / 테두리</div><div class="form-grid">'+f('배경색','background-color',cssColor(cs.backgroundColor),'color')+f('테두리색','border-color',cssColor(cs.borderTopColor,'#000000'),'color')+f('테두리 두께','border-width',number(cs.borderTopWidth))+f('둥근 모서리','border-radius',number(cs.borderTopLeftRadius))+'</div><button class="full-btn" data-ha="transparent">배경 투명하게</button></div>';
  if(el.tagName==='A'||el.tagName==='AREA')h+='<div class="section"><div class="section-title">링크 연결</div>'+f('이동할 주소','href',el.getAttribute('href')||'','text','placeholder="https://... 또는 page-2.html"')+'<p class="subtle">정적 배포본에서 링크가 작동합니다. 같은 페이지는 #이름, 다른 페이지는 page-2.html처럼 입력하세요.</p></div>';
  if(el.tagName==='IMG')h+='<button class="full-btn accent" data-ha="replace">이미지 교체</button>';
  container.innerHTML=h;
  container.querySelectorAll('[data-ha]').forEach(b=>b.onclick=()=>{let a=b.dataset.ha;if(a==='root'){this.select(this.root);return;}if(a==='bold')this.setStyle('font-weight',number(cs.fontWeight,400)>550?'400':'700');else if(a==='italic')this.setStyle('font-style',cs.fontStyle==='italic'?'normal':'italic');else if(['left','center','right'].includes(a))this.setStyle('text-align',a);else if(a==='transparent')this.setStyle('background','transparent');else this.action(a);});
  container.querySelectorAll('[data-hprop]').forEach(i=>i.onchange=()=>{let k=i.dataset.hprop,v=i.value;if(k==='pageW'||k==='pageH')onPage(k,clamp(number(v,794),100,5000));else if(k==='x'||k==='y')this.setPosition(k,number(v));else if(k==='width'||k==='height')this.resize(k,number(v,100));else if(k==='text')this.setText(v);else if(k==='href'){const href=safeHref(v);if(v.trim()&&!href){this.toast?.('올바른 웹 주소 또는 상대 경로를 입력하세요.');return;}this.mutate(()=>href?el.setAttribute('href',href):el.removeAttribute('href'));}else if(k==='rotate')this.setStyle(k,number(v)+'deg');else if(k==='opacity')this.setStyle(k,String(clamp(number(v)/100,0,1)));else if(k==='border-width')this.mutate(()=>{el.style.setProperty('border-width',Math.max(0,number(v))+'px','important');el.style.setProperty('border-style','solid','important');});else if(['font-size','border-radius'].includes(k))this.setStyle(k,Math.max(0,number(v))+'px');else this.setStyle(k,v);});
 }
 print(){this.finish();this.frame?.contentWindow?.focus();this.frame?.contentWindow?.print();}
}

// A portable, offline editor: the downloaded document remains native HTML.
function portableRuntime(){
 const d=document,root=d.querySelector('[data-document-role="page"],[data-miri-page],#page,.design-page,.poster,.page')||d.body;
 let selected=null,editing=null,drag=null;
 const toolbar=d.createElement('div');toolbar.setAttribute('data-miri-ui','1');
 toolbar.style.cssText='all:initial;position:fixed;right:16px;bottom:16px;z-index:2147483647;background:#162039;color:white;padding:10px;border-radius:12px;box-shadow:0 4px 24px #0004;display:flex;gap:8px;font:14px Arial,sans-serif;align-items:center';
 const btn=(label,fn)=>{const b=d.createElement('button');b.textContent=label;b.style.cssText='all:initial;font:600 13px Arial,sans-serif;padding:10px 12px;background:#fff;color:#162039;border-radius:6px;cursor:pointer';b.onclick=fn;toolbar.append(b);};
 function finish(){if(editing){editing.removeAttribute('contenteditable');editing=null;}if(selected)selected.removeAttribute('data-miri-selected');selected=null;}
 function save(){finish();const tree=d.documentElement.cloneNode(true);tree.querySelectorAll('[data-miri-ui]').forEach(e=>e.remove());const blob=new Blob(['<!doctype html>\n'+tree.outerHTML],{type:'text/html;charset=utf-8'});const a=d.createElement('a');a.href=URL.createObjectURL(blob);a.download=(d.title||'MIRI_design')+'_edited.html';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);}
 btn('HTML 저장',save);btn('PDF 인쇄',()=>{finish();window.print();});btn('선택 해제',finish);d.body.append(toolbar);
 function pick(t){return t.closest?.('[data-miri-node]');}
 d.addEventListener('pointerdown',e=>{if(e.button!==0||toolbar.contains(e.target)||editing?.contains(e.target))return;finish();selected=pick(e.target);if(!selected||selected===root)return; if(e.altKey&&selected.parentElement!==root)selected=pick(selected.parentElement)||selected;selected.setAttribute('data-miri-selected','1');if(selected.dataset.miriLocked==='1')return;const s=getComputedStyle(selected).translate.split(' ');drag={x:e.clientX,y:e.clientY,tx:parseFloat(s[0])||0,ty:parseFloat(s[1])||0}; e.preventDefault();try{e.target.setPointerCapture(e.pointerId)}catch{}},true);
 d.addEventListener('pointermove',e=>{if(!drag||!selected)return;let x=e.clientX-drag.x,y=e.clientY-drag.y;if(Math.abs(x)+Math.abs(y)<4)return;selected.style.setProperty('translate',(drag.tx+x)+'px '+(drag.ty+y)+'px','important');},true);
 d.addEventListener('pointerup',()=>{drag=null;},true);d.addEventListener('pointercancel',()=>{drag=null;},true);
 d.addEventListener('dblclick',e=>{if(toolbar.contains(e.target))return;let el=pick(e.target);if(!el||el===root||el.dataset.miriLocked==='1'||!el.textContent.trim()||[...el.children].some(n=>n.tagName!=='BR'))return;finish();editing=selected=el;el.setAttribute('contenteditable','plaintext-only');el.setAttribute('data-miri-selected','1');el.focus();const r=d.createRange();r.selectNodeContents(el);getSelection().removeAllRanges();getSelection().addRange(r);e.preventDefault();},true);
 d.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){e.preventDefault();save();}else if(e.key==='Escape')finish();else if(e.key==='Delete'&&selected&&!editing&&selected!==root&&selected.dataset.miriLocked!=='1'){selected.remove();selected=null;e.preventDefault();}},true);
 d.addEventListener('submit',e=>e.preventDefault(),true);d.addEventListener('click',e=>{if(!toolbar.contains(e.target)&&e.target.closest('a,button'))e.preventDefault();},true);
}
export async function portableHtml(source,width,height){
 const doc=new DOMParser().parseFromString(sanitizeHtml(source),'text/html');
 const script=doc.createElement('script');script.dataset.miriPortable='1';script.textContent='('+portableRuntime.toString()+')();';
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(script.textContent));
 const hash=btoa(String.fromCharCode(...new Uint8Array(digest)));
 const meta=doc.createElement('meta');meta.httpEquiv='Content-Security-Policy';meta.content=policy.replace("script-src 'none'","script-src 'sha256-"+hash+"'");meta.dataset.miriPortable='1';doc.head.prepend(meta);
 const style=doc.createElement('style');style.dataset.miriPortable='1';style.textContent='[data-miri-selected]{outline:2px solid #7958e2!important;outline-offset:1px!important}@page{size:'+width/96*25.4+'mm '+height/96*25.4+'mm;margin:0}@media print{[data-miri-ui]{display:none!important}[data-miri-selected]{outline:none!important}*{-webkit-print-color-adjust:exact!important;print-color-adjust:exact!important}}';doc.head.append(style);doc.body.append(script);
 return '<!doctype html>\n'+doc.documentElement.outerHTML;
}
