// Contour cutouts and targeted GrabCut. Images are processed in the browser.
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
export const createCanvas=(w,h)=>Object.assign(document.createElement('canvas'),{width:Math.max(1,Math.round(w)),height:Math.max(1,Math.round(h))});
const ctx=c=>c.getContext('2d',{willReadFrequently:true});
let cvPromise;
export function loadCv(){
 if(!cvPromise)cvPromise=new Promise((resolve,reject)=>{
  const ready=async()=>{try{let cv=window.cv;if(!cv)throw Error('윤곽 인식 엔진을 불러오지 못했습니다.');if(cv.then)cv=await cv;if(!cv.Mat)await new Promise(r=>cv.onRuntimeInitialized=r);resolve(cv);}catch(e){reject(e);}};
  if(window.cv){ready();return;}let script=document.createElement('script');script.src='/vendor/vision/opencv.js';script.onload=ready;script.onerror=()=>reject(Error('윤곽 인식 엔진을 불러오지 못했습니다.'));document.head.append(script);
 }).catch(e=>{cvPromise=null;throw e;});
 return cvPromise;
}
function downsample(c,max=850){let s=Math.min(1,max/Math.max(c.width,c.height)),d=createCanvas(c.width*s,c.height*s);ctx(d).drawImage(c,0,0,d.width,d.height);return d;}
function dominant(data){
 const hist=new Map();for(let i=0;i<data.length;i+=16){if(data[i+3]<128)continue;let k=(data[i]>>4)*256+(data[i+1]>>4)*16+(data[i+2]>>4);let a=hist.get(k)||[0,0,0,0];a[0]++;a[1]+=data[i];a[2]+=data[i+1];a[3]+=data[i+2];hist.set(k,a);}
 let a=[...hist.values()].sort((a,b)=>b[0]-a[0])[0]||[1,255,255,255];return a.slice(1).map(n=>n/a[0]);
}
const diff=(r,g,b,c)=>Math.abs(r-c[0])+Math.abs(g-c[1])+Math.abs(b-c[2]);
function foreground(cv,d,w,h,bg,strict){
 let m=cv.Mat.zeros(h,w,cv.CV_8UC1),light=bg[0]*.299+bg[1]*.587+bg[2]*.114>185;
 for(let p=0;p<w*h;p++){let i=p*4,r=d[i],g=d[i+1],b=d[i+2],mx=Math.max(r,g,b),mn=Math.min(r,g,b),sat=(mx-mn)/Math.max(1,mx),lum=r*.299+g*.587+b*.114;if(d[i+3]<40)continue;
  let candidate=light?(lum<(strict?135:177)||sat>(strict?.45:.31)&&lum<(strict?203:226)||sat>(strict?.31:.23)&&lum<(strict?165:198)):(diff(r,g,b,bg)>(strict?170:100));
  if(light&&!strict&&diff(r,g,b,bg)>96&&sat>.14)candidate=true;
  if(diff(r,g,b,bg)<(strict?68:47))candidate=false;
  if(candidate)m.data[p]=255;
 }
 return m;
}
function maskCanvasFromBytes(bytes,w,h){const c=createCanvas(w,h),x=ctx(c),im=x.createImageData(w,h);for(let i=0;i<bytes.length;i++){im.data[4*i]=255;im.data[4*i+1]=255;im.data[4*i+2]=255;im.data[4*i+3]=bytes[i]?255:0;}x.putImageData(im,0,0);return c;}
function bounds(mask){let d=ctx(mask).getImageData(0,0,mask.width,mask.height).data,left=mask.width,top=mask.height,right=-1,bottom=-1,count=0;for(let y=0;y<mask.height;y++)for(let x=0;x<mask.width;x++)if(d[(y*mask.width+x)*4+3]>127){left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);count++;}return count?{x:left,y:top,w:right-left+1,h:bottom-top+1,count}:null;}
export function maskToLayer(source,mask){
 const b=bounds(mask);if(!b)return null;
 const w=source.width,h=source.height,x=Math.max(0,Math.floor(b.x/mask.width*w)-1),y=Math.max(0,Math.floor(b.y/mask.height*h)-1),right=Math.min(w,Math.ceil((b.x+b.w)/mask.width*w)+1),bottom=Math.min(h,Math.ceil((b.y+b.h)/mask.height*h)+1);
 const c=createCanvas(right-x,bottom-y),cc=ctx(c);cc.drawImage(source,-x,-y);
 cc.globalCompositeOperation='destination-in';cc.imageSmoothingEnabled=false;cc.drawImage(mask,-x,-y,w,h);cc.globalCompositeOperation='source-over';
 return {x,y,w:c.width,h:c.height,src:c.toDataURL('image/png'),cutout:true};
}
function unionMask(masks,w,h){let u=createCanvas(w,h),uc=ctx(u);uc.imageSmoothingEnabled=false;for(let m of masks)uc.drawImage(m,0,0,w,h);return u;}
function isTransparent(source){let sample=downsample(source,100),d=ctx(sample).getImageData(0,0,sample.width,sample.height).data;let n=0;for(let i=3;i<d.length;i+=4)if(d[i]<50)n++;return n/(d.length/4)>.12;}
function maskMat(cv,mask,w,h){let c=createCanvas(w,h);let cc=ctx(c);cc.imageSmoothingEnabled=false;cc.drawImage(mask,0,0,w,h);let d=cc.getImageData(0,0,w,h).data,m=cv.Mat.zeros(h,w,cv.CV_8UC1);for(let p=0;p<w*h;p++)m.data[p]=d[4*p+3]>127?255:0;return m;}
function canvasFromRgb(cv,mat){const c=createCanvas(mat.cols,mat.rows),cc=ctx(c),p=cc.createImageData(c.width,c.height);for(let i=0;i<c.width*c.height;i++){p.data[4*i]=mat.data[3*i];p.data[4*i+1]=mat.data[3*i+1];p.data[4*i+2]=mat.data[3*i+2];p.data[4*i+3]=255;}cc.putImageData(p,0,0);return c;}
// Smooth uniform paper behind a formerly occupied contour; retain the original unchanged outside masks.
function flatColors(data,w,h,masks,patch){
 for(const mask of masks){let b=bounds(mask);if(!b)continue;let m=createCanvas(w,h),mc=ctx(m);mc.imageSmoothingEnabled=false;mc.drawImage(mask,0,0,w,h);let md=mc.getImageData(0,0,w,h).data;let hist=new Map(),points=[];
  let left=clamp(Math.floor(b.x/mask.width*w)-4,0,w-1),top=clamp(Math.floor(b.y/mask.height*h)-4,0,h-1),right=clamp(Math.ceil((b.x+b.w)/mask.width*w)+4,0,w-1),bottom=clamp(Math.ceil((b.y+b.h)/mask.height*h)+4,0,h-1);
  for(let y=top;y<=bottom;y+=2)for(let x=left;x<=right;x+=2){let p=y*w+x;if(md[p*4+3]>127)continue;let near=false;for(let [dx,dy] of [[3,0],[-3,0],[0,3],[0,-3]]){let nx=x+dx,ny=y+dy;if(nx>=0&&nx<w&&ny>=0&&ny<h&&md[(ny*w+nx)*4+3]>127){near=true;break;}}if(!near)continue;let i=p*4;if(data[i+3]<128)continue;let r=data[i],g=data[i+1],bb=data[i+2],key=(r>>4)*256+(g>>4)*16+(bb>>4),z=hist.get(key)||[0,0,0,0];z[0]++;z[1]+=r;z[2]+=g;z[3]+=bb;hist.set(key,z);points.push([r,g,bb]);}
  if(points.length<8)continue;
  let winner=[...hist.values()].sort((a,b)=>b[0]-a[0])[0],color=winner.slice(1).map(n=>n/winner[0]);
  if(points.filter(p=>diff(...p,color)<65).length/points.length<.73)continue;
  let pc=ctx(patch);pc.save();let fill=createCanvas(w,h),fc=ctx(fill);fc.fillStyle='rgb('+color.map(Math.round).join(',')+')';fc.fillRect(0,0,w,h);fc.globalCompositeOperation='destination-in';fc.drawImage(m,0,0);pc.drawImage(fill,0,0);pc.restore();
 }
}
export async function repairBackground(source,masks,{repair=true}={}){
 let union=unionMask(masks,source.width,source.height),base=createCanvas(source.width,source.height),bc=ctx(base);bc.drawImage(source,0,0);bc.globalCompositeOperation='destination-out';bc.imageSmoothingEnabled=false;bc.drawImage(union,0,0);bc.globalCompositeOperation='source-over';
 if(!repair||!masks.length||isTransparent(source))return base.toDataURL('image/png');
 const cv=await loadCv(),small=downsample(source,740),w=small.width,h=small.height,raw=ctx(small).getImageData(0,0,w,h);let rgba,rgb,out,mask,patch;
 try{rgba=cv.matFromImageData(raw);rgb=new cv.Mat();out=new cv.Mat();cv.cvtColor(rgba,rgb,cv.COLOR_RGBA2RGB);mask=maskMat(cv,union,w,h);cv.inpaint(rgb,mask,out,4,cv.INPAINT_TELEA);patch=canvasFromRgb(cv,out);flatColors(raw.data,w,h,masks,patch);}
 finally{for(const m of [rgba,rgb,out,mask])m?.delete();}
 let full=createCanvas(source.width,source.height),fc=ctx(full);fc.drawImage(patch,0,0,full.width,full.height);fc.globalCompositeOperation='destination-in';fc.imageSmoothingEnabled=false;fc.drawImage(union,0,0);bc.drawImage(full,0,0);
 return base.toDataURL('image/png');
}
// Only separate a visibly connected wide row where its silhouette has narrow gaps.
// Never divide the surrounding page or force a fixed grid.
function splitWideMask(bytes,w,h,rawFg){
 let left=w,right=-1,top=h,bottom=-1;for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(bytes[y*w+x]){left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);}
 let bw=right-left+1,bh=bottom-top+1;if(!bw||!bh)return [bytes];
 const cropMask=(l,t,r,b)=>{let data=new Uint8Array(bytes.length),n=0;for(let y=t;y<b;y++)for(let x=l;x<r;x++){let p=y*w+x;if(bytes[p]){data[p]=255;n++;}}return {data,n};};
 // Long decorative strips sometimes touch the bottom of a character contour.
 // Split only at a clear expansion from a narrow silhouette to a wide, thin band.
 if(bw/bh>1.35&&bw>w*.27&&bh>35){
  let rows=new Float32Array(bh);for(let y=top;y<=bottom;y++){let count=0;for(let x=left;x<=right;x++)if(bytes[y*w+x])count++;rows[y-top]=count/bw;}
  let upper=rows.slice(0,Math.floor(bh*.69)).reduce((a,b)=>a+b,0)/Math.floor(bh*.69);
  if(upper<.55){for(let j=Math.floor(bh*.79);j<bh-4;j++){let prev=(rows[j-3]+rows[j-2]+rows[j-1])/3,next=(rows[j]+rows[j+1]+rows[j+2])/3;
   if(prev<.58&&next>.73&&next-prev>.19){let a=cropMask(left,top,right+1,top+j),b=cropMask(left,top+j,right+1,bottom+1);if(a.n>bh*bh*.2&&b.n>bw*3)return [a.data,b.data];}
  }}
 }
 if(bw<.52*w||bh<.065*h||bw/bh<3.3)return [bytes];
 let columns=new Float32Array(bw),ink=new Float32Array(bw);
 for(let x=left;x<=right;x++){let count=0,inkCount=0;for(let y=top;y<=bottom;y++){let p=y*w+x;if(bytes[p]){count++;if(rawFg[p])inkCount++;}}columns[x-left]=count/bh;ink[x-left]=inkCount/bh;}
 let scores=columns.map((v,i)=>v*.18+ink[i]*.82),mean=scores.reduce((a,b)=>a+b,0)/bw,space=Math.max(20,Math.round(bh*.64)),cuts=[],run=[];
 const peak=(from,to)=>{let max=0;for(let i=Math.max(0,from);i<Math.min(bw,to);i++)max=Math.max(max,scores[i]);return max;};
 for(let i=space;i<bw-space;i++){let score=(scores[i-1]+2*scores[i]+scores[i+1])/4,span=Math.max(4,Math.round(bh*.09));if(score<Math.min(.29,mean*.62)&&peak(i-span,i)>score+.14&&peak(i+1,i+span+1)>score+.14)run.push({i,score});else if(run.length){cuts.push(run.sort((a,b)=>a.score-b.score)[0]);run=[];}}
 if(run.length)cuts.push(run.sort((a,b)=>a.score-b.score)[0]);
 cuts.sort((a,b)=>a.score-b.score);let chosen=[];for(let q of cuts){if(chosen.length===4)break;if(chosen.every(c=>Math.abs(c-q.i)>space))chosen.push(q.i);}
 if(!chosen.length)return [bytes];
 chosen.sort((a,b)=>a-b);let edges=[0,...chosen,bw],parts=[];
 for(let k=0;k<edges.length-1;k++){let piece=cropMask(left+edges[k],top,left+edges[k+1],bottom+1);if(piece.n<Math.max(25,bh*bh*.09))return [bytes];parts.push(piece.data);}
 return parts;
}
function largestIsland(bytes,w,h){
 let visited=new Uint8Array(bytes.length),queue=new Int32Array(bytes.length),largest=[];
 for(let i=0;i<bytes.length;i++){if(!bytes[i]||visited[i])continue;let head=0,tail=1;queue[0]=i;visited[i]=1;while(head<tail){let p=queue[head++],x=p%w,y=Math.floor(p/w);for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){let nx=x+dx,ny=y+dy;if(nx<0||nx>=w||ny<0||ny>=h)continue;let q=ny*w+nx;if(bytes[q]&&!visited[q]){visited[q]=1;queue[tail++]=q;}}}if(tail>largest.length)largest=queue.slice(0,tail);}
 let result=new Uint8Array(bytes.length);for(let p of largest)result[p]=255;return result;
}
// Convert only unmistakably solid rectangles to native editable shapes.
function nativeRectangle(source,entry){
 const b=entry.box,mask=entry.mask;if(b.w<26||b.h<20||b.count/(b.w*b.h)<.94)return null;
 const x=Math.ceil((b.x+1)/mask.width*source.width),y=Math.ceil((b.y+1)/mask.height*source.height),right=Math.floor((b.x+b.w-1)/mask.width*source.width),bottom=Math.floor((b.y+b.h-1)/mask.height*source.height),w=right-x,h=bottom-y;if(w<20||h<15)return null;
 const c=ctx(source),pixels=c.getImageData(x,y,w,h).data,foreground=dominant(pixels);let same=0,all=0;
 for(let i=0;i<pixels.length;i+=Math.max(4,Math.floor(pixels.length/16000/4)*4)){all++;if(pixels[i+3]>230&&diff(pixels[i],pixels[i+1],pixels[i+2],foreground)<26)same++;}
 if(same/Math.max(1,all)<.97)return null;
 return {kind:'rect',x,y,w,h,fill:'#'+foreground.map(v=>Math.round(v).toString(16).padStart(2,'0')).join('')};
}
export async function detectObjects(source,progress=()=>{},{safe=false,protectedRegions=[]}={}){
 const cv=await loadCv(),small=downsample(source,850),w=small.width,h=small.height,n=w*h,raw=ctx(small).getImageData(0,0,w,h).data,bg=dominant(raw),accepted=[],occupied=new Uint8Array(n);
 progress('그림 윤곽 분석 중…',87);
 for(let pass=0;pass<2;pass++){
  let fg=foreground(cv,raw,w,h,bg,!!pass),closed=new cv.Mat(),kernel=cv.getStructuringElement(cv.MORPH_ELLIPSE,new cv.Size(pass?2:3,pass?2:3)),contours=new cv.MatVector(),hier=new cv.Mat();
  try{
   cv.morphologyEx(fg,closed,cv.MORPH_CLOSE,kernel);
   cv.findContours(closed,contours,hier,cv.RETR_EXTERNAL,cv.CHAIN_APPROX_SIMPLE);
   let candidates=[];
   for(let i=0;i<contours.size();i++){let c=contours.get(i);try{let r=cv.boundingRect(c),area=cv.contourArea(c);if(area<Math.max(28,n*.00025)||r.width<8||r.height<8||r.width*r.height>n*.43||area/(r.width*r.height)<.12)continue;candidates.push({i,r,area});}finally{c.delete();}}
   candidates.sort((a,b)=>b.area-a.area);
   for(const candidate of candidates){
    if(accepted.length>=34)break;
    let m=cv.Mat.zeros(h,w,cv.CV_8UC1),expanded=new cv.Mat(),dk=cv.getStructuringElement(cv.MORPH_ELLIPSE,new cv.Size(3,3));
    try{cv.drawContours(m,contours,candidate.i,new cv.Scalar(255),-1);cv.dilate(m,expanded,dk);let data=expanded.data,overlap=0,area=0;for(let p=0;p<n;p++){if(data[p]){area++;if(occupied[p])overlap++;}}
     if(!area||overlap/area>.16)continue;
     let clean=new Uint8Array(n);for(let p=0;p<n;p++)if(data[p]&&!occupied[p])clean[p]=255;
     // In safe mode do not split a connected illustration/banner along guessed cuts.
     for(const piece of safe?[clean]:splitWideMask(clean,w,h,fg.data)){
      let cont=maskCanvasFromBytes(piece,w,h);let box=bounds(cont);if(!box)continue;
      if(safe){
       if(protectedRegions.some(a=>{let x=a.x/source.width*w,y=a.y/source.height*h,bw=a.w/source.width*w,bh=a.h/source.height*h;let overlap=Math.max(0,Math.min(box.x+box.w,x+bw)-Math.max(box.x,x))*Math.max(0,Math.min(box.y+box.h,y+bh)-Math.max(box.y,y));return overlap>Math.min(bw*bh,box.w*box.h)*.16;}))continue;
       if(box.w*box.h>n*.11||box.w>w*.48||box.h>h*.42||box.w<12||box.h<12)continue;
       // Only detach a distinct silhouette when the surrounding rectangle is mostly
       // one color (or transparent), not another connected object or patterned art.
       let pts=[],l=Math.max(0,box.x-3),t=Math.max(0,box.y-3),r=Math.min(w-1,box.x+box.w+2),b=Math.min(h-1,box.y+box.h+2);
       for(let x=l;x<=r;x+=2){pts.push((t*w+x)*4,(b*w+x)*4);}
       for(let y=t;y<=b;y+=2){pts.push((y*w+l)*4,(y*w+r)*4);}
       let transparent=pts.filter(i=>raw[i+3]<50).length/Math.max(1,pts.length);
       let border=new Uint8ClampedArray(pts.length*4);pts.forEach((i,j)=>border.set(raw.subarray(i,i+4),j*4));let color=dominant(border);
       let ratio=pts.filter(i=>diff(raw[i],raw[i+1],raw[i+2],color)<60&&raw[i+3]>180).length/Math.max(1,pts.length);
       if(ratio<.88&&transparent<.90)continue;
      }
      for(let p=0;p<n;p++)if(piece[p])occupied[p]=1;
      // Both the hole and cutout use the same nearest-neighbor mask expansion.
      accepted.push({mask:cont,box,area:box.count});
     }
    }finally{m.delete();expanded.delete();dk.delete();}
   }
  }finally{fg.delete();closed.delete();kernel.delete();contours.delete();hier.delete();}
 }
 // Sort from larger shapes to smaller details, without arbitrary rectangular crops.
 accepted.sort((a,b)=>b.area-a.area);
 progress('분리한 그림의 뒤쪽 배경 복원 중…',92);
 let background;
 try{background=await repairBackground(source,accepted.map(a=>a.mask));}catch(e){console.warn('Background inpainting unavailable',e);background=source.toDataURL('image/png');return {background,objects:[],restored:false};}
 let objects=accepted.map(a=>(!safe&&nativeRectangle(source,a))||maskToLayer(source,a.mask)).filter(Boolean);
 return {background,objects,restored:true};
}
export async function smartMask(source,rect,{keepAll=false}={}){
 const cv=await loadCv();let pad=Math.max(8,Math.round(Math.min(rect.w,rect.h)*.23)),l=clamp(rect.x-pad,0,source.width-1),t=clamp(rect.y-pad,0,source.height-1),r=clamp(rect.x+rect.w+pad,l+1,source.width),b=clamp(rect.y+rect.h+pad,t+1,source.height);
 let crop=createCanvas(r-l,b-t);ctx(crop).drawImage(source,-l,-t);let small=downsample(crop,720),w=small.width,h=small.height,raw=ctx(small).getImageData(0,0,w,h);
 let x=clamp(Math.round((rect.x-l)/(r-l)*w),1,w-3),y=clamp(Math.round((rect.y-t)/(b-t)*h),1,h-3),right=clamp(Math.round((rect.x+rect.w-l)/(r-l)*w),x+2,w-1),bottom=clamp(Math.round((rect.y+rect.h-t)/(b-t)*h),y+2,h-1);
 let a,rgb,m,bg,fg;
 try{a=cv.matFromImageData(raw);rgb=new cv.Mat();cv.cvtColor(a,rgb,cv.COLOR_RGBA2RGB);m=cv.Mat.zeros(h,w,cv.CV_8UC1);bg=new cv.Mat();fg=new cv.Mat();cv.grabCut(rgb,m,new cv.Rect(x,y,right-x,bottom-y),bg,fg,3,cv.GC_INIT_WITH_RECT);let bytes=new Uint8Array(w*h);for(let i=0;i<bytes.length;i++)if(m.data[i]===cv.GC_FGD||m.data[i]===cv.GC_PR_FGD)bytes[i]=255;let local=maskCanvasFromBytes(keepAll?bytes:largestIsland(bytes,w,h),w,h),full=createCanvas(source.width,source.height),fc=ctx(full);fc.imageSmoothingEnabled=false;fc.drawImage(local,l,t,r-l,b-t);if(!bounds(full))throw Error('윤곽을 찾지 못했어요. 자유 윤곽 또는 브러시로 영역을 선택해주세요.');return full;}
 finally{for(const mat of [a,rgb,m,bg,fg])mat?.delete();}
}
