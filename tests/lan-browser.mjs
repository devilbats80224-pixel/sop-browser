import {makeScratch,useScratch,closeChild} from './test-scratch.mjs';
import assert from 'node:assert/strict';
import {chromium, devices, webkit} from 'playwright';
import {mkdir, writeFile, chmod, realpath} from 'node:fs/promises';
import {join} from 'node:path';
import {spawn, spawnSync} from 'node:child_process';
import {once} from 'node:events';

const scratch=await makeScratch('sop-test-');
const dir=useScratch(scratch);
const root=join(dir,'share');
const folder=join(root,'設備商','型號','腔室');
const secret='synthetic-test-password-NOT-a-credential';
let server,browser,phase='setup local-only fixture';
const run=(command,args)=>{
 const p=spawnSync(command,args,{encoding:'utf8'});
 assert.equal(p.status,0,p.stderr||p.error?.message);
};
scratch.prepare(()=>browser?.close(),()=>closeChild(server));
try {
 await mkdir(folder,{recursive:true});
 await writeFile(join(dir,'secret'),secret,{mode:0o600});
 await chmod(join(dir,'secret'),0o600);
 const python=process.env.PYTHON||'python3';
 run(python,['tests/make_demo.py',folder]);
 const literal='繁體中文 <img src="https://example.invalid/lan-must-not-fetch.png">';
 await writeFile(join(folder,'demo-text.txt'),Buffer.concat([Buffer.from([0xef,0xbb,0xbf]),Buffer.from(literal)]));
 await writeFile(join(folder,'demo-text.md'),Buffer.concat([Buffer.from([0xfe,0xff]),Buffer.from('繁體大端序','utf16le').swap16()]));
 await writeFile(join(folder,'invalid.txt'),Buffer.from([0,1,255]));
 const cp=spawnSync(python,['-c','import sys;sys.stdout.buffer.write("步驟：確認腔室已冷卻。".encode("cp950"))']);
 assert.equal(cp.status,0,String(cp.stderr));
 await writeFile(join(folder,'legacy-win.txt'),cp.stdout);
 await writeFile(join(folder,'broken-big5.txt'),Buffer.from([0x81]));
 await writeFile(join(folder,'demo-unsupported.rtf'),'{rtf}');
 await writeFile(join(folder,'demo-oversize.txt'),Buffer.from(("A".repeat(80)+"\n").repeat(26000)+"LARGE TEXT END"));
 run('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',join(dir,'key'),'-out',join(dir,'cert'),'-days','1','-subj','/CN=127.0.0.1']);
 server=spawn(python,['-u','app.py','--private-lan','--library',root,'--bind','127.0.0.1','--lan-name','127.0.0.1','--port','0','--certificate',join(dir,'cert'),'--private-key',join(dir,'key'),'--password-file',join(dir,'secret')],{stdio:['ignore','pipe','inherit']});
 const address=await new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>reject(Error('expected private HTTPS ready, actual timeout')),12000);
   server.once('error',e=>{clearTimeout(timer);reject(e)});
   server.once('exit',x=>{clearTimeout(timer);reject(Error('private HTTPS exit '+x))});
   server.stdout.on('data',data=>{const match=String(data).match(/https:\/\/127\.0\.0\.1:\d+/);if(match){clearTimeout(timer);resolve(match[0]);}});
 });
 const useWebkit=process.argv.includes('webkit');
 browser=await (useWebkit?webkit:chromium).launch(!useWebkit&&process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{});
 const profile=useWebkit?devices['iPhone 13']:{...devices['Pixel 7']};
 phase='test no anonymous library or UI';
 const guest=await browser.newContext({...profile,ignoreHTTPSErrors:true});
 const guestResponse=await guest.request.get(address+'/api/library');
 assert.equal(guestResponse.status(),401);
 await guest.close();

 phase='authorized phone search/tree and same-origin preview';
 const ctx=await browser.newContext({...profile,ignoreHTTPSErrors:true,httpCredentials:{username:'sop',password:secret,origin:address}});
 const outside=[],errors=[];
 await ctx.route(/^https?:/u,route=>route.request().url().startsWith(address+'/')?route.continue():(outside.push(route.request().url()),route.abort()));
 const page=await ctx.newPage();
 page.on('pageerror',e=>errors.push(String(e)));
 const initial=await page.goto(address);
 assert.equal(initial.status(),200);
 await page.locator('.card').first().waitFor();
 assert.equal(await page.locator('.card').count(),11);
 await page.getByText('目前瀏覽：電腦已分享的資料夾', {exact:true}).waitFor({timeout:2500});
 await page.getByRole('button',{name:'選這台裝置的資料夾',exact:true}).waitFor({timeout:2500});
 await page.getByText('如何分享其他資料夾？',{exact:true}).click();
 await page.getByText(/在主機上由管理者指定另一個唯讀資料夾/).waitFor({timeout:2500});
 await page.getByText('如何分享其他資料夾？',{exact:true}).click();

 await page.locator('#folder-select').selectOption('設備商/型號/腔室');
 assert.equal(await page.locator('#folder-select').inputValue(),'設備商/型號/腔室');
 await page.locator('#query').fill('腔室 demo');
 assert.equal(await page.locator('.card').count(),8);
 const open=kind=>page.locator('.card[data-card^="'+kind+'-"]').locator('button.open').click();
 const dismiss=async()=>{await page.locator('#minimize').click();await page.locator('#preview').waitFor({state:'hidden'});};
 for(const [kind,label] of [['docx','步驟一：確認腔室已冷卻。'],['pptx','腔室保養：確認安全狀態'],['xlsx','合格數量']]){
  phase='phone '+kind+' preview';
  await open(kind);await page.getByText(label,{exact:true}).waitFor();await dismiss();
 }
 phase='authorized plain-text preview and strict encoder';
 for(const [kind,name,content] of [['txt','demo-text',literal],['md','demo-text','繁體大端序']]){
  await page.locator('.card[data-card^="'+kind+'-"]').getByRole('button',{name:'預覽 '+name,exact:true}).click();
  const text=page.locator('.document-panel:not([hidden]) .literal-text');
  await text.waitFor();assert.equal(await text.textContent(),content);
  assert.equal(await text.locator('img').count(),0);await dismiss();
 }
 await page.locator('#query').fill('invalid');
 await open('txt');
 await page.getByText(/無法讀取純文字/).waitFor();
 assert.equal(await page.getByRole('button',{name:'以 Big5／CP950 重新讀取'}).count(),0,'binary control bytes must not expose fallback');
 await dismiss();
 phase='authorized Windows CP950 re-read requires an explicit action';
 for(const [name,valid] of [['legacy-win',true],['broken-big5',false]]){
  await page.locator('#query').fill(name);
  await open('txt');
  const visible=page.locator('.document-panel:not([hidden])');
  const retry=visible.getByRole('button',{name:'以 Big5／CP950 重新讀取'});
  await retry.waitFor();
  assert.equal(await visible.locator('.literal-text').count(),0);
  await retry.click();
  if(valid)await visible.getByText('步驟：確認腔室已冷卻。',{exact:true}).waitFor();
  else{await visible.getByText(/Big5.*無法解碼/).waitFor();assert.equal(await visible.locator('.literal-text').count(),0);}
  await dismiss();
 }

 await page.locator('#query').fill('腔室 demo');
 phase='metadata-only entries cannot be previewed or fetched';
 for(const [name,msg] of [['unsupported',/目前不能在網頁內預覽/]]){
  const entry=page.locator('.card').filter({hasText:name});
  const id=await entry.getAttribute('data-card');assert.match(id,/^meta-/);
  await entry.locator('button.open').click();
  await page.getByText(msg).last().waitFor();await dismiss();
  for(const path of ['preview','pdf']){
   const rejection=await ctx.request.get(address+'/api/'+path+'/'+id);
   assert.equal(rejection.status(),422);
  }
 }
 phase='valid large text is available through the authenticated source route';
 const largeEntry=page.locator('.card').filter({hasText:'oversize'});
 const largeId=await largeEntry.getAttribute('data-card');assert.match(largeId,/^txt-/);
 await largeEntry.locator('button.open').click();
 const large=page.locator('.document-panel:not([hidden]) .literal-text');await large.waitFor();
 assert.deepEqual(await large.evaluate(e=>[e.textContent.length,e.textContent.slice(-14)]),[81*26000+14,'LARGE TEXT END']);
 await dismiss();
 assert.equal((await ctx.request.get(address+'/api/pdf/'+largeId)).status(),404);
 phase='phone same-origin PDF preview sends authenticated request';
 const response=page.waitForResponse(r=>r.url().includes('/api/pdf/')&&[200,206].includes(r.status()));
 await open('pdf');await response;
 if(useWebkit){
  await page.locator('.pdf-viewer[data-rendered-page="1"]').waitFor();
  await page.getByRole('button',{name:'下一頁',exact:true}).click();
  await page.locator('.pdf-viewer[data-rendered-page="2"]').waitFor();
  await page.getByRole('spinbutton',{name:'PDF 頁碼'}).fill('3');
  await page.getByRole('spinbutton',{name:'PDF 頁碼'}).press('Enter');
  await page.locator('.pdf-viewer[data-rendered-page="3"]').waitFor();
  await dismiss();
  await page.locator('.tab-open').filter({hasText:'WORD'}).click();
  await page.getByText('步驟一：確認腔室已冷卻。',{exact:true}).waitFor();
  await dismiss();
  await page.locator('.tab-open').filter({hasText:'PDF'}).click();
  await page.locator('.pdf-viewer[data-rendered-page="3"]').waitFor();
 }else await page.locator('.pdf-viewer[data-rendered-page="1"]').waitFor();
 phase='temporary office network failure explains the source and retry loads the same file';
 await dismiss();
 await page.locator('.dock-tab').filter({hasText:'XLS'}).getByRole('button',{name:'關閉 demo-sop',exact:true}).click();
 let failOneXlsx=true;
 await ctx.route('**/api/preview/xlsx-*',route=>{
  if(failOneXlsx){failOneXlsx=false;return route.abort();}
  return route.continue();
 });
 await open('xlsx');
 await page.getByText('連不到電腦分享，可能是連線中斷或分享已關閉。',{exact:true}).waitFor({timeout:2500});
 await page.getByRole('button',{name:'重試這份文件',exact:true}).click();
 await page.getByText('合格數量',{exact:true}).waitFor();
 await dismiss();
 phase='device files are distinct from the host share and can switch back';
 await page.locator('#single-files').setInputFiles(join(folder,'demo-sop.pdf'));
 await page.getByText(/只在瀏覽器本機讀取/).waitFor();
 // The source label changes before the asynchronous browser-local digest
 // and inventory scan complete. Wait for the actual scanned PDF, not just
 // the selection label, then retain the exact distinct-inventory count.
 await page.getByText('已讀取 1 份本機文件。',{exact:true}).waitFor();
 await page.locator('.card[data-card^="pdf-"]').filter({hasText:'demo-sop'}).waitFor();
 assert.equal(await page.locator('.card').count(),1);
 assert.equal(await page.locator('#pick-files').isVisible(),true);
 await page.getByRole('button',{name:'回到電腦分享',exact:true}).click();
 await page.getByText('目前瀏覽：電腦已分享的資料夾',{exact:true}).waitFor();
 await page.locator('.card').nth(3).waitFor();
 assert.equal(await page.locator('.card').count(),11);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
 assert.deepEqual(errors,[]);assert.deepEqual(outside,[]);
 console.log('Verified '+(useWebkit?'iPhone WebKit':'mobile Chromium')+' on local-only HTTPS: authentication, tree/search, four previews, no external requests.');
} catch (e) {
 console.error('Failed step / case: '+phase+'; expected assertion behavior, actual: '+e.message);
 throw e;
} finally{await scratch.close();}
