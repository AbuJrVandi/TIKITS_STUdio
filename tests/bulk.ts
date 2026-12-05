import { mkdir,rm,writeFile } from 'node:fs/promises';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import sharp from 'sharp';
import { makeSource } from './fixtures.js';
import { extract } from '../server/src/services/extract.js';
import { renderPdf } from '../server/src/services/render.js';
import { defaultPlacement,type RenderOptions } from '../shared/model.js';
const dir=path.resolve('tests/private/bulk');await mkdir(dir,{recursive:true});
const started=performance.now();let peak=0;
const watch=setInterval(()=>{peak=Math.max(peak,process.memoryUsage().rss);},500);
try{
  await makeSource(path.join(dir,'source.pdf'),1000);
  const {tickets,pages}=await extract(path.join(dir,'source.pdf'),dir,(n)=>{if(n===1)console.log('Extracted all source pages.');});
  if(tickets.length!==1000||tickets.some(t=>t.issues.length||t.duplicate))throw new Error('Bulk extraction failed.');
  await sharp({create:{width:1079,height:378,channels:3,background:'#efefef'}}).png().toFile(path.join(dir,'artwork'));
  const options:RenderOptions={placement:defaultPlacement,perPage:3,cropMarks:false,review:{event:'Synthetic event',date:'2 Dec 2026 · 21:55 GMT',category:'General',price:'SLE 10.00',venue:'Test venue',reviewed:true,discrepancy:false}};
  for(const perPage of [3,2] as const)await renderPdf(dir,tickets,{width:1079,height:378,name:'Synthetic',bytes:0,reference:false},{...options,perPage},path.join(dir,`output-${perPage}.pdf`),false,(n,message)=>{if(n===1)console.log(message);});
  const report={tickets:tickets.length,sourcePages:pages,outputPages:[334,500],qrDecodes:4000,seconds:Math.round((performance.now()-started)/1000),peakRssMB:Math.round(peak/1024/1024)};
  await writeFile('tests/private/bulk-report.json',JSON.stringify(report,null,2));console.log(report);
}finally{clearInterval(watch);await rm(dir,{recursive:true,force:true});}
