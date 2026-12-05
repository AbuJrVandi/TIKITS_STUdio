import { createCanvas } from '@napi-rs/canvas';
import { getDocument, type PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { config } from '../config.js';
const require = createRequire(import.meta.url);
const pdfRoot = path.dirname(require.resolve('pdfjs-dist/package.json'));
export async function openPdf(file: string) {
  const data = await readFile(file);
  if (data.subarray(0,5).toString() !== '%PDF-') throw new Error('This file is not a valid PDF.');
  try {
    const doc = await getDocument({ data: new Uint8Array(data), useSystemFonts: false, disableFontFace: true, standardFontDataUrl: pathToFileURL(path.join(pdfRoot,'standard_fonts')+path.sep).href, cMapUrl: pathToFileURL(path.join(pdfRoot,'cmaps')+path.sep).href, cMapPacked: true, stopAtErrors: true }).promise;
    if (doc.numPages > config.pages) { await doc.loadingTask.destroy(); throw new Error(`PDF exceeds the ${config.pages}-page limit.`); }
    return doc;
  } catch (error) {
    if (error instanceof Error && error.name === 'PasswordException') throw new Error('Password-protected PDFs are not supported. Upload an unlocked copy.', { cause:error });
    throw new Error(error instanceof Error && error.message.includes('limit') ? error.message : `The PDF could not be opened. It may be damaged or unsupported. ${error instanceof Error?error.message:''}`,{cause:error});
  }
}
export async function rasterize(page: PDFPageProxy, scale = 3) {
  const viewport = page.getViewport({ scale });
  if (viewport.width*viewport.height > config.pixels) throw new Error('PDF page exceeds the decoded pixel limit.');
  const canvas = createCanvas(Math.ceil(viewport.width),Math.ceil(viewport.height));
  const context = canvas.getContext('2d');
  await page.render({ canvas: canvas as never, canvasContext: context as never, viewport, background: '#ffffff' }).promise;
  return canvas;
}
