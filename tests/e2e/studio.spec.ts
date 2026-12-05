import {test,expect,request} from '@playwright/test';
import {mkdtemp,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {makeSource} from '../fixtures';
test('upload, extraction, artwork, navigation, proof, mismatch guard and mobile layout',async({page})=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'tikits-e2e-'));
  try{
    await makeSource(path.join(dir,'source.pdf'));
    await page.goto('/');await expect(page.getByRole('heading',{name:'Your tickets. Your design.'})).toBeVisible();
    await page.getByLabel('Upload original PDF').setInputFiles(path.join(dir,'source.pdf'));
    await expect(page.getByText('10', {exact:true}).first()).toBeVisible({timeout:60_000});
    await expect(page.getByRole('button',{name:'Use supplied THE INVASION design'})).toBeEnabled({timeout:60_000});
    await page.getByRole('button',{name:'Use supplied THE INVASION design'}).click();
    await expect.poll(()=>page.getByAltText('Uploaded artwork thumbnail').evaluate(element=>(element as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    const qr=page.getByAltText('Left QR for selected ticket');await expect(qr).toBeVisible();
    await expect.poll(()=>qr.evaluate(element=>(element as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    const first=await qr.getAttribute('src');
    await page.getByRole('button',{name:'Next ticket'}).click();await expect(qr).not.toHaveAttribute('src',first!);
    await expect.poll(()=>qr.evaluate(element=>(element as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    await expect(page.getByRole('button',{name:'Generate print PDF'})).toBeDisabled();
    await page.getByRole('button',{name:'Generate proof',exact:true}).click();
    await expect(page.getByTitle('Verified demonstration PDF proof')).toBeVisible({timeout:60_000});
    await page.getByRole('tab',{name:'Ticket records'}).click();await expect(page.getByRole('cell',{name:'0156',exact:true})).toBeVisible();
    await page.setViewportSize({width:390,height:844});
    await expect(page.getByRole('heading',{name:'Your tickets. Your design.'})).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
    await page.screenshot({path:'tests/private/mobile.png',fullPage:true});
  }finally{if(!page.isClosed())await page.close();await rm(dir,{recursive:true,force:true});}
});
test('rejects fake PDFs and cross-origin requests',async()=>{
  const api=await request.newContext({baseURL:'http://127.0.0.1:4317'});
  try{
    const fake=await api.post('/api/jobs',{multipart:{file:{name:'fake.pdf',mimeType:'application/pdf',buffer:Buffer.from('<html>not PDF</html>')}}});expect(fake.status()).toBe(400);
    const csrf=await api.post('/api/jobs',{headers:{Origin:'https://example.invalid'}});expect(csrf.status()).toBe(403);
  }finally{await api.dispose();}
});
