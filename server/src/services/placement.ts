import sharp from 'sharp';
import { placementSchema, defaultPlacement, maxSalesCodeFontSize, type Placement, type Box } from '../../../shared/model.js';

/** Find enclosed, light, near-square placeholders; never infer a QR from text. */
export async function detectPlacement(file:string,width:number,height:number):Promise<{placement?:Placement;placementMessage:string}> {
  const {data,info}=await sharp(file).resize({width:900,height:900,fit:'inside',withoutEnlargement:true}).flatten({background:'#fff'}).greyscale().raw().toBuffer({resolveWithObject:true});
  const w=info.width,h=info.height,visited=new Uint8Array(w*h),queue=new Int32Array(w*h),candidates:Box[]=[];
  for(let start=0;start<data.length;start++){
    if(visited[start]||data[start]<185)continue;
    let head=0,tail=1,minX=w,minY=h,maxX=0,maxY=0;queue[0]=start;visited[start]=1;
    while(head<tail){const i=queue[head++],x=i%w,y=Math.floor(i/w);minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);
      for(const n of [x>0?i-1:-1,x<w-1?i+1:-1,y>0?i-w:-1,y<h-1?i+w:-1])if(n>=0&&!visited[n]&&data[n]>=185){visited[n]=1;queue[tail++]=n;}
    }
    const bw=maxX-minX+1,bh=maxY-minY+1;
    if(minX===0||minY===0||maxX===w-1||maxY===h-1||bw<w*.055||bw>w*.32||bw/bh<.85||bw/bh>1.15||tail/(bw*bh)<.9)continue;
    const side=Math.min(bw,bh)*.94;
    candidates.push({x:(minX+(bw-side)/2)/w,y:(minY+(bh-side)/2)/h,w:side/w,h:side/h});
  }
  candidates.sort((a,b)=>b.w-a.w);
  const boxes=candidates.filter(b=>b.w>=((candidates[0]?.w)||1)*.65).sort((a,b)=>a.x-b.x);
  if(!boxes.length||boxes.length>2)return {placementMessage:'Could not confidently identify QR placeholders. Unlock placement and position the QR and sales code manually.'};
  const codes:Box[]=[];
  for(const box of boxes){
    const ch=Math.max(18/height,box.h*.24),cw=box.w;
    let found:Box|undefined;
    // Search beneath each frame for a light, empty band, skipping printed captions.
    for(let y=box.y+box.h+.012;y<Math.min(.98-ch,box.y+box.h*2);y+=.006){
      let dark=0,total=0;
      for(let yy=Math.floor(y*h);yy<Math.ceil((y+ch)*h);yy++)for(let xx=Math.floor(box.x*w);xx<Math.ceil((box.x+cw)*w);xx++){total++;if(data[yy*w+xx]<160)dark++;}
      if(total&&dark/total<.002){found={x:box.x,y,w:cw,h:ch};break;}
    }
    if(!found)return {placementMessage:'QR frames found, but no clear space for the sales code. Unlock placement to position the codes manually.'};
    codes.push(found);
  }
  const placement:Placement={...structuredClone(defaultPlacement),singleQr:boxes.length===1,leftQr:boxes[0],leftCode:codes[0],rightQr:boxes[1]||boxes[0],rightCode:codes[1]||codes[0]};
  // Enforce square geometry in original artwork pixels despite analysis rounding.
  for(const key of ['leftQr','rightQr'] as const)placement[key].h=placement[key].w*width/height;
  const maxSize=maxSalesCodeFontSize(placement,width,height);
  if(maxSize<12||!placementSchema.safeParse(placement).success)return {placementMessage:'Detected areas are too small or close to the edge. Unlock placement and adjust them manually.'};
  placement.fontSize=Math.min(30,maxSize);
  return {placement,placementMessage:`Detected ${boxes.length} QR placeholder${boxes.length===1?'':'s'}. Sales codes placed in clear space below. Check the preview and adjust if needed.`};
}
