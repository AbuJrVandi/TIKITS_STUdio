import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import { createWriteStream } from 'node:fs';
import { finished } from 'node:stream/promises';
export const syntheticCode=(i:number)=>i===0?'0156':String(1000+i).padStart(4,'0');
export const syntheticPayload=(i:number)=>`https://example.invalid/tikits/test-${i}`;
export async function makeSource(file:string,count=10,{badQr=false,duplicate=false,missingCode=false}={}){
  const doc=new PDFDocument({autoFirstPage:false}),out=createWriteStream(file);doc.pipe(out);const done=finished(out);
  for(let i=0;i<count;i++){
    if(i%3===0)doc.addPage({size:'A4',margin:0});
    const y=(i%3)*221;
    doc.fillColor('#087f9d').rect(17,17+y,561,46).fill();
    doc.fillColor('white').font('Helvetica-Bold').fontSize(11).text('T I K I T S',30,32+y,{lineBreak:false});
    doc.font('Helvetica').fontSize(6).text('O F F I C I A L P H Y S I C A L T I C K E T',30,47+y,{lineBreak:false});
    doc.fillColor('#222').font('Helvetica-Bold').fontSize(15).text('Synthetic event',31,80+y,{lineBreak:false});
    doc.fontSize(10).text('General',31,104+y,{lineBreak:false});
    for(const [label,value,x,yy] of [['DATE AND TIME','2 Dec 2026 · 21:55 GMT',31,133],['VENUE','Test venue',212,133],['TICKET NUMBER',`SYN-${String(i+1).padStart(5,'0')}`,31,167],['PRICE','SLE 10.00',212,167]] as const){
      doc.font('Helvetica').fontSize(6).text(label,x,yy+y,{lineBreak:false});doc.fontSize(8).text(value,x,yy+11+y,{lineBreak:false});
    }
    doc.fontSize(7).text('Batch synthetic-batch',31,196+y,{lineBreak:false});
    if(!badQr||i!==0)doc.image(await QRCode.toBuffer(syntheticPayload(duplicate&&i===1?0:i),{margin:4,scale:6}),456,82+y,{width:66,height:66});
    doc.fontSize(6).text('SCAN AT EVENT ENTRY',449,164+y,{lineBreak:false});
    if(!missingCode||i!==0)doc.fontSize(19).text(syntheticCode(i).split('').join(' '),453,178+y,{lineBreak:false});
    doc.fontSize(6).text('SALES CODE · USE WITH BATCH',443,201+y,{lineBreak:false});
  }
  doc.end();await done;
}
