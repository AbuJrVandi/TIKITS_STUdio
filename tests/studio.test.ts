import { beforeAll,afterAll,describe,it,expect } from 'vitest';
import { mkdtemp,rm,copyFile,writeFile,readFile,mkdir } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import sharp from 'sharp';
import { extract,salesCodeFor } from '../server/src/services/extract';
import { renderPdf,validatePlacement } from '../server/src/services/render';
import { openPdf } from '../server/src/services/pdf';
import { defaultPlacement,pageCount,productionIssues,sheetGeometry,renderSchema,type Artwork,type Ticket,type RenderOptions } from '../shared/model';
import { makeSource,syntheticCode,syntheticPayload } from './fixtures';
let dir:string,tickets:Ticket[];
const art:Artwork={width:1079,height:378,bytes:0,name:'Synthetic.png',reference:false};
const options:RenderOptions={placement:defaultPlacement,perPage:3,cropMarks:true,review:{event:'Synthetic event',date:'2 Dec 2026 · 21:55 GMT',price:'SLE 10.00',category:'General',venue:'Test venue',reviewed:true,discrepancy:false}};
beforeAll(async()=>{
  dir=await mkdtemp(path.join(os.tmpdir(),'tikits-test-'));await makeSource(path.join(dir,'source.pdf'));
  await sharp({create:{width:1079,height:378,channels:3,background:'#ededed'}}).png().toFile(path.join(dir,'artwork'));
  tickets=(await extract(path.join(dir,'source.pdf'),dir,()=>{})).tickets;
},120_000);
afterAll(async()=>{await rm(dir,{recursive:true,force:true});});
describe('ticket extraction and identity',()=>{
  it('finds all 10 actual tickets including the single-ticket final page',()=>{expect(tickets).toHaveLength(10);expect(tickets.at(-1)?.page).toBe(4);expect(tickets.at(-1)?.position).toBe(1);});
  it('associates each QR with its labelled sales code and preserves leading zeros',()=>{tickets.forEach((t,i)=>{expect(t.issues).toEqual([]);expect(t.payload).toBe(syntheticPayload(i));expect(t.salesCode).toBe(syntheticCode(i));expect(t.number).toBe(`SYN-${String(i+1).padStart(5,'0')}`);expect(t.batch).toBe('synthetic-batch');expect(t.event).toBe('Synthetic event');});});
  it('rejects arbitrary four-digit text without a sales code anchor',()=>expect(salesCodeFor([{text:'2026',x:10,y:10,width:25,height:10}])).toBeUndefined());
  it('flags unreadable QR without silently skipping the ticket',async()=>{await makeSource(path.join(dir,'bad.pdf'),2,{badQr:true});const result=await extract(path.join(dir,'bad.pdf'),dir,()=>{});expect(result.tickets).toHaveLength(2);expect(result.tickets[0].issues.join()).toContain('QR');expect(result.tickets[1].issues).toEqual([]);});
  it('flags missing sales codes rather than using a date or price',async()=>{await makeSource(path.join(dir,'missing.pdf'),1,{missingCode:true});const result=await extract(path.join(dir,'missing.pdf'),dir,()=>{});expect(result.tickets[0].salesCode).toBeUndefined();expect(result.tickets[0].issues.join()).toContain('Sales code');});
  it('flags every occurrence of duplicate QR identities',async()=>{await makeSource(path.join(dir,'duplicate.pdf'),2,{duplicate:true});const result=await extract(path.join(dir,'duplicate.pdf'),dir,()=>{});expect(result.tickets.every(t=>t.duplicate)).toBe(true);});
  it('rejects malformed PDF signatures',async()=>{await writeFile(path.join(dir,'fake.pdf'),'<script>bad</script>');await expect(openPdf(path.join(dir,'fake.pdf'))).rejects.toThrow('valid PDF');});
});
describe('print engine',()=>{
  it.each([2,3] as const)('renders and independently validates both QR codes for every ticket, %i per page',async perPage=>{
    const file=path.join(dir,`output-${perPage}.pdf`);await renderPdf(dir,tickets,art,{...options,perPage},file,false,()=>{});
    const pdf=await openPdf(file);expect(pdf.numPages).toBe(Math.ceil(10/perPage));const codes:string[]=[];
    for(let p=1;p<=pdf.numPages;p++){const page=await pdf.getPage(p),text=await page.getTextContent();codes.push(...text.items.flatMap(i=>'str'in i&&/^\d{4}$/.test(i.str)?[i.str]:[]));}
    expect(codes).toEqual(tickets.flatMap(t=>[t.salesCode!,t.salesCode!]));await pdf.loadingTask.destroy();
  },120_000);
  it('preserves artwork proportions and leaves cutting space',()=>{for(const n of [2,3] as const){const g=sheetGeometry(1079/378,n);expect(g.ticketWidth/g.ticketHeight).toBeCloseTo(1079/378);expect(g.gap).toBeGreaterThan(14);}});
  it.each([[10,3,4],[100,3,34],[1000,3,334],[1000,2,500]] as const)('calculates %i tickets at %i per page', (count,n,expected)=>expect(pageCount(count,n)).toBe(expected));
  it('blocks overlap, distorted QR and unsafe physical sizes',()=>{const p=structuredClone(defaultPlacement);p.leftQr.w=.01;expect(()=>validatePlacement(art,{...options,placement:p},tickets)).toThrow();expect(renderSchema.safeParse({...options,placement:{...p,leftQr:{x:1,y:1,w:.2,h:.2}}}).success).toBe(false);});
  it('blocks confirmed mismatches and unresolved tickets',()=>{expect(productionIssues(tickets,art,options.review)).toEqual([]);expect(productionIssues(tickets,art,{...options.review,event:'Different event'}).join()).toContain('does not match');expect(productionIssues(tickets,{...art,reference:true},options.review).join()).toContain('conflicting dates');expect(productionIssues(tickets,art,{...options.review,reviewed:false}).length).toBeGreaterThan(0);});
  it('compares equivalent date spellings without treating event time as a mismatch',()=>expect(productionIssues(tickets,art,{...options.review,date:'2nd December, 2026'})).toEqual([]));
});
const reference=process.env.TIKITS_REFERENCE_PDF;
it.skipIf(!reference)('validates the private 10-ticket reference without logging credentials',async()=>{
  const privateDir=path.resolve('tests/private');await mkdir(privateDir,{recursive:true});
  const result=await extract(reference!,privateDir,()=>{});expect(result.pages).toBe(4);expect(result.tickets).toHaveLength(10);
  const summary={clean:result.tickets.filter(t=>!t.issues.length&&!t.duplicate).length,qr:result.tickets.filter(t=>Boolean(t.payload)).length,codes:result.tickets.filter(t=>Boolean(t.salesCode)).length,leadingZero:result.tickets.some(t=>t.salesCode==='0156'),duplicates:result.tickets.filter(t=>t.duplicate).length,issues:result.tickets.flatMap(t=>t.issues),failedPositions:result.tickets.filter(t=>t.issues.length).map(t=>`${t.page}:${t.position}`)};
  expect(summary).toEqual({clean:10,qr:10,codes:10,leadingZero:true,duplicates:0,issues:[],failedPositions:[]});
  await copyFile('assets/invasion.jpeg',path.join(privateDir,'artwork'));
  expect(productionIssues(result.tickets,{...art,reference:true},{...options.review,event:'THE INVASION'}).length).toBeGreaterThan(0);
  await renderPdf(privateDir,result.tickets,{...art,reference:true},options,path.join(privateDir,'reference-demonstration.pdf'),true,()=>{});
  const output=await readFile(path.join(privateDir,'reference-demonstration.pdf'));expect(output.subarray(0,5).toString()).toBe('%PDF-');
},180_000);
