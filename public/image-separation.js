import {findCardRegions,extractCardRegions,regionCoverage} from './layout-separation.js?v=12';
// Local OCR and layout-aware raster region separation. No image is sent to an OCR server.
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
const rgb=(r,g,b)=>'#'+[r,g,b].map(n=>Math.round(clamp(n,0,255)).toString(16).padStart(2,'0')).join('');
const distance=(a,b)=>Math.abs(a[0]-b[0])+Math.abs(a[1]-b[1])+Math.abs(a[2]-b[2]);
const canvas=(w,h)=>Object.assign(document.createElement('canvas'),{width:w,height:h});
async function load(src){const im=new Image();im.src=src;await im.decode();return im;}
function point(data,w,x,y){let i=(y*w+x)*4;return [data[i],data[i+1],data[i+2],data[i+3]];}
function medianColor(points){return [0,1,2].map(i=>{let sorted=points.map(p=>p[i]).sort((a,b)=>a-b);return sorted[Math.floor(sorted.length/2)]??255;});}
function getLines(result){
 const lines=[];
 for(const block of result.blocks||[])for(const para of block.paragraphs||[])for(const line of para.lines||[])if(line.bbox)lines.push({text:line.text,confidence:line.confidence,box:line.bbox});
 if(lines.length)return lines;
 const groups=new Map();
 for(const row of String(result.tsv||'').split('\n').slice(1)){const a=row.split('\t');if(a[0]!=='5'||!a[11]?.trim())continue;let key=a.slice(1,5).join('/'),x=+a[6],y=+a[7],w=+a[8],h=+a[9],conf=+a[10];if(!w||!h||conf<0)continue;let g=groups.get(key);if(!g)groups.set(key,g={text:'',confidence:0,count:0,box:{x0:x,y0:y,x1:x+w,y1:y+h}});g.text+=(g.text?' ':'')+a.slice(11).join('\t');g.confidence+=conf;g.count++;g.box.x0=Math.min(g.box.x0,x);g.box.y0=Math.min(g.box.y0,y);g.box.x1=Math.max(g.box.x1,x+w);g.box.y1=Math.max(g.box.y1,y+h);}
 return [...groups.values()].map(g=>({...g,confidence:g.confidence/g.count}));
}
const area=b=>Math.max(0,b.x1-b.x0)*Math.max(0,b.y1-b.y0);
const overlap=(a,b)=>Math.max(0,Math.min(a.x1,b.x1)-Math.max(a.x0,b.x0))*Math.max(0,Math.min(a.y1,b.y1)-Math.max(a.y0,b.y0));
function mergeLines(primary,secondary){
 const picked=primary.filter(t=>t.confidence>=35);
 // Sparse pass handles separated headings and labels; dense pass recovers missed rows.
 // Prefer an existing line rather than duplicate overlapping text.
 for(const t of secondary.filter(t=>t.confidence>=39).sort((a,b)=>b.confidence-a.confidence)){
  const conflicts=picked.filter(p=>overlap(p.box,t.box)/Math.max(1,Math.min(area(p.box),area(t.box)))>.34);
  if(!conflicts.length)picked.push(t);
  else if(conflicts.length===1&&t.confidence>conflicts[0].confidence+13&&overlap(t.box,conflicts[0].box)/Math.max(area(t.box),area(conflicts[0].box))>.65)picked.splice(picked.indexOf(conflicts[0]),1,t);
 }
 return picked.sort((a,b)=>a.box.y0-b.box.y0||a.box.x0-b.box.x0);
}
async function recognize(c,progress,{region=false,precise=true}={}){
 const root=location.origin+'/vendor/ocr/';
 let worker,timer,expired=false,phase=0;
 try{
  const lib=await import(root+'tesseract.esm.min.js'),engine=lib.default||lib;
  const task=async()=>{
   worker=await engine.createWorker(['kor','eng'],1,{workerPath:root+'worker.min.js',corePath:root+'tesseract-core-lstm.wasm.js',langPath:root.slice(0,-1),workerBlobURL:false,logger:m=>{const p=Number(m.progress)||0;progress(m.status==='recognizing text'?(phase?'글자 누락 보완 중…':'한글·영문 글자 인식 중…'):'문자 인식 엔진 준비 중…',m.status==='recognizing text'?(phase?47+p*27:18+p*29):5+p*12);}});
   if(expired){await worker.terminate();throw Error('문자 인식 시간 초과');}
   await worker.setParameters({tessedit_pageseg_mode:region?'6':'11',preserve_interword_spaces:'1'});
   const a=(await worker.recognize(c,{}, {blocks:true,tsv:true,text:true})).data;
   if(region||!precise)return {lines:getLines(a),text:String(a.text||'').trim()};
   phase=1;await worker.setParameters({tessedit_pageseg_mode:'6'});
   const b=(await worker.recognize(c,{}, {blocks:true,tsv:true,text:true})).data;
   return {lines:mergeLines(getLines(a),getLines(b)),text:String(a.text||'').trim()};
  };
  return await Promise.race([task(),new Promise((_,reject)=>timer=setTimeout(()=>{expired=true;reject(Error('문자 인식 시간 초과'));},region?90000:145000))]);
 }finally{clearTimeout(timer);if(worker)await worker.terminate().catch(()=>{});}
}
function appearance(raw,w,h,b){
 const x0=clamp(Math.floor(b.x0),0,w-1),y0=clamp(Math.floor(b.y0),0,h-1),x1=clamp(Math.ceil(b.x1),x0+1,w),y1=clamp(Math.ceil(b.y1),y0+1,h),bw=x1-x0,bh=y1-y0;
 const pad=clamp(Math.round(bh*.12),2,8),left=Math.max(0,x0-pad),right=Math.min(w-1,x1+pad),top=Math.max(0,y0-pad),bottom=Math.min(h-1,y1+pad),border=[];
 for(let x=left;x<=right;x+=Math.max(1,Math.floor(bw/65)))border.push(point(raw,w,x,top),point(raw,w,x,bottom));
 for(let y=top;y<=bottom;y+=Math.max(1,Math.floor(bh/25)))border.push(point(raw,w,left,y),point(raw,w,right,y));
 const bg=medianColor(border),uniformity=border.filter(p=>distance(p,bg)<48&&p[3]>230).length/Math.max(1,border.length),uniform=uniformity>=.91;
 const candidates=[],step=Math.max(1,Math.floor(Math.sqrt(bw*bh/6000)));
 for(let y=y0;y<y1;y+=step)for(let x=x0;x<x1;x+=step){const p=point(raw,w,x,y);if(p[3]>150&&distance(p,bg)>65)candidates.push(p);}
 candidates.sort((a,b)=>distance(b,bg)-distance(a,bg));
 const ink=candidates.length>=3?medianColor(candidates.slice(0,Math.max(3,Math.ceil(candidates.length*.6)))):[40,40,40];
 return {x0,y0,x1,y1,bw,bh,left,right,top,bottom,bg,uniform,uniformity,ink,contrast:distance(ink,bg),inkCount:candidates.length};
}
function lineStyle(ctx,content,a){
 const f=Math.min(500,Math.max(6,a.bh*1.09)),weight=600;ctx.font=weight+' '+f+'px Arial, "Noto Sans KR", sans-serif';
 const width=ctx.measureText(content).width,fs=clamp(Math.min(f,f*(a.bw+3)/Math.max(1,width)),6,500);
 return {x:a.x0,y:Math.max(0,a.y0-fs*.11),w:Math.max(a.bw+Math.max(4,fs*.25),width*fs/f+5),h:Math.max(a.bh+fs*.45,fs*1.23),text:content,fontSize:fs,color:rgb(...a.ink),fontWeight:weight};
}
// Keep every accepted original text crop, and only repair inside its own box.
 // The crop is shown until its editable text or typography changes.
