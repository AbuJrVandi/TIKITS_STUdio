import { parentPort, workerData } from 'node:worker_threads';
import { extract } from './services/extract.js';
import { renderPdf } from './services/render.js';
const progress=(value:number,message:string)=>parentPort!.postMessage({type:'progress',value,message});
try {
  if(workerData.kind==='extract') parentPort!.postMessage({type:'done',result:await extract(workerData.file,workerData.dir,progress)});
  else { await renderPdf(workerData.dir,workerData.tickets,workerData.artwork,workerData.options,workerData.output,workerData.demo,progress,workerData.watermark); parentPort!.postMessage({type:'done'}); }
} catch(error) { parentPort!.postMessage({type:'error',message:error instanceof Error?error.message:'Processing failed.'}); }
