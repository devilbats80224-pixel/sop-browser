import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {once} from 'node:events';
import {chromium,webkit,devices} from 'playwright';

const prefix='/sop-browser/';
const mobile=process.argv.includes('--webkit');
const output=resolve(process.argv.slice(2).find(x=>!x.startsWith('--'))||'pages-output');
const tmp=await mkdtemp(join(tmpdir(),'sop-pages-'));
const folder=join(tmp,'測試資料夾');
const fixture=join(folder,'設備商','機型','腔室');
const literal='繁體中文 <img src="https://example.invalid/sop-preview-must-not-fetch.png">';
const assets=new Map([['','text/html'],['index.html','text/html'],['app.js','text/javascript'],['local-reader.js','text/javascript'],['style.css','text/css']]);
const pdfAssets=['mobile-pdf.mjs','pdf.min.mjs','pdf.worker.min.mjs'];
for(const name of pdfAssets)assets.set(name,'text/javascript');
const unexpected=[],browserErrors=[],requests=[];
const translator='/offline-manual-translator/';
const childFixtures=new Map([
 [translator,'<!doctype html><title>Translation workspace fixture</title><main><h1>翻譯工具測試</h1><input type=file></main>'],
 [translator+'sop-pdf.html',`<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; connect-src 'none'"><script>
  addEventListener('message',async e=>{
   if(e.source!==parent||e.origin!==location.origin||e.data.type!=='sop:open-pdf:v1'||e.data.file instanceof File||
      await e.data.file.slice(0,5).text()!=='%PDF-')throw Error('Expected anonymous, browser-only PDF bytes');
   const port=e.ports[0];
   const render=page=>{const canvas=document.createElement('canvas');canvas.width=24;canvas.height=32;
    const ctx=canvas.getContext('2d');ctx.fillStyle='#047656';ctx.fillRect(0,0,24,32);
    canvas.toBlob(blob=>port.postMessage({type:'sop:preview:v1',page,blob,note:'第 3 頁至少 2 段保留英文'}));};
   port.onmessage=({data})=>{if(data.type==='sop:page:v1')render(data.page);};
   port.postMessage({type:'sop:ready:v1',nonce:e.data.nonce});render(e.data.page);
  });
 </script>`]
]);
let server,browser,phase='load built Pages files';
try{
 const gen=spawnSync(process.env.PYTHON||'python3',['tests/make_demo.py',join(folder,'設備商','機型','腔室')],{encoding:'utf8'});
 assert.equal(gen.status,0,gen.stderr);
 await writeFile(join(fixture,'utf8-sop.txt'),Buffer.concat([Buffer.from([0xef,0xbb,0xbf]),Buffer.from(literal)]));
 await writeFile(join(fixture,'utf16-sop.md'),Buffer.concat([Buffer.from([0xff,0xfe]),Buffer.from('繁中維修紀錄','utf16le')]));
 await writeFile(join(fixture,'oversize.txt'),Buffer.alloc(2*1024*1024+1,65));
 await writeFile(join(fixture,'unsupported.rtf'),'{not a supported preview}');
 await readFile(join(output,'index.html'));
 server=createServer(async(req,res)=>{
   const path=new URL(req.url,'http://127.0.0.1').pathname;
   if(req.method==='GET'&&childFixtures.has(path)){requests.push(path);return res.writeHead(200,{'content-type':'text/html; charset=utf-8'}).end(childFixtures.get(path));}
   const file=path.startsWith(prefix)?path.slice(prefix.length):null;
   if(req.method!=='GET'||!assets.has(file)){
     unexpected.push(req.method+' '+path);res.writeHead(404).end();return;
   }
   try{
     const bytes=await readFile(join(output,file||'index.html'));
     requests.push(path);
     res.writeHead(200,{'content-type':assets.get(file)+'; charset=utf-8'}).end(bytes);
   }catch{unexpected.push('Missing built asset: '+path);res.writeHead(404).end();}
 });
 server.listen(0,'127.0.0.1');await once(server,'listening');
 const address='http://127.0.0.1:'+server.address().port;
 browser=await (mobile?webkit:chromium).launch(!mobile&&process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{});
 const context=await browser.newContext(mobile?devices['iPhone 13']:{viewport:{width:1440,height:900}});
 await context.addInitScript(()=>Object.defineProperty(window,'showDirectoryPicker',{value:undefined,configurable:true}));
 await context.route(/^https?:/,route=>{
   const req=route.request();const url=new URL(req.url());
   if(url.origin===address&&(childFixtures.has(url.pathname)||(url.pathname.startsWith(prefix)&&assets.has(url.pathname.slice(prefix.length))))&&req.method()==='GET')return route.continue();
   unexpected.push(req.method()+' '+req.url());return route.abort();
 });
 const page=await context.newPage();
 page.on('pageerror',error=>browserErrors.push(String(error)));
 page.setDefaultTimeout(8000);
 phase='initial empty Pages site with no API';
 await page.goto(address+prefix);
 await page.locator('#pick-folder').waitFor();
 assert.equal(await page.locator('.card').count(),0);
 assert.deepEqual(unexpected,[]);
 const baseline=requests.slice();
 phase='choose a real directory through Chrome file input';
 if(mobile){
   phase='iPhone WebKit: folder picker guidance, cancel and explicit multi-file fallback';
   await page.getByText(/進入資料夾.*打開/).waitFor();
   await page.locator('#folder-files').dispatchEvent('cancel');
   assert.match(await page.locator('#picker-status').textContent(),/沒有選取/);
   const [picker]=await Promise.all([page.waitForEvent('filechooser'),page.locator('#pick-files').click()]);
   assert.equal(await picker.element().getAttribute('id'),'single-files');
   await page.evaluate(()=>{const status=document.querySelector('#picker-status');window.scanMessages=[];new MutationObserver(()=>window.scanMessages.push(status.textContent)).observe(status,{childList:true});});
   await picker.setFiles(['demo-sop.pdf','demo-sop.docx','demo-sop.pptx','demo-sop.xlsx','utf8-sop.txt','utf16-sop.md','oversize.txt','unsupported.rtf'].map(name=>join(fixture,name)));
 }else{
 const [picker]=await Promise.all([page.waitForEvent('filechooser'),page.locator('#pick-folder').click()]);
 assert.equal(await picker.element().getAttribute('id'),'folder-files');
 await picker.setFiles(folder);
 }
 const card=ext=>page.locator('.card[data-card^="'+ext+'-"]');
 for(const kind of ['pdf','docx','pptx','xlsx','txt','md'])await card(kind).waitFor();
 assert.equal(await page.locator('.card').count(),8);
 if(mobile){
   assert.match(await page.locator('#picker-status').textContent(),/已找到 8 份/);
   assert.ok((await page.evaluate(()=>window.scanMessages)).some(text=>/正在讀取/.test(text)),'Expected visible progress before file reads complete');
 }
 if(!mobile){
 phase='expand nested folder tree and select leaf';
 for(const label of ['設備商','機型'])await page.getByRole('button',{name:'展開 '+label,exact:true}).click();
 const leaf=page.locator('#folder-tree').getByRole('button',{name:'腔室',exact:true});
 await leaf.click();
 assert.equal(await leaf.getAttribute('aria-current'),'true');
 assert.equal(await page.locator('.card').count(),8);
 }
 phase='preview four local documents and retain all tabs';
 for(const [ext,expected] of Object.entries({pdf:null,docx:'步驟一：確認腔室已冷卻。',pptx:'腔室保養：確認安全狀態',xlsx:'合格數量',txt:literal,md:'繁中維修紀錄'})){
   await card(ext).locator('button.open').click();
   if(expected)await page.getByText(expected,{exact:true}).waitFor();
   else{
     const first=page.locator('.pdf-viewer[data-rendered-page="1"] canvas');
     await first.waitFor();const rendered=await first.evaluate(canvas=>canvas.toDataURL());
     await page.getByRole('button',{name:'上一頁',exact:true}).isDisabled().then(value=>assert.equal(value,true));
     await page.getByRole('button',{name:'下一頁',exact:true}).click();
     await page.locator('.pdf-viewer[data-rendered-page="2"]').waitFor();
     await page.getByRole('spinbutton',{name:'PDF 頁碼'}).fill('3');
     await page.getByRole('spinbutton',{name:'PDF 頁碼'}).press('Enter');
     const last=page.locator('.pdf-viewer[data-rendered-page="3"] canvas');
     await last.waitFor();
     assert.notEqual(await last.evaluate(canvas=>canvas.toDataURL()),rendered,'Expected output pixels to change across actual pages');
     assert.equal(await page.getByRole('button',{name:'下一頁',exact:true}).isDisabled(),true);
     assert.match(await page.getByRole('link',{name:'另開 PDF ↗'}).getAttribute('href'),/^blob:/,'the actual original PDF remains a local Blob');
   }
   await page.locator('#minimize').click();
 }
 assert.equal(await page.locator('.dock-tab').count(),6);
 await page.locator('.tab-open').filter({hasText:'PDF'}).click();
 await page.locator('.pdf-viewer[data-rendered-page="3"]').waitFor();
 phase='verify only viewer assets were needed before requesting translation';
 assert.deepEqual(requests.slice(baseline.length).sort(),pdfAssets.map(file=>prefix+file).sort(), 'Only pinned SOP-origin viewer assets may load after selection');
 phase='two workspaces retain the same open SOP page and pass only a local PDF Blob';
 await page.getByRole('button',{name:'翻譯翻譯',exact:true}).click();
 await page.frameLocator('iframe.translation-app').getByRole('heading',{name:'翻譯工具測試'}).waitFor();
 await page.getByRole('button',{name:'SOP 檔案庫',exact:true}).click();
 await page.getByRole('button',{name:'翻成中文',exact:true}).click();
 await page.locator('.pdf-viewer[data-translated-page="3"] img').waitFor();
 await page.getByText('中文草稿：本頁仍有至少 2 段英文。 檔案庫快捷翻譯不連網查詞。',{exact:true}).waitFor();
 await page.getByRole('button',{name:'看原文',exact:true}).click();
 await page.locator('.pdf-viewer[data-rendered-page="3"] canvas').waitFor();
 await page.getByRole('button',{name:'翻成中文',exact:true}).click();
 await page.getByRole('button',{name:'上一頁',exact:true}).click();
 await page.locator('.pdf-viewer[data-translated-page="2"] img').waitFor();
 assert.deepEqual(requests.filter(path=>path.startsWith(translator)).sort(),[translator,translator+'sop-pdf.html'].sort());
 await page.locator('#minimize').click();
 phase='list unsupported documents and large text without reading their contents';
 for(const [name,msg] of [['unsupported',/目前不能在網頁內預覽/],['oversize',/2 MiB/]]){
   await page.locator('.card').filter({hasText:name}).locator('button.open').click();
   await page.getByText(msg).last().waitFor();await page.locator('#minimize').click();
 }
 phase='structured text renders as literal text';
 await page.locator('#single-files').setInputFiles({name:'settings.yaml',mimeType:'text/yaml',buffer:Buffer.from('enabled: true\n項目: 點檢')});
 await card('yaml').locator('button.open').click();
 assert.equal(await page.locator('.document-panel:not([hidden]) .literal-text').textContent(),'enabled: true\n項目: 點檢');
 phase='Windows CP950 is opt-in only; truncated Big5 remains unreadable';
 await page.locator('#minimize').click();
 for(const [name,valid] of [['legacy-win',true],['broken-big5',false]]){
   const encoded=spawnSync(process.env.PYTHON||'python3',['-c','import sys;sys.stdout.buffer.write("步驟：確認腔室已冷卻。".encode("cp950"))']).stdout;
   await page.locator('#single-files').setInputFiles({name:name+'.txt',mimeType:'text/plain',buffer:valid?encoded:Buffer.from([0x81])});
   await card('txt').locator('button.open').click();
   const visible=page.locator('.document-panel:not([hidden])');
   const retry=visible.getByRole('button',{name:'以 Big5／CP950 重新讀取'});
   await retry.waitFor();
   assert.equal(await visible.locator('.literal-text').count(),0);
   await retry.click();
   if(valid)await visible.getByText('步驟：確認腔室已冷卻。',{exact:true}).waitFor();
   else{await visible.getByText(/Big5.*無法解碼/).waitFor();assert.equal(await visible.locator('.literal-text').count(),0);}
   await page.locator('#minimize').click();
 }
 phase='verify no external traffic or document requests';
 assert.deepEqual(browserErrors,[]);
 assert.deepEqual(unexpected,[]);

 console.log('PASS: exact Pages artifact under /sop-browser/, '+(mobile?'iPhone WebKit simulation: guidance, cancel, multiple files and scan feedback':'Chrome directory input and folder tree')+', six retained previews, strict text and opt-in Big5, no HTTP file/API traffic.');
}catch(error){
 console.error('Failed step / case: '+phase+'; expected the behavior in the assertion, actual: '+error.message);
 throw error;
}finally{
 if(browser)await browser.close();
 if(server?.listening)await new Promise(resolve=>server.close(resolve));
 await rm(tmp,{recursive:true,force:true});
}