async function reconstructText(c,lines,layoutRegions=[]){
 const w=c.width,h=c.height,ctx=c.getContext('2d',{willReadFrequently:true}),raw=ctx.getImageData(0,0,w,h).data,texts=[],boxes=[],review=[];
 for(const line of [...lines].sort((a,b)=>b.confidence-a.confidence)){
  const content=String(line.text||'').trim().replace(/\s+/g,' ');
  if(!/[\p{L}\p{N}]/u.test(content)||content.length>230)continue;
  const a=appearance(raw,w,h,line.box),b={x0:a.x0,y0:a.y0,x1:a.x1,y1:a.y1};
  if(a.bw<5||a.bh<5||a.bw*a.bh>w*h*.25)continue;
  // Never create two independently movable crops that share pixels.
  const padded={x0:Math.max(0,b.x0-1),y0:Math.max(0,b.y0-1),x1:Math.min(w,b.x1+1),y1:Math.min(h,b.y1+1)};
  if(boxes.some(q=>overlap(padded,q)>0))continue;
  const t=lineStyle(ctx,content,a);
  const box={x:padded.x0,y:padded.y0,w:padded.x1-padded.x0,h:padded.y1-padded.y0},size=box.w*box.h;
  const owner=layoutRegions.find(r=>regionCoverage(r,box)>=size*.995);
  let reasons=[];
  if(!owner&&layoutRegions.some(r=>regionCoverage(r,box)>0))continue; // OCR may merge adjacent cards; leave those pixels untouched for manual selection.
  if(line.confidence<(content.length<3?90:80))reasons.push('문자 인식 불확실');
  if(/(?:[가-힣] ){3,}[가-힣]/.test(content)||/[가-힣]\s+[0-9]\s+[가-힣]/.test(content)||/^[A-Za-z]{1,3}\s+\d{1,2}:/.test(content))reasons.push('한글 문장 확인 필요');
  if(!a.uniform)reasons.push('그림·무늬와 겹침');
  if(a.bh>Math.min(h*.045,62)||a.bh>Math.max(25,a.bw*.68)||t.fontSize<a.bh*.45)reasons.push('장식 글꼴 또는 큰 제목');
  if(a.inkCount<3||a.contrast<75)reasons.push('문자 윤곽 불명확');
  // Ensure the line contains mostly one ink color, not multiple illustrations.
  let ink=0,other=0,filled=0;
  const delta=a.bg.map((v,i)=>a.ink[i]-v),norm=delta.reduce((v,d)=>v+d*d,0);
  const sampleStep=Math.max(1,Math.floor(Math.sqrt(a.bw*a.bh/8000)));
  for(let y=a.y0;y<a.y1;y+=sampleStep)for(let x=a.x0;x<a.x1;x+=sampleStep){
   const p=point(raw,w,x,y);if(distance(p,a.bg)<50)continue;filled++;
   const mix=norm?clamp(delta.reduce((v,d,i)=>v+d*(p[i]-a.bg[i]),0)/norm,0,1):0;
   const expected=a.bg.map((v,i)=>v+mix*delta[i]);if(distance(p,expected)<70)ink++;else other++;
  }
  if(filled&&other/filled>.17)reasons.push('여러 색의 외곽선·장식');
  const confidence=Math.round(line.confidence),candidate={id:'ocr-'+a.x0+'-'+a.y0+'-'+a.bw+'-'+a.bh,x:a.x0,y:a.y0,w:a.bw,h:a.bh,text:content,fontSize:t.fontSize,color:t.color,confidence,layoutKey:owner?.key||null};
  if(reasons.length){if(confidence>=25&&review.length<100)review.push({...candidate,reason:reasons.join(' · ')});continue;}
  // Include a tiny fringe around the OCR box. Preserve exact pixels of the original
  // crop until the user changes the text, even if OCR's spelling is imperfect.
  const x=Math.max(0,a.x0-1),y=Math.max(0,a.y0-1),bw=Math.min(w-x,a.bw+2),bh=Math.min(h-y,a.bh+2);
  const crop=canvas(bw,bh),cx=crop.getContext('2d');cx.drawImage(c,x,y,bw,bh,0,0,bw,bh);
  const fill=ctx.getImageData(x,y,bw,bh),pixels=fill.data;
  for(let i=0;i<pixels.length;i+=4){
   const p=[pixels[i],pixels[i+1],pixels[i+2]];
   if(distance(p,a.bg)>20){pixels[i]=a.bg[0];pixels[i+1]=a.bg[1];pixels[i+2]=a.bg[2];}
  }
  ctx.putImageData(fill,x,y);
  texts.push({...t,x,y,w:bw,h:bh,confidence,layoutKey:owner?.key||null,glyphSrc:crop.toDataURL('image/png')});boxes.push({x0:x,y0:y,x1:x+bw,y1:y+bh});
 }
 return {texts:texts.sort((a,b)=>a.y-b.y||a.x-b.x),review:review.sort((a,b)=>a.y-b.y||a.x-b.x)};
}
export async function recognizeTextRegion(source,rect,progress=()=>{}){
 const c=canvas(Math.max(1,Math.round(rect.w)),Math.max(1,Math.round(rect.h)));c.getContext('2d').drawImage(source,rect.x,rect.y,rect.w,rect.h,0,0,c.width,c.height);
 // Upscale tiny selections before OCR.
 const scale=Math.min(3,Math.max(1,100/c.height));const work=canvas(Math.round(c.width*scale),Math.round(c.height*scale));work.getContext('2d').drawImage(c,0,0,work.width,work.height);
 const r=await recognize(work,progress,{region:true});const raw=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
 let box=r.lines.length?{x0:Math.min(...r.lines.map(l=>l.box.x0))/scale,y0:Math.min(...r.lines.map(l=>l.box.y0))/scale,x1:Math.max(...r.lines.map(l=>l.box.x1))/scale,y1:Math.max(...r.lines.map(l=>l.box.y1))/scale}:{x0:0,y0:0,x1:c.width,y1:c.height};
 const a=appearance(raw,c.width,c.height,box),text=r.text||r.lines.map(l=>l.text).join('\n');
 return {...lineStyle(c.getContext('2d'),text||'텍스트',a),x:rect.x+a.x0,y:rect.y+a.y0,text};
}
export async function separateImage(src,progress=()=>{},options={}){
 const im=await load(src),scale=Math.min(1,2800/Math.max(im.naturalWidth,im.naturalHeight)),w=Math.max(1,Math.round(im.naturalWidth*scale)),h=Math.max(1,Math.round(im.naturalHeight*scale)),c=canvas(w,h),ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(im,0,0,w,h);
 let lines=[],ocrFailed=false,texts=[],review=[];
 // Detect aligned cards before OCR, so text and illustrations are not misassigned to
 // different row fragments or disconnected from their own panel.
 const layoutRegions=w>=300&&h>=250?findCardRegions(ctx.getImageData(0,0,w,h).data,w,h):[];
 if(options.text!==false){
  try{progress('한글·영문 문자 인식 준비 중…',3);lines=(await recognize(c,progress,{precise:options.precise!==false})).lines;}catch(error){console.warn('Local OCR unavailable:',error);ocrFailed=true;}
  progress('원본 모양을 유지하며 안전한 글자만 분리 중…',77);({texts,review}=await reconstructText(c,lines,layoutRegions));
 }
 progress(layoutRegions.length?'카드 '+layoutRegions.length+'개를 각각 분리하고 그림 윤곽을 분석 중…':'그림 외곽선을 분석하고 있어요…',82);
 const cards=extractCardRegions(c,layoutRegions);
 let result;try{const {detectObjects}=await import('/object-separation.js?v=12');result=await detectObjects(c,progress,{safe:true,protectedRegions:[...review,...texts,...layoutRegions]});}catch(error){console.warn('Object detection failed:',error);result={background:c.toDataURL('image/png'),objects:[],restored:false};}
 progress('편집용 디자인 구성 완료',100);
 return {width:w,height:h,texts,review,objects:[...cards,...result.objects],cards:cards.length,background:result.background,restored:result.restored,ocrFailed,recognizedLines:lines.length};
}
