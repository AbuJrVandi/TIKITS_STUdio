import express from 'express';
import multer from 'multer';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { mkdir, readFile, rename, rm, copyFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import sharp from 'sharp';
import { z } from 'zod';
import { config } from './config.js';
import { renderSchema, type Ticket, type Artwork } from '../../shared/model.js';
import { detectPlacement } from './services/placement.js';
import { markDuplicates } from './services/extract.js';
interface Job { id:string; owner:string; dir:string; filename:string; bytes:number; state:'extracting'|'ready'|'rendering'|'complete'|'error'; progress:number; message:string; pages:number; tickets:Ticket[]; artwork?:Artwork; updated:number; outputReady:boolean; batchPdfReady:boolean; worker?:Worker }
export const jobs=new Map<string,Job>();
let active=0;
const uploadDir=path.join(config.data,'uploads');
await mkdir(uploadDir,{recursive:true,mode:0o700});
const upload=multer({dest:uploadDir,limits:{fileSize:config.upload,files:1,fields:0}});
const reference=path.resolve('assets/invasion.jpeg');
const referenceHash=createHash('sha256').update(await readFile(reference)).digest('hex');
const publicJob=(j:Job)=>({id:j.id,filename:j.filename,bytes:j.bytes,state:j.state,progress:j.progress,message:j.message,pages:j.pages,artwork:j.artwork,outputReady:j.outputReady,batchPdfReady:j.batchPdfReady,tickets:j.tickets.map(({payload: _payload,qrFile: _qrFile,...t})=>t)});
function processJob(job:Job,data:Record<string,unknown>,onDone:(result:{tickets:Ticket[];pages:number}|undefined)=>void) {
  if(active>=2) throw new Error('Processing capacity is busy. Try again shortly.');
  active++;job.progress=0;job.updated=Date.now();
  const worker=new Worker(new URL(import.meta.url.endsWith('.ts')?'./worker-bootstrap.mjs':'./worker.js',import.meta.url),{workerData:{...data,dir:job.dir},resourceLimits:{maxOldGenerationSizeMb:512}});
  job.worker=worker;
  let settled=false;
  const finish=(error?:string)=>{
    if(settled)return;settled=true;clearTimeout(timeout);active--;job.worker=undefined;job.updated=Date.now();
    if(error){job.state='error';job.message=error;job.outputReady=false;}
    void worker.terminate();
  };
  const timeout=setTimeout(()=>finish('Processing timed out. Use a smaller PDF or increase the configured time limit.'),config.timeout);
  worker.on('message',(m)=>{
    if(settled)return;
    if(m.type==='progress'){job.progress=m.value;job.message=m.message;job.updated=Date.now();}
    if(m.type==='error')finish(m.message);
    if(m.type==='done'){onDone(m.result);finish();}
  });
  worker.on('error',()=>finish('Processing failed safely. Check the document and try again.'));
  worker.on('exit',()=>{if(!settled)finish('Processing was interrupted. Please try again.');});
}
export const app=express();
app.disable('x-powered-by');
if(config.onRender)app.set('trust proxy',1);
const allowedHosts=new Set(['localhost','127.0.0.1','[',...(config.publicOrigin?[new URL(config.publicOrigin).hostname]:[])]);
const allowedOrigins=new Set(['http://localhost:5173','http://127.0.0.1:5173',`http://localhost:${config.port}`,`http://127.0.0.1:${config.port}`,...(config.publicOrigin?[config.publicOrigin]:[])]);
app.use(helmet({contentSecurityPolicy:{directives:{defaultSrc:["'self'"],scriptSrc:["'self'"],styleSrc:["'self'","'unsafe-inline'"],imgSrc:["'self'","blob:","data:"],frameSrc:["'self'","blob:"],objectSrc:["'none'"],upgradeInsecureRequests:null}},crossOriginEmbedderPolicy:false}));
app.use('/api',(req,res,next)=>{
  res.setHeader('Cache-Control','no-store');
  const host=(req.headers.host||'').split(':')[0];
  if(!allowedHosts.has(host.toLowerCase())) return res.status(403).json({error:'This host is not configured for the studio.'});
  const origin=req.headers.origin;
  if(req.headers['sec-fetch-site']==='cross-site' || (origin && !allowedOrigins.has(origin))) return res.status(403).json({error:'Cross-origin access is blocked.'});
  const cookie=req.headers.cookie?.match(/(?:^|;\s*)tikits_session=([a-f0-9]{64})(?:;|$)/)?.[1];
  res.locals.owner=cookie||randomBytes(32).toString('hex');
  if(!cookie)res.cookie('tikits_session',res.locals.owner,{httpOnly:true,secure:config.onRender,sameSite:'strict',path:'/',maxAge:config.ttl});
  next();
});
app.use('/api',rateLimit({windowMs:60_000,limit:240,standardHeaders:'draft-8',legacyHeaders:false,message:{error:'Too many requests. Please wait a minute.'}}));
app.use(express.json({limit:'32kb'}));
app.get('/api/health',(_req,res)=>res.json({ok:true,maxUploadMB:config.upload/1024/1024}));
app.post('/api/jobs',(req,res,next)=>{if(active>=2 || jobs.size>=12)return res.status(429).json({error:'Studio capacity reached. Remove an older job or wait for processing.'});next();},upload.single('file'),async(req,res,next)=>{
  const file=req.file;
  if(!file)return res.status(400).json({error:'Choose a PDF to upload.'});
  try{
    const data=await readFile(file.path);
    if(data.subarray(0,5).toString()!=='%PDF-')throw new Error('Choose a valid PDF file.');
    const id=randomUUID(),dir=path.join(config.data,id);await mkdir(dir,{mode:0o700});
    await rename(file.path,path.join(dir,'source.pdf'));
    const job:Job={id,dir,owner:res.locals.owner,filename:path.basename(file.originalname),bytes:file.size,state:'extracting',progress:0,message:'Reading source PDF',pages:0,tickets:[],updated:Date.now(),outputReady:false,batchPdfReady:false};jobs.set(id,job);
    processJob(job,{kind:'extract',file:path.join(dir,'source.pdf')},result=>{job.tickets=result!.tickets;job.pages=result!.pages;job.state='ready';job.progress=1;job.message='Extraction complete. Review tickets before printing.';});
    res.status(202).json(publicJob(job));
  }catch(error){await rm(file.path,{force:true});next(error);}
});
app.use('/api/jobs/:id',(req,res,next)=>{
  const job=jobs.get(String(req.params.id));
  if(!job||job.owner!==res.locals.owner)return res.status(404).json({error:'Job not found or expired. Upload the source again.'});
  job.updated=Date.now();res.locals.job=job;next();
});
app.get('/api/jobs/:id',(_req,res)=>res.json(publicJob(res.locals.job)));
app.delete('/api/jobs/:id',async(_req,res)=>{const j:Job=res.locals.job;await j.worker?.terminate();jobs.delete(j.id);await rm(j.dir,{recursive:true,force:true});res.sendStatus(204);});
const idle:express.RequestHandler=(_req,res,next)=>{const j:Job=res.locals.job;if(j.worker)return res.status(409).json({error:'Wait for the current operation to finish.'});next();};
app.post('/api/jobs/:id/artwork',idle,upload.single('file'),async(req,res,next)=>{
  try{
    const j:Job=res.locals.job,source=req.file?.path||reference;
    const meta=await sharp(source,{limitInputPixels:config.pixels}).metadata();
    if(!['png','jpeg'].includes(meta.format||'')||!meta.width||!meta.height||meta.pages&&meta.pages>1)throw new Error('Artwork must be a single PNG or JPEG image.');
    if(meta.orientation && meta.orientation!==1)throw new Error('Rotate and save the image without EXIF orientation before uploading.');
    await sharp(source,{limitInputPixels:config.pixels}).stats();
    const bytes=await readFile(source);
    const artwork:Artwork={width:meta.width,height:meta.height,bytes:bytes.length,name:req.file?.originalname||'THE INVASION · supplied artwork',reference:createHash('sha256').update(bytes).digest('hex')===referenceHash};
    if(!artwork.reference)Object.assign(artwork,await detectPlacement(source,artwork.width,artwork.height));
    await copyFile(source,path.join(j.dir,'artwork'));j.artwork=artwork;j.outputReady=false;j.batchPdfReady=false;
    res.json(publicJob(j));
  }catch(error){next(error);}finally{if(req.file)await rm(req.file.path,{force:true});}
});
app.delete('/api/jobs/:id/artwork',idle,async(_req,res)=>{const j:Job=res.locals.job;j.artwork=undefined;j.outputReady=false;j.batchPdfReady=false;await rm(path.join(j.dir,'artwork'),{force:true});res.json(publicJob(j));});
app.get('/api/jobs/:id/artwork',(_req,res)=>{const j:Job=res.locals.job;if(!j.artwork)return res.sendStatus(404);res.type(j.artwork.name.toLowerCase().endsWith('.png')?'png':'jpeg').sendFile(path.join(j.dir,'artwork'),{dotfiles:'allow'});});
app.get('/api/jobs/:id/source',(_req,res)=>res.type('pdf').sendFile(path.join(res.locals.job.dir,'source.pdf'),{dotfiles:'allow'}));
app.get('/api/jobs/:id/qr/:ticket', (req,res)=>{const j:Job=res.locals.job,t=j.tickets.find(t=>t.id===req.params.ticket);if(!t?.qrFile)return res.sendStatus(404);res.type('png').sendFile(path.join(j.dir,t.qrFile),{dotfiles:'allow'});});
app.patch('/api/jobs/:id/tickets/:ticket',idle,async(req,res,next)=>{
  try{
    const value=z.object({salesCode:z.string().regex(/^\d{4}$/),number:z.string().trim().min(1).max(200),batch:z.string().trim().min(1).max(200),evidenceReviewed:z.literal(true)}).parse(req.body);
    const j:Job=res.locals.job,t=j.tickets.find(t=>t.id===req.params.ticket);if(!t)return res.sendStatus(404);
    // Only explicit source-backed transcription edits; QR credentials cannot be edited.
    t.salesCode=value.salesCode;t.number=value.number;t.batch=value.batch;
    t.issues=t.issues.filter(issue=>!/Sales code|Ticket number|Batch reference/.test(issue));markDuplicates(j.tickets);j.outputReady=false;j.batchPdfReady=false;
    res.json(publicJob(j));
  }catch(error){next(error);}
});
app.post('/api/jobs/:id/render',idle,async(req,res,next)=>{
  try{
    const j:Job=res.locals.job;if(!j.artwork)throw new Error('Upload ticket artwork first.');
    if(active>=2)return res.status(429).json({error:'Another job is processing. Try again shortly.'});
    const input=z.object({options:renderSchema,demo:z.boolean(),index:z.number().int().min(0).default(0),sheet:z.boolean().default(false),fullBatch:z.boolean().default(false)}).parse(req.body);
    if((!input.demo||input.fullBatch)&&j.tickets.some(t=>t.issues.length||t.duplicate||!t.qrFile||!t.payload||!/^\d{4}$/.test(t.salesCode||'')))throw new Error('Resolve every ticket code and QR review before creating the complete PDF.');
    const tickets=input.demo?(input.fullBatch?j.tickets:j.tickets.slice(input.index,input.index+(input.sheet?input.options.perPage:1))):j.tickets;
    if(!tickets.length)throw new Error('No tickets selected.');
    j.state='rendering';j.outputReady=false;j.batchPdfReady=false;
    processJob(j,{kind:'render',tickets,artwork:j.artwork,options:input.options,output:path.join(j.dir,input.demo?'proof.pdf':'output.pdf'),demo:input.demo,watermark:input.demo&&!input.fullBatch},()=>{j.state='complete';j.progress=1;j.outputReady=!input.demo;j.batchPdfReady=input.demo&&input.fullBatch;j.message=input.demo?(input.fullBatch?'Complete PDF ready. All placed QR codes were verified for every ticket.':'Demonstration proof verified.'):'Production PDF ready. All placed QR codes verified for every ticket.';});
    res.status(202).json(publicJob(j));
  }catch(error){next(error);}
});
app.get('/api/jobs/:id/proof',(_req,res)=>res.type('pdf').sendFile(path.join(res.locals.job.dir,'proof.pdf'),{dotfiles:'allow'}));
app.get('/api/jobs/:id/output-preview',(_req,res)=>{const j:Job=res.locals.job;if(!j.outputReady)return res.status(409).json({error:'Generate and verify the production PDF first.'});res.type('pdf').sendFile(path.join(j.dir,'output.pdf'),{dotfiles:'allow'});});
app.get('/api/jobs/:id/batch-download',(_req,res)=>{const j:Job=res.locals.job;if(!j.batchPdfReady)return res.status(409).json({error:'Create and verify the complete ticket PDF first.'});res.download(path.join(j.dir,'proof.pdf'),'tikits-complete-ticket-review.pdf',{dotfiles:'allow'});});
app.get('/api/jobs/:id/download',(_req,res)=>{const j:Job=res.locals.job;if(!j.outputReady)return res.status(409).json({error:'Generate and verify the production PDF first.'});res.download(path.join(j.dir,'output.pdf'),'tikits-print.pdf',{dotfiles:'allow'});});
app.get('/api/jobs/:id/manifest',(_req,res)=>{const j:Job=res.locals.job;res.setHeader('Content-Disposition','attachment; filename="tikits-batch-manifest.json"');res.json(j.tickets.map(t=>({ticketNumber:t.number,salesCode:t.salesCode,batchId:t.batch,sourcePage:t.page})));});
app.use(express.static(path.resolve('dist/client')));
app.get('/{*path}',(_req,res)=>res.sendFile(path.resolve('dist/client/index.html')));
app.use(((error:unknown,_req:express.Request,res:express.Response,_next:express.NextFunction)=>{
  if(error instanceof multer.MulterError)return res.status(400).json({error:error.code==='LIMIT_FILE_SIZE'?`File exceeds the ${config.upload/1024/1024} MB limit.`:'Upload one supported file at a time.'});
  if(error instanceof z.ZodError)return res.status(400).json({error:'Invalid settings. Check placement, required fields and four-digit codes.'});
  const message=error instanceof Error?error.message:'';
  const safe=/^(Choose|Artwork|Rotate|Upload|No tickets|Processing capacity)/.test(message);
  res.status(400).json({error:safe?message:'The operation could not be completed. Check your file and settings, then retry.'});
}) as express.ErrorRequestHandler);
export async function cleanup() {
  for(const [id,j] of jobs)if(!j.worker&&Date.now()-j.updated>config.ttl){jobs.delete(id);await rm(j.dir,{recursive:true,force:true});}
  for(const entry of await readdir(config.data,{withFileTypes:true})) {
    if(jobs.has(entry.name))continue;
    const target=path.join(config.data,entry.name);
    if(entry.name==='uploads'){for(const name of await readdir(target)){const file=path.join(target,name);if(Date.now()-(await stat(file)).mtimeMs>config.ttl)await rm(file,{force:true});}}
    else if(/^[a-f0-9-]{36}$/.test(entry.name)&&Date.now()-(await stat(target)).mtimeMs>config.ttl)await rm(target,{recursive:true,force:true});
  }
}
