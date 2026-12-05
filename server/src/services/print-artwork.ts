import path from 'node:path';
import sharp from 'sharp';
import { config } from '../config.js';

/** Prepare a separate print copy; the uploaded artwork stays untouched. */
export async function preparePrintArtwork(dir:string,ticketWidthPoints:number) {
  const source=path.join(dir,'artwork');
  const meta=await sharp(source,{limitInputPixels:config.pixels}).metadata();
  if(!meta.width||!meta.height)throw new Error('Artwork dimensions could not be read.');
  const targetWidth=Math.ceil(ticketWidthPoints/72*300);
  if(meta.width>=targetWidth)return source;
  const scale=Math.min(targetWidth/meta.width,Math.sqrt(config.pixels/(meta.width*meta.height))*.99);
  if(scale<=1)return source;
  const output=path.join(dir,'print-artwork.png');
  // Gentle edge sharpening after resampling, with no colour/contrast adjustment.
  // Lossless PNG avoids adding JPEG compression around letters and fine lines.
  await sharp(source,{limitInputPixels:config.pixels})
    .resize({width:Math.floor(meta.width*scale),kernel:sharp.kernel.lanczos3})
    .sharpen({sigma:.5,m1:.3,m2:.7})
    .png({compressionLevel:9})
    .toFile(output);
  return output;
}
