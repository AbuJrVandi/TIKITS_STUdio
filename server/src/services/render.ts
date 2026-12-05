import PDFDocument from 'pdfkit';
import { createWriteStream } from 'node:fs';
import { finished } from 'node:stream/promises';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import sharp from 'sharp';
import { config } from '../config.js';
import { qrKeys, codeKeys, maxSalesCodeFontSize, sheetGeometry, type Artwork, type Ticket, type RenderOptions } from '../../../shared/model.js';
import { openPdf, rasterize } from './pdf.js';
import { decodeQr } from './qr.js';
import { preparePrintArtwork } from './print-artwork.js';
const require=createRequire(import.meta.url);
const font=require.resolve('@fontsource/inter/files/inter-latin-700-normal.woff');
export function validatePlacement(artwork: Artwork, options: RenderOptions, tickets: Ticket[]) {
  const geo=sheetGeometry(artwork.width/artwork.height,options.perPage), boxes=options.placement;
  for (const key of qrKeys(options.placement)) {
    const b=boxes[key];
    if (Math.abs(b.w*artwork.width-b.h*artwork.height)>1.5) throw new Error('QR placements must be square.');
    const mm=b.w*geo.ticketWidth*25.4/72;
    if (mm<18 || tickets.some(t => mm/((t.modules||21)+8)<.3)) throw new Error('A QR placeholder is too small for reliable printing. Increase its size or use two tickets per page.');
  }
  const keys=[...qrKeys(boxes),...codeKeys(boxes)];
  for(let i=0;i<keys.length;i++) for(let j=i+1;j<keys.length;j++) {
    const a=boxes[keys[i]],b=boxes[keys[j]];
    if(a.x<b.x+b.w && a.x+a.w>b.x && a.y<b.y+b.h && a.y+a.h>b.y) throw new Error('Ticket elements overlap. Adjust placement.');
  }
  const maxCodeSize=maxSalesCodeFontSize(boxes,artwork.width,artwork.height);
  if(boxes.fontSize>maxCodeSize) throw new Error(`Sales code text is too large for its box. Reduce it to ${maxCodeSize} artwork pixels or enlarge the sales-code boxes.`);
  return geo;
}
export async function renderPdf(dir: string, tickets: Ticket[], artwork: Artwork, options: RenderOptions, output: string, demo: boolean, progress: (n:number,m:string)=>void, watermark=demo) {
  const geo=validatePlacement(artwork,options,tickets);
  if(tickets.some(t=>!t.qrFile||!t.payload||!t.salesCode)) throw new Error('Preview requires a readable QR and a confirmed sales code for each selected ticket.');
  const artPath=await preparePrintArtwork(dir,geo.ticketWidth);
  const doc=new PDFDocument({autoFirstPage:false,compress:true,bufferPages:false,info:{Title:demo?'TIKITS demonstration proof':'Print-ready tickets'}});
  const stream=createWriteStream(output,{mode:0o600});
  const complete=finished(stream);
  doc.on('error',e=>stream.destroy(e)); doc.pipe(stream);
  doc.registerFont('Code',font);
  // A stable filename lets PDFKit reuse one embedded artwork XObject.
  try {
    for(let i=0;i<tickets.length;i++) {
      const slot=i%options.perPage;
      if(slot===0) {
        doc.addPage({size:[geo.width,geo.height],margin:0});
        if(watermark) doc.font('Helvetica').fontSize(7).fillColor('#b44400').text('DEMONSTRATION PROOF — NOT FOR DISTRIBUTION',0,5,{width:geo.width,align:'center'});
      }
      const x=geo.x,y=geo.gap+(geo.ticketHeight+geo.gap)*slot;
      doc.image(artPath,x,y,{width:geo.ticketWidth,height:geo.ticketHeight});
      const t=tickets[i],qr=await readFile(path.join(dir,t.qrFile!));
      for(const key of qrKeys(options.placement)) {
        const b=options.placement[key];
        doc.image(qr,x+b.x*geo.ticketWidth,y+b.y*geo.ticketHeight,{width:b.w*geo.ticketWidth,height:b.h*geo.ticketHeight});
      }
      for(const key of codeKeys(options.placement)) {
        const b=options.placement[key],size=options.placement.fontSize*geo.ticketWidth/artwork.width;
        doc.font('Code').fontSize(size).fillColor('#303030');
        const textHeight=doc.heightOfString(t.salesCode!,{width:b.w*geo.ticketWidth});
        doc.text(t.salesCode!,x+b.x*geo.ticketWidth,y+b.y*geo.ticketHeight+(b.h*geo.ticketHeight-textHeight)/2,{width:b.w*geo.ticketWidth,align:'center',lineBreak:false});
      }
      if(options.cropMarks) {
        doc.strokeColor('#555555').lineWidth(.3);
        for(const xx of [x,x+geo.ticketWidth]) for(const yy of [y,y+geo.ticketHeight]) {
          const dx=xx===x?-1:1,dy=yy===y?-1:1;
          doc.moveTo(xx+dx*2,yy).lineTo(xx+dx*7,yy).stroke();
          doc.moveTo(xx,yy+dy*2).lineTo(xx,yy+dy*7).stroke();
        }
      }
      progress(.45*(i+1)/tickets.length,`Rendered ${i+1} of ${tickets.length} tickets`);
      // Respect downstream backpressure between tickets.
      if(stream.writableNeedDrain) await new Promise<void>(resolve=>stream.once('drain',resolve));
    }
    doc.end(); await complete;
  } catch(error) { doc.destroy(); stream.destroy(); await complete.catch(()=>{}); throw error; }
  // Re-render the actual PDF and independently decode both placements, page by page.
  const pdf=await openPdf(output);
  try {
    for(let p=1;p<=pdf.numPages;p++) {
      const page=await pdf.getPage(p),bounds=page.getViewport({scale:1});
      // A3 at scale 6 exceeds the pixel budget. Leave room for canvas rounding.
      const verifyScale=Math.min(6,Math.sqrt(config.pixels/(bounds.width*bounds.height))*.99);
      const canvas=await rasterize(page,verifyScale),png=canvas.toBuffer('image/png');
      for(let slot=0;slot<options.perPage;slot++) {
        const index=(p-1)*options.perPage+slot;if(index>=tickets.length) break;
        const y=geo.gap+(geo.ticketHeight+geo.gap)*slot;
        for(const key of qrKeys(options.placement)) {
          const b=options.placement[key];
          const crop=await sharp(png).extract({left:Math.floor((geo.x+b.x*geo.ticketWidth)*verifyScale),top:Math.floor((y+b.y*geo.ticketHeight)*verifyScale),width:Math.ceil(b.w*geo.ticketWidth*verifyScale),height:Math.ceil(b.h*geo.ticketHeight*verifyScale)}).png().toBuffer();
          try { if((await decodeQr(crop)).payload!==tickets[index].payload) throw new Error(); }
          catch { throw new Error(`Final PDF QR verification failed on ticket ${index+1} (${key}). Increase QR size and retry.`); }
        }
      }
      canvas.width=1;canvas.height=1;page.cleanup();
      progress(.45+.55*p/pdf.numPages,`Verified all placed QR codes on sheet ${p} of ${pdf.numPages}`);
    }
  } finally { await pdf.loadingTask.destroy(); }
}
