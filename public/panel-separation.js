// 카드·버튼·띠처럼 단색으로 넓게 칠해진 면을 따로 떼어낸다.
import {createCanvas,maskToLayer,repairBackground} from './object-separation.js';

async function load(src){const im=new Image();im.src=src;await im.decode();return im;}

export async function detectPanels(result){
 const image=await load(result.background),full=createCanvas(image.naturalWidth,image.naturalHeight);full.getContext('2d').drawImage(image,0,0);
 const s=Math.min(1,900/Math.max(full.width,full.height)),small=createCanvas(full.width*s,full.height*s),sc=small.getContext('2d',{willReadFrequently:true});
 sc.drawImage(full,0,0,small.width,small.height);
 const w=small.width,h=small.height,n=w*h,d=sc.getImageData(0,0,w,h).data;
 const near=(a,b,limit)=>Math.abs(d[a*4]-d[b*4])+Math.abs(d[a*4+1]-d[b*4+1])+Math.abs(d[a*4+2]-d[b*4+2])<=limit;
 const seen=new Uint8Array(n),queue=new Int32Array(n),found=[];
 for(let start=0;start<n;start++){
  if(seen[start])continue;
  let head=0,tail=1,x0=w,y0=h,x1=0,y1=0;queue[0]=start;seen[start]=1;
  while(head<tail){
   const p=queue[head++],x=p%w,y=(p/w)|0;x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);
   for(const q of [x>0?p-1:-1,x<w-1?p+1:-1,y>0?p-w:-1,y<h-1?p+w:-1])if(q>=0&&!seen[q]&&near(p,q,7)&&near(start,q,24)){seen[q]=1;queue[tail++]=q;}
  }
  const bw=x1-x0+1,bh=y1-y0+1;
  // 화면 전체에 걸친 바탕과 아주 작은 점은 제외한다.
  if(tail<n*.006||bw*bh>n*.6||bw<14||bh<14||(x0===0&&x1===w-1&&y0===0)||(y0===0&&y1===h-1)||(x0===0&&x1===w-1&&y1===h-1))continue;
  // 안쪽 구멍(남은 글자 자국, 올려진 장식)을 채운 모양을 만든다.
  const inside=new Uint8Array(bw*bh);for(let i=0;i<tail;i++){const p=queue[i];inside[((p/w|0)-y0)*bw+p%w-x0]=1;}
  const outside=new Uint8Array(bw*bh),stack=[];
  const push=i=>{if(!inside[i]&&!outside[i]){outside[i]=1;stack.push(i);}};
  for(let x=0;x<bw;x++){push(x);push((bh-1)*bw+x);}for(let y=0;y<bh;y++){push(y*bw);push(y*bw+bw-1);}
  while(stack.length){const i=stack.pop(),x=i%bw,y=(i/bw)|0;if(x>0)push(i-1);if(x<bw-1)push(i+1);if(y>0)push(i-bw);if(y<bh-1)push(i+bw);}
  let area=0;for(let i=0;i<bw*bh;i++)if(!outside[i])area++;
  if(area<bw*bh*.72)continue;
  found.push({x0,y0,bw,bh,outside,area});
 }
 if(!found.length)return result;
 found.sort((a,b)=>b.area-a.area);
 const masks=found.slice(0,30).map(f=>{
  const mask=createCanvas(w,h),mc=mask.getContext('2d',{willReadFrequently:true}),im=mc.createImageData(w,h);
  for(let y=0;y<f.bh;y++)for(let x=0;x<f.bw;x++)if(!f.outside[y*f.bw+x]){
   // 가장자리의 흐린 테두리까지 한 픽셀 넓힌다.
   for(const [dx,dy] of [[0,0],[1,0],[-1,0],[0,1],[0,-1]]){const px=f.x0+x+dx,py=f.y0+y+dy;if(px>=0&&py>=0&&px<w&&py<h){const i=(py*w+px)*4;im.data[i]=im.data[i+1]=im.data[i+2]=im.data[i+3]=255;}}
  }
  mc.putImageData(im,0,0);return mask;
 });
 const panels=masks.map(m=>maskToLayer(full,m)).filter(Boolean);
 // 그림자까지 지워야 옮긴 자리에 자국이 남지 않는다.
 const wide=masks.map(m=>{const c=createCanvas(w,h),x=c.getContext('2d');const r=Math.max(5,Math.round(Math.max(w,h)*.012));for(let a=0;a<16;a++)x.drawImage(m,Math.cos(a*Math.PI/8)*r,Math.sin(a*Math.PI/8)*r+r*.4);x.drawImage(m,0,0);return c;});
 const background=await repairBackground(full,wide);
 return {...result,background,objects:[...panels,...result.objects]};
}
