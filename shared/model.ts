import { z } from 'zod';
export const boxSchema = z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1), w: z.number().min(.015).max(1), h: z.number().min(.015).max(1) }).refine(b => b.x + b.w <= 1.001 && b.y + b.h <= 1.001, 'Placement must stay inside artwork');
export const placementSchema = z.object({ leftQr: boxSchema, rightQr: boxSchema, leftCode: boxSchema, rightCode: boxSchema, fontSize: z.number().min(12).max(60), singleQr: z.boolean().optional() });
export type Box = z.infer<typeof boxSchema>;
export type Placement = z.infer<typeof placementSchema>;
export function qrKeys(p:Placement):('leftQr'|'rightQr')[]{return p.singleQr?['leftQr']:['leftQr','rightQr'];}
export function codeKeys(p:Placement):('leftCode'|'rightCode')[]{return p.singleQr?['leftCode']:['leftCode','rightCode'];}
export type ElementKey = 'leftQr' | 'rightQr' | 'leftCode' | 'rightCode';
export const defaultPlacement: Placement = {
  leftQr: { x: 25/1079, y: 134/378, w: 111/1079, h: 111/378 },
  rightQr: { x: 870/1079, y: 114/378, w: 150/1079, h: 150/378 },
  leftCode: { x: 23/1079, y: 255/378, w: 115/1079, h: 42/378 },
  rightCode: { x: 867/1079, y: 275/378, w: 156/1079, h: 42/378 }, fontSize: 30,
};
export function maxSalesCodeFontSize(placement:Placement,width:number,height:number) {
  const boxes=placement.singleQr?[placement.leftCode]:[placement.leftCode,placement.rightCode];
  return Math.min(60,Math.floor(Math.min(...boxes.flatMap(box=>[box.h*height/1.3,box.w*width/2.8]))));
}
export interface Ticket {
  id: string; number: string; payload?: string; qrFile?: string; salesCode?: string; batch: string;
  event: string; date: string; category: string; price: string; venue: string;
  page: number; position: number; issues: string[]; duplicate?: boolean; modules?: number;
}
export type PublicTicket = Omit<Ticket, 'payload' | 'qrFile'>;
export interface Artwork { width: number; height: number; bytes: number; name: string; reference: boolean; placement?: Placement; placementMessage?: string }
export interface JobView {
  id: string; state: 'extracting'|'ready'|'rendering'|'complete'|'error'; progress: number; message: string;
  pages: number; tickets: PublicTicket[]; artwork?: Artwork; filename: string; bytes: number; outputReady: boolean; batchPdfReady: boolean;
}
export const eventSchema = z.object({ event: z.string().trim().min(1).max(200), date: z.string().trim().min(1).max(100), category: z.string().trim().max(100), price: z.string().trim().min(1).max(100), venue: z.string().trim().max(200), reviewed: z.boolean(), discrepancy: z.boolean() });
export const renderSchema = z.object({ placement: placementSchema, perPage: z.union([z.literal(2), z.literal(3), z.literal(4)]), cropMarks: z.boolean(), review: eventSchema });
export type RenderOptions = z.infer<typeof renderSchema>;
export function pageCount(count: number, perPage: 2|3|4) { return Math.ceil(count / perPage); }
export function sheetGeometry(ratio: number, perPage: 2|3|4) {
  const mm = 72 / 25.4;
  const width = (perPage === 3 ? 210 : 297)*mm, height = (perPage === 3 ? 297 : perPage === 2 ? 210 : 420)*mm;
  const ticketWidth = (perPage === 3 ? 190 : 260)*mm, ticketHeight = ticketWidth/ratio;
  const gap = (height - perPage*ticketHeight)/(perPage+1);
  if (gap < 5*mm) throw new Error('Artwork is too tall for this layout. Choose wider artwork or another layout.');
  return { width, height, ticketWidth, ticketHeight, gap, x: (width-ticketWidth)/2 };
}
const normalized = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
function normalizedDate(value:string) {
  const source=value.toLowerCase().replace(/(\d)(st|nd|rd|th)\b/g,'$1').replace(/\s*(?:·|\|)\s*.*$/,'');
  const months:Record<string,string>={jan:'01',january:'01',feb:'02',february:'02',mar:'03',march:'03',apr:'04',april:'04',may:'05',jun:'06',june:'06',jul:'07',july:'07',aug:'08',august:'08',sep:'09',sept:'09',september:'09',oct:'10',october:'10',nov:'11',november:'11',dec:'12',december:'12'};
  let match=source.match(/\b(\d{1,2})[\s,/-]+([a-z]+)[\s,/-]+(\d{4})\b/)||source.match(/\b([a-z]+)[\s,/-]+(\d{1,2})[\s,/-]+(\d{4})\b/);
  if(match){const day=/^\d/.test(match[1])?match[1]:match[2],month=/^\d/.test(match[1])?match[2]:match[1],year=match[3];if(months[month])return `${year}-${months[month]}-${day.padStart(2,'0')}`;}
  match=source.match(/\b(\d{4})[-/](\d{1,2})[-/](\d{1,2})\b/);
  return match?`${match[1]}-${match[2].padStart(2,'0')}-${match[3].padStart(2,'0')}`:normalized(source);
}
export function productionIssues(tickets: Ticket[] | PublicTicket[], artwork: Artwork, review: RenderOptions['review']) {
  const issues: string[] = [];
  if (!tickets.length || tickets.some(t => t.issues.length || t.duplicate)) issues.push('Resolve all ticket extraction issues and duplicates before production export.');
  if (!review.reviewed) issues.push('Review the artwork against the source event, date, price and category.');
  if (review.discrepancy || artwork.reference) issues.push('The artwork contains conflicting dates. Upload corrected artwork before production export.');
  for (const field of ['event','date','price','category'] as const) {
    const known = [...new Set(tickets.map(t => t[field]).filter(Boolean))];
    const canonical=field==='date'?normalizedDate:normalized;
    if (known.some(value => canonical(value) !== canonical(review[field]))) issues.push(`Artwork ${field} does not match the source tickets (${known.join(', ')}).`);
  }
  return issues;
}
