import { useId, useState } from 'react';
import { UploadCloud } from 'lucide-react';
export function Upload({accept,title,hint,onFile,disabled=false}:{accept:string;title:string;hint:string;onFile:(file:File)=>void;disabled?:boolean}){
  const id=useId(),[drag,setDrag]=useState(false);
  return <label htmlFor={id} className={`upload ${drag?'drag':''} ${disabled?'disabled':''}`} onDragOver={e=>{e.preventDefault();setDrag(true);}} onDragLeave={()=>setDrag(false)} onDrop={e=>{e.preventDefault();setDrag(false);if(!disabled&&e.dataTransfer.files[0])onFile(e.dataTransfer.files[0]);}}>
    <UploadCloud size={22}/><strong>{title}</strong><span>{hint}</span><input id={id} aria-label={title} type="file" accept={accept} disabled={disabled} onChange={e=>{if(e.target.files?.[0])onFile(e.target.files[0]);e.target.value='';}}/>
  </label>;
}
