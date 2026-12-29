// Local OCR and layout-aware raster region separation. No image is sent to an OCR server.
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
const rgb=(r,g,b)=>'#'+[r,g,b].map(n=>Math.round(clamp(n,0,255)).toString(16).padStart(2,'0')).join('');
const distance=(a,b)=>Math.abs(a[0]-b[0])+Math.abs(a[1]-b[1])+Math.abs(a[2]-b[2]);
const canvas=(w,h)=>Object.assign(document.createElement('canvas'),{width:w,height:h});
async function load(src){const im=new Image();im.src=src;await im.decode();return im;}
function point(data,w,x,y){let i=(y*w+x)*4;return [data[i],data[i+1],data[i+2],data[i+3]];}
function medianColor(points){return [0,1,2].map(i=>{let sorted=points.map(p=>p[i]).sort((a,b)=>a-b);return sorted[Math.floor(sorted.length/2)]??255;});}
const hangul=/[가-힣]/,word=/[\p{L}\p{N}]/u;
// 낱말 단위로 줄을 다시 만든다. 멀리 떨어진 장식(♥ 등)은 줄에서 빼야 지워지지 않는다.
function getLines(result,scale=1){
 const lines=[];
 for(const block of result.blocks||[])for(const para of block.paragraphs||[])for(const line of para.lines||[]){
  let words=(line.words||[]).filter(w=>w.text?.trim()&&w.confidence>25);
  if(!words.length)continue;
  const hs=words.map(w=>w.bbox.y1-w.bbox.y0).sort((a,b)=>a-b),em=hs[hs.length>>1];
  // 한글·숫자 한 글자(월 · 수 · 금)는 남기고, 떨어진 기호만 뺀다.
  const edge=(w,n)=>n>em*.6&&(!word.test(w.text)||(/^[^가-힣0-9]$/.test(w.text.trim())&&n>em));
  while(words.length>1&&edge(words.at(-1),words.at(-1).bbox.x0-words.at(-2).bbox.x1))words.pop();
  while(words.length>1&&edge(words[0],words[1].bbox.x0-words[0].bbox.x1))words.shift();
  let text=words[0].text;
  for(let i=1;i<words.length;i++){const prev=words[i-1],w=words[i];
   const tight=/[가-힣0-9]$/.test(prev.text)&&hangul.test(w.text[0])&&w.bbox.x0-prev.bbox.x1<em*.22;
   text+=(tight?'':' ')+w.text;}
  const box={x0:Math.min(...words.map(w=>w.bbox.x0))/scale,y0:Math.min(...words.map(w=>w.bbox.y0))/scale,x1:Math.max(...words.map(w=>w.bbox.x1))/scale,y1:Math.max(...words.map(w=>w.bbox.y1))/scale};
  lines.push({text,confidence:words.reduce((a,w)=>a+w.confidence,0)/words.length,box});
 }
 return lines;
}
// 같은 높이에 가깝게 붙은 조각 줄은 한 줄로 합친다.
function mergeRows(lines){
 const out=[];
 for(const line of [...lines].sort((a,b)=>a.box.x0-b.box.x0)){
  const b=line.box,h=b.y1-b.y0;
  const host=out.find(o=>{const q=o.box,oh=q.y1-q.y0;return Math.min(q.y1,b.y1)-Math.max(q.y0,b.y0)>Math.min(h,oh)*.6&&Math.max(h,oh)<Math.min(h,oh)*1.45&&b.x0-q.x1<Math.min(h,oh)*.9&&b.x0>q.x0;});
  if(!host){out.push({...line,box:{...b}});continue;}
  host.text+=' '+line.text;host.confidence=Math.min(host.confidence,line.confidence);
  host.box={x0:host.box.x0,y0:Math.min(host.box.y0,b.y0),x1:Math.max(host.box.x1,b.x1),y1:Math.max(host.box.y1,b.y1)};
 }
 return out.sort((a,b)=>a.box.y0-b.box.y0||a.box.x0-b.box.x0);
}
// 한 줄만 잘라 흰 바탕의 검은 글씨로 만들어 다시 읽는다.
function lineImage(c,box){
 const h=box.y1-box.y0,pad=h*.18,x=Math.max(0,box.x0-pad),y=Math.max(0,box.y0-pad),w=Math.min(c.width-x,box.x1-box.x0+pad*2),hh=Math.min(c.height-y,h+pad*2),s=64/h;
 const out=canvas(Math.round(w*s)+40,Math.round(hh*s)+40),o=out.getContext('2d',{willReadFrequently:true});o.fillStyle='#fff';o.fillRect(0,0,out.width,out.height);
 o.drawImage(c,x,y,w,hh,20,20,w*s,hh*s);
 const im=o.getImageData(20,20,Math.floor(w*s),Math.floor(hh*s)),d=im.data,gray=i=>d[i]*.3+d[i+1]*.6+d[i+2]*.1,edge=[];
 for(let i=0;i<im.width;i++)edge.push(gray(i*4),gray(((im.height-1)*im.width+i)*4));
 const back=edge.sort((a,b)=>a-b)[edge.length>>1];let max=1;for(let i=0;i<d.length;i+=4)max=Math.max(max,Math.abs(gray(i)-back));
 for(let i=0;i<d.length;i+=4)d[i]=d[i+1]=d[i+2]=255-Math.min(255,Math.abs(gray(i)-back)/max*300);
 o.putImageData(im,20,20);return out;
}
async function recognize(c,progress){
 const root=location.origin+'/vendor/ocr/';
 let worker;
 try{
  const lib=await import(root+'tesseract.esm.min.js');
  const engine=lib.default||lib;
  worker=await engine.createWorker(['kor','eng'],1,{workerPath:root+'worker.min.js',corePath:root+'tesseract-core-lstm.wasm.js',langPath:root.slice(0,-1),workerBlobURL:false,logger:m=>{const p=Number(m.progress)||0;progress(m.status==='recognizing text'?'한글·영문 글자 인식 중…':'문자 인식 엔진 준비 중…',m.status==='recognizing text'?18+p*55:5+p*12);}});
  await worker.setParameters({tessedit_pageseg_mode:'11',preserve_interword_spaces:'1'});
  const read=async(image,scale)=>getLines((await worker.recognize(image,{},{blocks:true})).data,scale);
  // 작은 글자를 위해 키워서 한 번 읽는다.
  const scale=Math.min(2,2400/Math.max(c.width,c.height));
  const big=canvas(Math.round(c.width*scale),Math.round(c.height*scale));big.getContext('2d').drawImage(c,0,0,big.width,big.height);
  const lines=mergeRows(await read(big,scale));
  await worker.setParameters({tessedit_pageseg_mode:'7'});
  for(const line of lines){
   const [again]=await read(lineImage(c,line.box),1);
   if(again&&again.confidence>line.confidence+2&&again.text.length>=line.text.length*.75)Object.assign(line,{text:again.text,confidence:again.confidence});
  }
  return lines;
 }finally{if(worker)await worker.terminate().catch(()=>{});}
}
function reconstructText(c,lines){
 const w=c.width,h=c.height,ctx=c.getContext('2d',{willReadFrequently:true}),raw=ctx.getImageData(0,0,w,h).data,texts=[],boxes=[];
 for(const line of lines){
  const content=String(line.text||'').trim().replace(/\s+/g,' ');
  if(!/[가-힣A-Za-z0-9]/.test(content)||content.length<2||line.confidence<55||content.length>200)continue;
  const b=line.box,x0=clamp(Math.floor(b.x0),0,w-1),y0=clamp(Math.floor(b.y0),0,h-1),x1=clamp(Math.ceil(b.x1),x0+1,w),y1=clamp(Math.ceil(b.y1),y0+1,h),bw=x1-x0,bh=y1-y0;
  if(bw<11||bh<7||bw*bh>w*h*.2||boxes.some(q=>{const ix=Math.min(x1,q.x1)-Math.max(x0,q.x0),iy=Math.min(y1,q.y1)-Math.max(y0,q.y0);return ix>0&&iy>0&&ix*iy>.3*Math.min(bw*bh,(q.x1-q.x0)*(q.y1-q.y0));}))continue;
  const pad=clamp(Math.round(bh*.1),2,6),left=Math.max(0,x0-pad),right=Math.min(w-1,x1+pad),top=Math.max(0,y0-Math.min(pad,3)),bottom=Math.min(h-1,y1+Math.min(pad,3));
  const border=[];
  for(let x=left;x<=right;x+=Math.max(1,Math.floor(bw/60))){border.push(point(raw,w,x,top),point(raw,w,x,bottom));}
  for(let y=top;y<=bottom;y+=Math.max(1,Math.floor(bh/20))){border.push(point(raw,w,left,y),point(raw,w,right,y));}
  const bg=medianColor(border);
  // Preserve complex illustrations: only erase OCR text when its surrounding background is reliably uniform.
  if(border.filter(p=>distance(p,bg)<100&&p[3]>220).length/border.length<.77)continue;
  const candidates=[],step=Math.max(1,Math.floor(Math.sqrt(bw*bh/5000)));
  for(let y=y0;y<y1;y+=step)for(let x=x0;x<x1;x+=step){let p=point(raw,w,x,y);if(p[3]>200&&distance(p,bg)>115)candidates.push(p);}
  if(candidates.length<6)continue;
  const ink=medianColor(candidates);
  if(distance(ink,bg)<105)continue;
  const weight=600,initial=bh*1.02;ctx.font=weight+' '+initial+'px Arial, "Noto Sans KR", sans-serif';
  const measuring=ctx.measureText(content).width;
  const fontSize=clamp(Math.min(initial,initial*(bw+4)/Math.max(1,measuring)),6,500);
  if(fontSize<bh*.4)continue;
  // Replace only the detected text rectangle, preserving a nearby flat/slowly varying background.
  const fill=ctx.getImageData(left,top,right-left+1,bottom-top+1),pixels=fill.data;
  for(let y=0;y<fill.height;y++)for(let x=0;x<fill.width;x++){
   const i=(y*fill.width+x)*4,p=[pixels[i],pixels[i+1],pixels[i+2]];
   if(distance(p,bg)>36){pixels[i]=bg[0];pixels[i+1]=bg[1];pixels[i+2]=bg[2];}
  }
  ctx.putImageData(fill,left,top);
  texts.push({x:x0,y:Math.max(0,y0+bh/2-fontSize*.6),w:Math.min(w-x0,Math.max(bw+fontSize*.2,measuring*fontSize/initial+3)),h:Math.max(bh+fontSize*.5,fontSize*1.25),text:content,fontSize,color:rgb(...ink),fontWeight:weight});
  boxes.push({x0,y0,x1,y1});
 }
 return texts;
}
export async function separateImage(src,progress=()=>{},options={}){
 const im=await load(src),scale=Math.min(1,2800/Math.max(im.naturalWidth,im.naturalHeight)),w=Math.max(1,Math.round(im.naturalWidth*scale)),h=Math.max(1,Math.round(im.naturalHeight*scale)),c=canvas(w,h),ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(im,0,0,w,h);
 let lines=[],ocrFailed=false,texts=[];
 if(options.text!==false){
  try{progress('한글·영문 문자 인식 준비 중…',3);let timer;try{lines=await Promise.race([recognize(c,progress),new Promise((_,reject)=>timer=setTimeout(()=>reject(Error('문자 인식 시간 초과')),115000))]);}finally{clearTimeout(timer);}}catch(error){console.warn('Local OCR unavailable:',error);ocrFailed=true;}
  progress('인식된 글자를 개별 텍스트로 변환 중…',77);texts=reconstructText(c,lines);
  // 지운 그림을 다시 읽어 첫 번째에 놓친 글자를 마저 찾는다.
  if(texts.length){try{const rest=await recognize(c,progress);texts=texts.concat(reconstructText(c,rest.filter(l=>l.confidence>=70&&((l.text.match(/[가-힣0-9]/g)||[]).length>=2||/[A-Za-z]{3}/.test(l.text)))));}catch(error){console.warn('Second OCR pass skipped:',error);}}
 }
 progress('그림 외곽선을 분석하고 있어요…',82);
 let result;try{const {detectObjects}=await import('/object-separation.js');result=await detectObjects(c,progress);}catch(error){console.warn('Object detection failed:',error);result={background:c.toDataURL('image/png'),objects:[],restored:false};}
 if(result.restored){
  try{progress('카드·버튼·띠를 분리하는 중…',96);const {detectPanels}=await import('/panel-separation.js');result=await detectPanels(result);}
  catch(error){console.warn('Panel detection skipped:',error);}
 }
 progress('편집용 디자인 구성 완료',100);
 return {width:w,height:h,texts,objects:result.objects,background:result.background,restored:result.restored,ocrFailed,recognizedLines:lines.length};
}
