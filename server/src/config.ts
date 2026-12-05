import 'dotenv/config';
import path from 'node:path';
const positive = (name: string, fallback: number) => { const n = Number(process.env[name] || fallback); if (!Number.isSafeInteger(n) || n < 1) throw new Error(`Invalid ${name}`); return n; };
const onRender=process.env.RENDER==='true';
const publicUrl=process.env.PUBLIC_URL||process.env.RENDER_EXTERNAL_URL;
const publicOrigin=publicUrl?new URL(publicUrl).origin:undefined;
export const config = { host:process.env.HOST||(onRender?'0.0.0.0':'127.0.0.1'), onRender, publicOrigin, port: positive('PORT',4317), upload: positive('MAX_UPLOAD_MB',40)*1024*1024, pages: positive('MAX_PAGES',500), tickets: positive('MAX_TICKETS',2000), pixels: positive('MAX_PIXELS',24_000_000), timeout: positive('JOB_TIMEOUT_MS',900_000), ttl: positive('JOB_TTL_MS',3_600_000), data: path.resolve(process.env.DATA_DIR || '.data') };
