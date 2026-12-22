import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {mkdir,rename,copyFile} from 'node:fs/promises';
import {makeScratch,useScratch} from './test-scratch.mjs';
import {join} from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
import {once} from 'node:events';

const scratch=await makeScratch('sop-test-');
const tmp=useScratch(scratch);
const vendor=join(tmp,'設備商','型號','腔室');
let server,browser,phase='prepare';
scratch.prepare(()=>browser?.close(),async()=>{
  if(server&&server.exitCode===null&&server.signalCode===null&&server.pid){const closed=once(server,'exit');server.kill();await closed;}
 });
try {
 const python=process.env.PYTHON||'python3';
 const gen=spawnSync(python,['tests/make_demo.py',vendor],{encoding:'utf8'});
 assert.equal(gen.status,0,gen.stderr);
 server=spawn(python,['-u','app.py','--library',tmp,'--port','0'],{stdio:['ignore','pipe','inherit']});
 const address=await new Promise((resolve,reject)=>{
   const t=setTimeout(()=>reject(new Error('expected loopback server ready, actual: timeout')),10000);
   server.once('error',reject);server.once('exit',x=>reject(new Error('expected loopback server alive, actual exit '+x)));
   server.stdout.on('data',bytes=>{const m=String(bytes).match(/http:\/\/127\.0\.0\.1:\d+/);if(m){clearTimeout(t);resolve(m[0]);}});
 });
 const mobile=process.argv.includes('webkit');
 browser=await (mobile?webkit:chromium).launch(mobile?{}:process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{});
 const page=await browser.newPage(mobile?devices['iPhone 13']:{viewport:{width:1440,height:900}});
 const errors=[],outside=[];
 page.on('pageerror',e=>errors.push(String(e)));
 await page.route(/^https?:/u,r=>r.request().url().startsWith(address+'/')?r.continue():(outside.push(r.request().url()),r.abort()));
 phase='load four generated documents';
 await page.goto(address);
 await page.locator('.card').first().waitFor();
 assert.equal(await page.locator('.card').count(),4);
 const q=page.locator('#query');
 await q.fill('腔室 demo');
 const open=k=>page.locator('.card').filter({has:page.locator('.badge.'+k)}).locator('button.open');
 const hide=async()=>{
  await page.locator('#minimize').click();
  await page.locator('#preview').waitFor({state:'hidden'});
  // Wait for the document reader to finish layout: let the new library frame paint before sending the next pointer click.
  await page.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok))));
 };
 phase='click PDF and ensure renderer receives original bytes';
 const fetched=page.waitForResponse(r=>r.url().includes('/api/pdf/')&&(r.status()===200||r.status()===206));
 await open('pdf').click(); await fetched; await page.locator('.pdf-viewer[data-rendered-page="1"]').waitFor();
 const pdfHandle=await page.locator('.pdf-viewer[data-rendered-page="1"]').elementHandle();
 await hide();assert.equal(await q.inputValue(),'腔室 demo');
 phase='click DOCX then minimize, keep original preview alive';
 await open('docx').click();await page.getByText('步驟一：確認腔室已冷卻。',{exact:true}).waitFor();
 await hide();assert.equal(await page.locator('.dock-tab').count(),2);
 phase='click PPTX and XLSX and keep earlier tabs';
 await open('pptx').click();await page.getByText('腔室保養：確認安全狀態',{exact:true}).waitFor();
 await hide();await open('xlsx').click();await page.getByText('合格數量',{exact:true}).waitFor();
 assert.equal(await page.locator('.dock-tab').count(),4);
 await hide();
 await page.locator('.dock-tab .tab-open').first().click();
 assert.equal(await pdfHandle.evaluate(el=>el===document.querySelector('.pdf-viewer[data-rendered-page="1"]')),true,'expected the original PDF reader to remain, actual a recreated frame');
 await hide();
 phase='discover added file without refresh, then preserve favorite after moving and renaming';
 const star=page.locator('.card').filter({has:page.locator('.badge.pdf')}).locator('button.star');
 await star.click();
 await star.and(page.locator('[aria-pressed="true"]')).waitFor();
 const newdir=join(tmp,'另一個設備商','機型 Y','保養');await mkdir(newdir,{recursive:true});
 const prev=await page.locator('.card').filter({has:page.locator('.badge.pdf')}).getAttribute('data-card');
 await rename(join(vendor,'demo-sop.pdf'),join(newdir,'移動後 保養檔.pdf'));
 await q.fill('移動後');await page.getByText('移動後 保養檔',{exact:true}).waitFor({timeout:12000});
 assert.equal(await page.locator('.card').getAttribute('data-card'),prev);
 assert.equal(await page.locator('.star').getAttribute('aria-pressed'),'true');
 const additional=join(newdir,'新增 Word.docx');
 await copyFile(join(vendor,'demo-sop.docx'),additional);
 // The second file has different bytes; identical copies must be deduplicated.
 const {appendFile}=await import('node:fs/promises');await appendFile(additional,Buffer.from('\nQA distinct revision'));
 await q.fill('新增');await page.getByText('新增 Word',{exact:true}).waitFor({timeout:12000});
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true,'expected no horizontal page overflow');
 assert.deepEqual(errors,[]);assert.deepEqual(outside,[]);
 console.log('Verified 4 one-click formats, 4 retained tabs, minimized search, same PDF reader, automatic file-add and rename + stable favorite, no external traffic.');
} catch (e) {
 console.error('Failed step / case: '+phase+'; expected the behavior in the assertion, actual: '+e.message);
 throw e;
} finally {
 await scratch.close();
}

// Run the private HTTPS regression in the existing required browser CI gate,
// after closing the local-prototype browser/server; never bind a real LAN.
await import('./lan-browser.mjs');
