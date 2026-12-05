import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import type { Ticket } from '../../../shared/model.js';
import { config } from '../config.js';
import { openPdf, rasterize } from './pdf.js';
import { recoverQr,verifyQrCrop } from './qr.js';
export interface TextRun { text: string; x: number; y: number; width: number; height: number }
export function salesCodeFor(runs: TextRun[]) {
  const labels = runs.filter(r => /SALES\s*CODE/i.test(r.text));
  if (labels.length !== 1) return undefined;
  const label = labels[0];
  const candidates = runs.filter(r => /^\d{4}$/.test(r.text.replace(/\s/g,'')) && Math.abs((r.x+r.width/2)-(label.x+label.width/2)) < Math.max(label.width/2,25) && label.y-r.y > 0 && label.y-r.y < 32);
  return candidates.length === 1 ? candidates[0].text.replace(/\s/g,'') : undefined;
}
function fieldBelow(runs: TextRun[], label: RegExp) {
  const labels = runs.filter(r => label.test(r.text));
  if (labels.length !== 1) return '';
  const anchor = labels[0];
  return runs.filter(r => r.y > anchor.y+2 && r.y < anchor.y+22 && Math.abs(r.x-anchor.x)<8).sort((a,b)=>a.y-b.y)[0]?.text || '';
}
export function markDuplicates(tickets: Ticket[]) {
  const payloads = new Map<string,Ticket[]>(), numbers = new Map<string,Ticket[]>();
  for (const t of tickets) {
    t.duplicate = false;
    for (const [map,key] of [[payloads,t.payload],[numbers,t.number]] as const) if (key) map.set(key,[...(map.get(key)||[]),t]);
  }
  for (const map of [payloads,numbers]) for (const group of map.values()) if (group.length>1) group.forEach(t => {t.duplicate=true;});
}
export async function extract(file: string, dir: string, progress: (value: number, message: string)=>void) {
  const doc = await openPdf(file), tickets: Ticket[] = [];
  try {
    for (let n=1;n<=doc.numPages;n++) {
      const page = await doc.getPage(n), viewport = page.getViewport({scale:1});
      const content = await page.getTextContent();
      const runs: TextRun[] = content.items.flatMap(item => {
        if (!('str' in item) || !item.str.trim()) return [];
        const [x,y] = viewport.convertToViewportPoint(item.transform[4],item.transform[5]);
        return [{text:item.str.trim(),x,y,width:item.width,height:item.height}];
      });
      const headers = runs.filter(r => /^TIKITS$/i.test(r.text.replace(/\s/g,''))).sort((a,b)=>a.y-b.y);
      const ticketLabels = runs.filter(r=>/^TICKET NUMBER$/i.test(r.text));
      // Unknown layouts are represented explicitly, never silently skipped.
      if (!headers.length || headers.length !== ticketLabels.length) {
        tickets.push({ id:randomUUID(),number:'',batch:'',event:'',date:'',category:'',price:'',venue:'',page:n,position:1,issues:['Unrecognised ticket boundaries on this page. Supply a text-based original TIKITS physical-ticket PDF.'] });
        page.cleanup(); continue;
      }
      const canvas = await rasterize(page,5), pagePng=canvas.toBuffer('image/png');
      for (let i=0;i<headers.length;i++) {
        if (tickets.length>=config.tickets) throw new Error(`Source exceeds the ${config.tickets}-ticket limit.`);
        const top = Math.max(0,headers[i].y-20), bottom = i+1<headers.length ? headers[i+1].y-20 : viewport.height;
        const local = runs.filter(r=>r.y>=top && r.y<bottom);
        const number = fieldBelow(local,/^TICKET NUMBER$/i);
        const salesCode = salesCodeFor(local);
        const batch = local.find(r=>/^Batch\s+/i.test(r.text))?.text.replace(/^Batch\s+/i,'') || '';
        const dateLabel = local.find(r=>/^DATE AND TIME$/i.test(r.text));
        const titleLines = local.filter(r=>r.x < viewport.width*.5 && r.y>headers[i].y+24 && r.y<(dateLabel?.y||top)).sort((a,b)=>a.y-b.y);
        const ticket: Ticket = { id:randomUUID(),number,salesCode,batch,event:titleLines[0]?.text||'',category:titleLines[1]?.text||'',date:fieldBelow(local,/^DATE AND TIME$/i),price:fieldBelow(local,/^PRICE$/i),venue:fieldBelow(local,/^VENUE$/i),page:n,position:i+1,issues:[] };
        if (!number) ticket.issues.push('Ticket number could not be identified.');
        if (!batch) ticket.issues.push('Batch reference could not be identified.');
        if (!salesCode) ticket.issues.push('Sales code could not be confidently associated.');
        try {
          const scanLabels=local.filter(r=>/^SCAN AT EVENT ENTRY$/i.test(r.text));
          if(scanLabels.length!==1) throw new Error('QR anchor label is missing or ambiguous.');
          const scan=scanLabels[0],leftPt=scan.x-15;
          if(leftPt<0||leftPt+120>viewport.width)throw new Error('QR scan label is outside the page bounds.');
          let recovered:Awaited<ReturnType<typeof recoverQr>>|undefined;
          for(const offset of [90,110,130,150,170,190,210]){
            const topPt=scan.y-offset;
            if(topPt<0||topPt+100>viewport.height)continue;
            const region=await sharp(pagePng).extract({left:Math.floor(leftPt*5),top:Math.floor(topPt*5),width:600,height:500}).png().toBuffer();
            try{recovered=await recoverQr(region);break;}catch{continue;}
          }
          // Some valid ticket QR images defeat geometric finder detection after PDF rasterization.
          // Try small square crops centered on the scan label, then preserve only a crop that
          // independently decodes as a pure QR with the same original payload.
          if(!recovered) for(const sidePt of [66,62,70,60,74,56,64]) {
            for(const centerUpPt of [49,45,53]) {
              const px=Math.round((scan.x+scan.width/2-sidePt/2)*5),py=Math.round((scan.y-centerUpPt-sidePt/2)*5),side=Math.round(sidePt*5);
              if(px<0||py<0||px+side>canvas.width||py+side>canvas.height)continue;
              try{recovered=await verifyQrCrop(await sharp(pagePng).extract({left:px,top:py,width:side,height:side}).png().toBuffer());break;}catch{continue;}
            }
            if(recovered)break;
          }
          if(!recovered)throw new Error('QR is missing or unreadable in this ticket block.');
          ticket.payload=recovered.payload; ticket.modules=recovered.modules; ticket.qrFile=`${ticket.id}.png`;
          await writeFile(path.join(dir,ticket.qrFile),recovered.png,{mode:0o600});
        } catch { ticket.issues.push('QR is missing or unreadable in this ticket block.'); }
        tickets.push(ticket);
      }
      canvas.width=1; canvas.height=1; page.cleanup();
      progress(n/doc.numPages,`Processed page ${n} of ${doc.numPages}`);
    }
    markDuplicates(tickets);
    return { tickets, pages:doc.numPages };
  } finally { await doc.loadingTask.destroy(); }
}
