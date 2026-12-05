import { BinaryBitmap, HybridBinarizer, RGBLuminanceSource, QRCodeReader, DecodeHintType, BarcodeFormat } from '@zxing/library';
import sharp from 'sharp';
import { createRequire } from 'node:module';
import type { BitMatrix } from '@zxing/library';
const require = createRequire(import.meta.url);
interface DetectedQr { getBits():BitMatrix; getPoints():Array<{getX():number;getY():number}> }
const Detector = require('@zxing/library/cjs/core/qrcode/detector/Detector.js').default as new (bits: BitMatrix) => { detect(hints: Map<DecodeHintType, boolean>): DetectedQr };
const Decoder = require('@zxing/library/cjs/core/qrcode/decoder/Decoder.js').default as new () => { decodeBitMatrix(bits:BitMatrix):{getText():string} };
const PureQRCodeReader = require('@zxing/library/cjs/core/qrcode/QRCodeReader.js').default as { extractPureBits(bits:BitMatrix):BitMatrix };
export async function decodeQr(input: Buffer) {
  const raw=await sharp(input).removeAlpha().greyscale().raw().toBuffer({resolveWithObject:true});
  const normalized=await Promise.all([180,100,130,150,220].map(async threshold=>sharp(input).removeAlpha().greyscale().normalize().threshold(threshold).raw().toBuffer({resolveWithObject:true})));
  const hints=(pure:boolean)=>{
    const values=new Map<DecodeHintType,boolean|BarcodeFormat[]>();
    values.set(DecodeHintType.TRY_HARDER,true);values.set(DecodeHintType.PURE_BARCODE,pure);values.set(DecodeHintType.POSSIBLE_FORMATS,[BarcodeFormat.QR_CODE]);return values;
  };
  let lastError:unknown;
  for(const {data,info} of [raw,...normalized]) for(const pure of [true,false]) {
    try {
      const bitmap=new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(new Uint8ClampedArray(data),info.width,info.height)));
      const result=new QRCodeReader().decode(bitmap,hints(pure));
      return {payload:result.getText(),points:result.getResultPoints().map(p=>({x:p.getX(),y:p.getY()}))};
    } catch(error) {lastError=error;}
  }
  throw lastError;
}
/** Verify and retain a square source crop when detector-based deskewing cannot isolate its modules. */
export async function verifyQrCrop(input:Buffer) {
  const {data,info}=await sharp(input).removeAlpha().greyscale().raw().toBuffer({resolveWithObject:true});
  const bitmap=new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(new Uint8ClampedArray(data),info.width,info.height)));
  const bits=PureQRCodeReader.extractPureBits(bitmap.getBlackMatrix());
  const payload=new Decoder().decodeBitMatrix(bits).getText();
  return {payload,png:await sharp(input).png().toBuffer(),modules:bits.getWidth()};
}
/** Recover original modules, with an explicit four-module quiet zone. No new QR identity or encoding. */
export async function recoverQr(input: Buffer) {
  const metadata=await sharp(input).metadata();
  if(!metadata.width||!metadata.height)throw new Error('QR source image is invalid.');
  let detection:DetectedQr|undefined,payload='',lastError:unknown;
  for(const threshold of [100,130,150,180,220]){
    try{
      const {data:raw}=await sharp(input).removeAlpha().greyscale().normalize().threshold(threshold).raw().toBuffer({resolveWithObject:true});
      const data=new Uint8ClampedArray(raw);
      // Ticket rules/borders can cross the QR search column. Remove only full-width dark rows.
      for(let y=0;y<metadata.height;y++){
        let black=0;for(let x=0;x<metadata.width;x++)if(data[y*metadata.width+x]<128)black++;
        if(black>metadata.width*.8)data.fill(255,y*metadata.width,(y+1)*metadata.width);
      }
      const bitmap=new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(data,metadata.width,metadata.height)));
      const candidate=new Detector(bitmap.getBlackMatrix()).detect(new Map([[DecodeHintType.TRY_HARDER,true]]));
      payload=new Decoder().decodeBitMatrix(candidate.getBits()).getText();detection=candidate;break;
    }catch(error){lastError=error;}
  }
  if(!detection)throw lastError;
  const bits=detection.getBits();
  const modules=bits.getWidth(),points=detection.getPoints();
  if(points.length<3)throw new Error('QR finder patterns are incomplete.');
  const [bottomLeft,topLeft,topRight]=points;
  const dx=topRight.getX()-topLeft.getX(),dy=topRight.getY()-topLeft.getY(),horizontal=Math.hypot(dx,dy)/(modules-7);
  const vx=bottomLeft.getX()-topLeft.getX(),vy=bottomLeft.getY()-topLeft.getY(),vertical=Math.hypot(vx,vy)/(modules-7);
  const ux=dx/Math.hypot(dx,dy),uy=dy/Math.hypot(dx,dy),wx=vx/Math.hypot(vx,vy),wy=vy/Math.hypot(vx,vy);
  const corners=[
    {x:topLeft.getX()-ux*3.5*horizontal-wx*3.5*vertical,y:topLeft.getY()-uy*3.5*horizontal-wy*3.5*vertical},
    {x:topRight.getX()+ux*3.5*horizontal-wx*3.5*vertical,y:topRight.getY()+uy*3.5*horizontal-wy*3.5*vertical},
    {x:bottomLeft.getX()-ux*3.5*horizontal+wx*3.5*vertical,y:bottomLeft.getY()-uy*3.5*horizontal+wy*3.5*vertical},
    {x:topRight.getX()+ux*3.5*horizontal+wx*3.5*vertical,y:topRight.getY()+uy*3.5*horizontal+wy*3.5*vertical},
  ];
  const minX=Math.min(...corners.map(p=>p.x)),maxX=Math.max(...corners.map(p=>p.x)),minY=Math.min(...corners.map(p=>p.y)),maxY=Math.max(...corners.map(p=>p.y));
  const centerX=(minX+maxX)/2,centerY=(minY+maxY)/2,quiet=Math.ceil(Math.max(horizontal,vertical)*4);
  const side=Math.ceil(Math.max(maxX-minX,maxY-minY)+quiet*2);
  const wantedLeft=Math.floor(centerX-side/2),wantedTop=Math.floor(centerY-side/2);
  const left=Math.max(0,wantedLeft),top=Math.max(0,wantedTop),right=Math.min(metadata.width,wantedLeft+side),bottom=Math.min(metadata.height,wantedTop+side);
  if(right<=left||bottom<=top)throw new Error('QR extends outside the source crop.');
  const png=await sharp(input).extract({left,top,width:right-left,height:bottom-top}).extend({top:top-wantedTop,bottom:wantedTop+side-bottom,left:left-wantedLeft,right:wantedLeft+side-right,background:'#ffffff'}).png().toBuffer();
  if ((await decodeQr(png)).payload !== payload) throw new Error('Recovered QR does not match the original.');
  return { payload,png,modules };
}
