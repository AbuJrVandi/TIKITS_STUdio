import { useRef } from 'react';
import type { Placement, ElementKey, PublicTicket } from '../../../shared/model';
const names:Record<ElementKey,string>={leftQr:'Left QR',rightQr:'Right QR',leftCode:'Left sales code',rightCode:'Right sales code'};
export function Editor({src,width,height,placement,setPlacement,ticket,qr,locked,zoom,selected,setSelected}:{src:string;width:number;height:number;placement:Placement;setPlacement:(p:Placement)=>void;ticket?:PublicTicket;qr?:string;locked:boolean;zoom:number;selected:ElementKey;setSelected:(key:ElementKey)=>void}){
  const ref=useRef<HTMLDivElement>(null);
  const drag=useRef<{key:ElementKey;x:number;y:number;start:Placement;resize:boolean}|null>(null);
  return <div className="editor-scroll"><div ref={ref} className="ticket-art" style={{width:`${zoom}%`,aspectRatio:`${width}/${height}`}}>
    <img className="artwork" src={src} alt="Original ticket artwork" draggable={false}/>
    {(Object.keys(names) as ElementKey[]).filter(key=>!placement.singleQr||!key.startsWith('right')).map(key=>{const b=placement[key],isQr=key.endsWith('Qr');return <div key={key} role="button" tabIndex={locked?-1:0} aria-label={`${names[key]} placement`} aria-pressed={selected===key} className={`overlay ${isQr?'qr':'code'} ${!locked?'editable':''} ${!locked&&selected===key?'selected':''}`} style={{left:`${b.x*100}%`,top:`${b.y*100}%`,width:`${b.w*100}%`,height:`${b.h*100}%`}}
      onPointerDown={e=>{if(locked)return;e.preventDefault();setSelected(key);e.currentTarget.setPointerCapture(e.pointerId);drag.current={key,x:e.clientX,y:e.clientY,start:structuredClone(placement),resize:(e.target as HTMLElement).dataset.resize==='true'};}}
      onPointerMove={e=>{const d=drag.current,r=ref.current?.getBoundingClientRect();if(!d||d.key!==key||!r)return;const original=d.start[key],dx=(e.clientX-d.x)/r.width,dy=(e.clientY-d.y)/r.height;let next={...original};if(d.resize){const w=Math.min(1-original.x,(1-original.y)*height/width,Math.max(.03,original.w+dx));next={...next,w,h:w*width/height};}else{next.x=Math.max(0,Math.min(1-next.w,original.x+dx));next.y=Math.max(0,Math.min(1-next.h,original.y+dy));}setPlacement({...d.start,[key]:next});}}
      onPointerUp={()=>{drag.current=null;}} onPointerCancel={()=>{drag.current=null;}}
      onKeyDown={e=>{if(locked)return;const delta=e.shiftKey?.01:.001;const b=placement[key];if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();setSelected(key);setPlacement({...placement,[key]:{...b,x:Math.max(0,Math.min(1-b.w,b.x+(e.key==='ArrowRight'?delta:e.key==='ArrowLeft'?-delta:0))),y:Math.max(0,Math.min(1-b.h,b.y+(e.key==='ArrowDown'?delta:e.key==='ArrowUp'?-delta:0)))}});}}}>
      {isQr?(qr?<img src={qr} alt={`${names[key]} for selected ticket`} draggable={false}/>:!locked?<span>{names[key]}</span>:null):<svg viewBox={`0 0 ${b.w*width} ${b.h*height}`} aria-label={ticket?.salesCode||'Sales code not loaded'}><text x="50%" y="50%" dominantBaseline="central" textAnchor="middle" fontFamily="Inter" fontWeight="700" fontSize={placement.fontSize} fill="#303030">{ticket?.salesCode||''}</text></svg>}
      {!locked&&isQr&&selected===key&&<span data-resize="true" className="resize"/>}
    </div>;})}
  </div></div>;
}
