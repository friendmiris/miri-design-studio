// Detect repeated colored card panels from raster pixels before attempting OCR.
// This is a visual layout heuristic, not a reconstruction of hidden source layers.
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
export const overlapArea=(a,b)=>Math.max(0,Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x))*Math.max(0,Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y));
export function findCardRegions(raw,W,H){
 const step=Math.max(1,Math.ceil(Math.max(W,H)/800)),w=Math.ceil(W/step),h=Math.ceil(H/step);
 const mask=new Uint8Array(w*h),seen=new Uint8Array(w*h),queue=new Int32Array(w*h),components=[],all=[];
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=(Math.min(H-1,y*step)*W+Math.min(W-1,x*step))*4,max=Math.max(raw[i],raw[i+1],raw[i+2]),min=Math.min(raw[i],raw[i+1],raw[i+2]);
  if(raw[i+3]>200&&max-min>55&&(max-min)/Math.max(1,max)>.25&&max>105)mask[y*w+x]=1;
 }
 for(let i=0;i<mask.length;i++){
  if(!mask[i]||seen[i])continue;let head=0,tail=1,l=i%w,r=l,t=(i/w)|0,b=t;seen[i]=1;queue[0]=i;
  while(head<tail){let p=queue[head++],x=p%w,y=(p/w)|0;l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y);
   for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){if(!dx&&!dy)continue;let nx=x+dx,ny=y+dy;if(nx<0||nx>=w||ny<0||ny>=h)continue;let q=ny*w+nx;if(mask[q]&&!seen[q]){seen[q]=1;queue[tail++]=q;}}
  }
  const ww=r-l+1,hh=b-t+1,fill=tail/(ww*hh);
  const component={x:l*step,y:t*step,w:Math.min(W-l*step,ww*step),h:Math.min(H-t*step,hh*step),fill};if(tail>=15&&ww>=4&&hh>=4)all.push(component);
  if(ww*step<W*.105||ww*step>W*.38||hh*step<H*.055||hh*step>H*.32||ww/hh<.58||ww/hh>2.6||fill<.12)continue;
  components.push(component);
 }
 // A row must have at least three comparably sized panels with aligned edges.
 // Isolated artwork and wide connected banners therefore never become a card row.
 const sorted=components.sort((a,b)=>a.y-b.y||a.x-b.x),used=new Set(),rows=[];
 for(const seed of sorted){
  if(used.has(seed))continue;
  const row=sorted.filter(c=>!used.has(c)&&Math.abs(c.y-seed.y)<Math.max(8,seed.h*.17)&&Math.abs(c.y+c.h-seed.y-seed.h)<Math.max(10,seed.h*.18)&&c.w/seed.w>.70&&c.w/seed.w<1.42&&c.h/seed.h>.75&&c.h/seed.h<1.34).sort((a,b)=>a.x-b.x);
  const chosen=[];
  for(const c of row){
   const prev=chosen.at(-1);
   if(prev){const gap=c.x-(prev.x+prev.w);if(gap<-Math.min(prev.w,c.w)*.12)continue;if(gap>Math.max(prev.w,c.w)*.58){if(chosen.length<3)chosen.length=0;else break;}}
   chosen.push(c);
  }
  if(chosen.length<3)continue;
  const span=chosen.at(-1).x+chosen.at(-1).w-chosen[0].x;
  if(span<W*.45)continue;
  rows.push(chosen);chosen.forEach(c=>used.add(c));
 }
 const regions=[];
 for(const row of rows){
  for(let i=0;i<row.length;i++){
   const c=row[i],prev=row[i-1],next=row[i+1],pad=Math.max(2,step*2);
   const left=clamp(Math.max(c.x-pad,prev?Math.floor((prev.x+prev.w+c.x)/2):0),0,W-1);
   const right=clamp(Math.min(c.x+c.w+pad,next?Math.floor((c.x+c.w+next.x)/2):W),left+1,W);
   const top=clamp(c.y-pad,0,H-1),bottom=clamp(c.y+c.h+pad,top+1,H);
   const body={x:left,y:top,w:right-left,h:bottom-top},parts=[body];
   // A compact emblem immediately above and horizontally inside a card belongs
   // to that card, not to the header spanning the row. Only the emblem's local area
   // is added, leaving the empty corners and neighboring title alone.
   const emblems=all.filter(q=>q!==c&&q.y<top-2&&q.y>=top-c.h*.30&&q.y+q.h>=top-c.h*.09&&q.w<=c.w*.68&&q.h>=c.h*.065&&q.x>=left+c.w*.05&&q.x+q.w<=right-c.w*.05);
   for(const q of emblems){let l=clamp(q.x-pad,left,right-1),rr=clamp(q.x+q.w+pad,l+1,right),tt=clamp(q.y-pad,0,top-1);parts.push({x:l,y:tt,w:rr-l,h:top-tt});}
   const y=Math.min(...parts.map(p=>p.y)),rect={x:left,y,w:right-left,h:bottom-y};
   if(regions.some(x=>overlapArea(x,rect)>0))continue;
   regions.push({...rect,parts,key:'card-'+regions.length,label:'디자인 카드 '+(regions.length+1)});
  }
 }
 return regions.slice(0,24);
}
// Exact rectangular source crop. The unchanged composition reassembles the source;
// the underlying concealed pixels are estimates, not recovered original artwork.
export function regionCoverage(region,box){
 // Parts above the body may overlap one another; clamp to the candidate area.
 return Math.min(box.w*box.h,(region.parts||[region]).reduce((n,p)=>n+overlapArea(p,box),0));
}
export function extractCardRegions(c,regions){
 const ctx=c.getContext('2d',{willReadFrequently:true}),W=c.width,H=c.height,source=ctx.getImageData(0,0,W,H).data,objects=[];
 const rgb=(x,y)=>{const i=(clamp(y,0,H-1)*W+clamp(x,0,W-1))*4;return [source[i],source[i+1],source[i+2],source[i+3]]};
 const median=pts=>[0,1,2,3].map(k=>pts.map(p=>p[k]).sort((a,b)=>a-b)[Math.floor(pts.length/2)]??255);
 // Use adjacent, unoccluded paper samples. Neighboring cards are excluded.
 const inCard=(x,y)=>regions.some(r=>(r.parts||[r]).some(p=>x>=p.x&&x<p.x+p.w&&y>=p.y&&y<p.y+p.h));
 for(const r of regions){
  const crop=document.createElement('canvas');crop.width=r.w;crop.height=r.h;const cc=crop.getContext('2d');cc.drawImage(c,r.x,r.y,r.w,r.h,0,0,r.w,r.h);
  const shape=document.createElement('canvas');shape.width=r.w;shape.height=r.h;const sc=shape.getContext('2d');sc.fillStyle='#fff';for(const q of r.parts||[r])sc.fillRect(q.x-r.x,q.y-r.y,q.w,q.h);
  cc.globalCompositeOperation='destination-in';cc.drawImage(shape,0,0);cc.globalCompositeOperation='source-over';
  const samples=[];
  for(let d=2;d<=14;d+=4){
   for(let x=r.x;x<r.x+r.w;x+=Math.max(3,Math.round(r.w/45)))for(let y of [r.y-d,r.y+r.h+d])if(y>=0&&y<H&&!inCard(x,y))samples.push(rgb(x,y));
   for(let y=r.y;y<r.y+r.h;y+=Math.max(3,Math.round(r.h/35)))for(let x of [r.x-d,r.x+r.w+d])if(x>=0&&x<W&&!inCard(x,y))samples.push(rgb(x,y));
  }
  // Favor the dominant paper color, filtering nearby dark/saturated decoration.
  const pale=samples.filter(p=>Math.max(...p.slice(0,3))-Math.min(...p.slice(0,3))<75&&Math.min(...p.slice(0,3))>150);
  const bg=median(pale.length>samples.length*.25?pale:samples.length?samples:[[250,249,242,255]]);
  for(const q of r.parts||[r]){const patch=ctx.createImageData(q.w,q.h);for(let j=0;j<patch.data.length;j+=4)patch.data.set(bg,j);ctx.putImageData(patch,q.x,q.y);}
  objects.push({x:r.x,y:r.y,w:r.w,h:r.h,src:crop.toDataURL('image/png'),cutout:true,layoutKey:r.key,layoutCard:true,label:r.label});
 }
 return objects;
}
