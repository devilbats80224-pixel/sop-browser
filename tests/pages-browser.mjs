import {sourceReaderAssets} from './local-reader-assets.mjs';
import {revealOfficeItem} from './office-reader-scroll.mjs';
import assert from 'node:assert/strict';
import {readingLayout} from './layout-acceptance.mjs';
import {assertReadableDocumentText} from './document-reader-contrast.mjs';
import {pdfTool,closePdfTools} from './pdf-toolbar-control.mjs';
import {createServer} from 'node:http';
import {readFile,rm,writeFile} from 'node:fs/promises';
import {makeScratch,useScratch} from './test-scratch.mjs';
import {resolve,join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {once} from 'node:events';
import {chromium,webkit,devices,_android} from 'playwright';

const prefix='/sop-browser/';
const ios=process.argv.includes('--webkit');
const avd=process.argv.includes('--android-avd');
const android=avd||process.argv.includes('--android-profile');
const mobile=ios||android;
const roiWidth=Number(process.argv.find(x=>x.startsWith('--roi-width='))?.split('=')[1]??0);
const output=resolve(process.argv.slice(2).find(x=>!x.startsWith('--'))||'pages-output');
const scratch=await makeScratch('sop-pages-');
const tmp=useScratch(scratch);
const folder=join(tmp,'測試資料夾');
const fixture=join(folder,'設備商','機型','腔室');
const literal='繁體中文 <img src="https://example.invalid/sop-preview-must-not-fetch.png">';
const assets=new Map([['','text/html'],['index.html','text/html'],['app.js','text/javascript'],['local-reader.js','text/javascript'],['style.css','text/css'],['manifest.webmanifest','application/manifest+json'],...['icon-180.png','icon-192.png','icon-512.png'].map(n=>[n,'image/png'])]);
const pdfAssets=['mobile-pdf.mjs','pdf.min.mjs','pdf.worker.min.mjs'];
for(const name of [...pdfAssets,...sourceReaderAssets])assets.set(name,'text/javascript');
// Only exact current package manifest assets may be loaded by the local
// reader; malformed RTF is an actual failed reading, not an unsupported list item.
const packaged=JSON.parse(await readFile(join(output,'build.json')));
for(const n of Object.keys(packaged.sha256).filter(n=>n.startsWith('office-runtime/')))assets.set(n,n.endsWith('.html')?'text/html':n.endsWith('.css')?'text/css':n.endsWith('.wasm')?'application/wasm':'text/javascript');

const unexpected=[],browserErrors=[],requests=[];
let holdTranslationResponse=false;
const translator='/offline-manual-translator/';
const childFixtures=new Map([
 [translator,'<!doctype html><title>Translation workspace fixture</title><main><h1>翻譯工具測試</h1><input type=file></main>'],
 [translator+'sop-pdf.html',`<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; connect-src 'none'"><script>
  addEventListener('message',async e=>{
   if(e.source!==parent||e.origin!==location.origin||e.data.type!=='sop:open-pdf:v1'||e.data.file instanceof File||
      await e.data.file.slice(0,5).text()!=='%PDF-')throw Error('Expected anonymous, browser-only PDF bytes');
   const port=e.ports[0];
   const render=page=>{const canvas=document.createElement('canvas');canvas.width=595;canvas.height=842;
    const ctx=canvas.getContext('2d');ctx.fillStyle='#04765'+page;ctx.fillRect(0,0,595,842);
    canvas.toBlob(blob=>port.postMessage({type:'sop:preview:v1',page,blob,note:page===3?'第 3 頁至少 2 段保留英文':''}));};
   const reply=page=>{
    document.documentElement.dataset.bridgeRequest=String(page);
    if(!globalThis.__holdReply)render(page);
   };
   globalThis.sendFixturePreview=render;
   globalThis.sendMalformedPreview=page=>port.postMessage({type:'sop:preview:v1',page,blob:new Blob(['broken synthetic PNG'],{type:'image/png'})});
   port.onmessage=({data})=>{if(data.type==='sop:page:v1'){const root=document.documentElement;root.dataset.requests=(root.dataset.requests??'')+data.page;reply(data.page);}};
   port.postMessage({type:'sop:ready:v1',nonce:e.data.nonce});
  });
 </script>`]
]);
const fullBridgePath=translator+'sop-full.html';
const roiFrames=()=>requests.filter(r=>r===fullBridgePath).length;
let roiLegacy=false,roiLargeSent=false;
const runLargeNativePng=!mobile&&!roiWidth;
childFixtures.set(fullBridgePath,`<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; connect-src 'none'"><script>
 const nonce='a'.repeat(32),legacy=globalThis.oldPeer;
 parent.postMessage({type:'sop:full-ready:v1',nonce,...(legacy?{}:{pageFocus:'whole-page-focus:v1'})},location.origin);
 window.addEventListener('message',async e=>{
  document.documentElement.dataset.opened='yes';
  if(e.source!==parent||e.origin!==location.origin||e.data.nonce!==nonce||e.data.mode!=='page-focus'||
    ![1,2,3].includes(e.data.page)||Object.keys(e.data).sort().join()!=='file,id,mode,nonce,page,type'||
    !(e.data.file instanceof File)||await e.data.file.slice(0,5).text()!=='%PDF-')throw Error('Expected authenticated single original page; no ROI or batch fields');
  const {id,page}=e.data,port=e.ports[0];
  const c=document.createElement('canvas'),large=globalThis.largeSource===true;c.width=595*(large?5:1);c.height=842*(large?5:1);
  const x=c.getContext('2d');if(large){const im=x.createImageData(c.width,c.height);let seed=123456789;
   for(let i=0;i<im.data.length;i+=4){seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;im.data[i]=seed&255;im.data[i+1]=(seed>>>8)&255;im.data[i+2]=(seed>>>16)&255;im.data[i+3]=255;}x.putImageData(im,0,0);
  }else{x.fillStyle='#ff0000';x.fillRect(0,0,c.width,c.height);}
  c.toBlob(blob=>{
   document.documentElement.dataset.previewBytes=String(blob.size);
   const packet={type:'sop:page-focus:v1',id,page,phase:'preview',blob,incomplete:false};
   document.documentElement.dataset.received='1';
   port.postMessage({...packet,id:'mismatch'});port.postMessage({...packet,page:page+1});
   port.postMessage({type:'sop:page-focus:v1',id,page,phase:'render'});
   globalThis.releaseVerifiedTile=()=>port.postMessage(packet);
  });
 });
</script>`);
let server,browser,context,device,reverse,phase='load built Pages files';
scratch.prepare(()=>browser?.close(),
   async()=>{
    try{if(device)try{await context?.close();}finally{await device.close();}}
    finally{if(reverse)reverse.adb('reverse','--remove',reverse.port);}
   },
   async()=>{if(server?.listening){server.closeAllConnections();await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));}});
try{
 const gen=spawnSync(process.env.PYTHON||'python3',['tests/make_demo.py',join(folder,'設備商','機型','腔室')],{encoding:'utf8'});
 assert.equal(gen.status,0,gen.stderr);
 await writeFile(join(fixture,'utf8-sop-5500-txz-腔室清潔.txt'),Buffer.concat([Buffer.from([0xef,0xbb,0xbf]),Buffer.from(literal+'\n'+Array.from({length:48},(_,i)=>'點檢記錄 '+(i+1)).join('\n')+'\n純文字末尾：檢查完成')]));
 await writeFile(join(fixture,'utf16-sop.md'),Buffer.concat([Buffer.from([0xff,0xfe]),Buffer.from('繁中維修紀錄','utf16le')]));
 await writeFile(join(fixture,'oversize.txt'),Buffer.from(("A".repeat(80)+"\n").repeat(26000)+"LARGE TEXT END"));
 await writeFile(join(fixture,'unsupported.rtf'),'{not a supported preview}');
 await readFile(join(output,'index.html'));
 server=createServer(async(req,res)=>{
   const path=new URL(req.url,'http://127.0.0.1').pathname;
   if(req.method==='GET'&&childFixtures.has(path)){
     requests.push(path);
     let markup=childFixtures.get(path);
     if(path===fullBridgePath&&!roiLegacy&&runLargeNativePng&&!roiLargeSent){roiLargeSent=true;markup=markup.replace('<script>','<script>globalThis.largeSource=true;');}
     return res.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-store'})
      .end(path===fullBridgePath&&roiLegacy?markup.replace('<script>','<script>globalThis.oldPeer=true;'):
       path.endsWith('/sop-pdf.html')&&holdTranslationResponse?
       markup.replace('<script>','<script>globalThis.__holdReply=true;'):markup);
   }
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
 if(avd){
   phase='Android Emulator ADB and system Chrome';
   const candidates=(await _android.devices()).filter(d=>d.serial().startsWith('emulator-'));
   assert.equal(candidates.length,1,'Expected one disposable Android Emulator; physical devices are not eligible');
   device=candidates[0];
   const adb=(...args)=>spawnSync('adb',['-s',device.serial(),...args],{encoding:'utf8'});
   const port='tcp:'+server.address().port;
   const bind=adb('reverse',port,port);
   assert.equal(bind.status,0,bind.stderr);
   reverse={adb,port};
   const chrome=adb('shell','dumpsys','package','com.android.chrome').stdout;
   const version=chrome.match(/versionName=(\d+[^\s]*)/u)?.[1];
   assert.ok(Number(version?.split('.')[0])>=105,'Expected actual Chrome for Android 105 or newer in the AVD; no desktop fallback');
   console.log('Android system='+adb('shell','getprop','ro.build.version.sdk').stdout.trim()+' Chrome='+version);
   device.setDefaultTimeout(30000);
   context=await device.launchBrowser({serviceWorkers:'block',args:['--no-first-run','--no-default-browser-check','--disable-fre']});
 }else{
   browser=await (ios?webkit:chromium).launch(!ios&&process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{});
   context=await browser.newContext({... (ios?devices['iPhone 13']:android?devices['Pixel 7']:{viewport:{width:1440,height:650}}),...(roiWidth?{viewport:{width:roiWidth,height:740}}:{}),serviceWorkers:'block'});
 }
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
 assert.ok(await page.locator('#pick-files').isVisible());assert.equal(await page.locator('#refresh').isVisible(),false);assert.equal(await page.locator('#folder-more').count(),0);assert.ok(await page.locator('#query').evaluate(e=>e.compareDocumentPosition(document.querySelector('#sop-storage')) & Node.DOCUMENT_POSITION_FOLLOWING));
 assert.equal(await page.locator('link[rel="apple-touch-icon"]').getAttribute('href'),'./icon-180.png');
 assert.equal(await page.locator('link[rel="icon"]').getAttribute('href'),'./icon-192.png');
 assert.equal(await page.locator('link[rel="manifest"]').getAttribute('href'),'./manifest.webmanifest');
 for(const asset of ['icon-180.png','icon-192.png','icon-512.png','manifest.webmanifest']){
  const response=await page.request.get(address+prefix+asset);assert.equal(response.status(),200);assert.deepEqual(await response.body(),await readFile(join(output,asset)));
 }

 assert.equal(await page.locator('.card').count(),0);
 assert.deepEqual(unexpected,[]);
 phase='SOP app storage manager is scoped to this project';
 await page.evaluate(()=>{
   localStorage.setItem('sop-recent','["historical"]');
   localStorage.setItem('sop-favorites','["favorite"]');
   localStorage.setItem('sop-future-unlisted','keep');
   localStorage.setItem('translator-shared-origin-sentinel','keep');
 });
 // The hosted mobile WebKit runner can still be settling initial fonts
 // and geometry when the first folder control becomes reachable.
 await page.evaluate(()=>document.fonts?.ready.then(()=>undefined));
 const storageToggle=page.locator('#sop-storage > summary');
 assert.equal(await storageToggle.textContent(),'設定');
 assert.equal(await page.locator('#sop-storage-clear').isDisabled(),true);assert.equal(await page.locator('[name="sop-clear"]:checked').count(),0);
 assert.match(await page.locator('#sop-storage-summary').textContent(),/本機儲存 約 .*預覽持久快取 0 B.*非記憶體 RAM/);
 try{await storageToggle.click();}
 catch(error){
  console.error('Expected the SOP storage summary to be clickable; actual layout '+JSON.stringify(await storageToggle.evaluate(el=>{
   const r=el.getBoundingClientRect();
   const css=getComputedStyle(el);
   return {width:r.width,height:r.height,top:r.top,display:css.display,visibility:css.visibility,viewportHeight:innerHeight};
  }).catch(()=>null)));
  throw error;
 }
 await page.locator('#sop-storage[open]').waitFor();
 assert.equal(await page.locator('#sop-storage-cache').count(),0,'No non-actionable cache filler');
 assert.equal(await page.locator('#sop-storage-origin').count(),0,'No technical storage origin');
 assert.match(await page.locator('#sop-storage-indexeddb').textContent(),/無法記住資料夾存取授權/);
 await page.locator('[data-storage-amount="recent"]').filter({hasText:'1 筆 · 約 24 B'}).waitFor();
 await page.locator('[data-storage-clear="recent"]').check();await page.locator('#sop-storage-clear').click();
 assert.match(await page.locator('#sop-storage-affected').textContent(),/將清除 1 筆/);
 assert.match(await page.locator('#sop-storage-warning').textContent(),/不會清除收藏/);
 assert.equal(await page.evaluate(()=>localStorage.getItem('sop-recent')),'["historical"]','No deletion before confirmation');
 await page.getByRole('button',{name:'取消清除'}).click();
 assert.equal(await page.evaluate(()=>localStorage.getItem('sop-recent')),'["historical"]');
 await page.locator('[data-storage-clear="recent"]').check();await page.locator('#sop-storage-clear').click();
 await page.getByRole('button',{name:'確認清除開啟紀錄'}).click();
 assert.deepEqual(await page.evaluate(()=>['sop-recent','sop-favorites','sop-future-unlisted','translator-shared-origin-sentinel'].map(k=>localStorage.getItem(k))),[null,'["favorite"]','keep','keep']);
 assert.match(await page.locator('[data-storage-amount="recent"]').textContent(),/0 筆/);
 await page.locator('[data-storage-clear="favorites"]').check();await page.locator('#sop-storage-clear').click();
 assert.match(await page.locator('#sop-storage-warning').textContent(),/不會清除最近開啟/);
 await page.evaluate(()=>localStorage.setItem('sop-favorites','["favorite","fresh"]'));
 await page.getByRole('button',{name:'確認清除我的收藏'}).click();
 assert.match(await page.locator('#sop-storage-result').textContent(),/清單已更新，尚未清除/);
 assert.equal(await page.evaluate(()=>localStorage.getItem('sop-favorites')),'["favorite","fresh"]');
 await page.locator('[data-storage-clear="favorites"]').check();await page.locator('#sop-storage-clear').click();
 assert.match(await page.locator('#sop-storage-affected').textContent(),/將清除 2 筆/);
 await page.getByRole('button',{name:'確認清除我的收藏'}).click();
 assert.deepEqual(await page.evaluate(()=>['sop-favorites','sop-future-unlisted','translator-shared-origin-sentinel'].map(k=>localStorage.getItem(k))),[null,'keep','keep']);
 assert.ok(await page.locator('#sop-storage').evaluate(e=>e.scrollWidth<=e.clientWidth),'Storage panel does not overflow mobile layout');
 await storageToggle.click();
 assert.deepEqual(unexpected,[]);assert.deepEqual(browserErrors,[]);
 if(process.argv.includes('--storage-only')){
   console.log('SOP storage regression passed.');
 }else{
 const baseline=requests.slice();
 phase='choose a real directory through Chrome file input';
 if(mobile){
   phase='Mobile file picker cancel and explicit multi-file fallback';
   if(ios)await page.getByText(/進入資料夾.*打開/).waitFor();
   if(android)assert.match(await page.evaluate(()=>navigator.userAgent),/Android/u);
   await page.locator('#folder-files').dispatchEvent('cancel');
   assert.match(await page.locator('#picker-status').textContent(),/沒有選取/);
   assert.equal(await page.locator('#pick-files').isVisible(),true);
   const [picker]=await Promise.all([page.waitForEvent('filechooser'),page.locator('#pick-files').click()]);
   assert.equal(await picker.element().getAttribute('id'),'single-files');
   await page.evaluate(()=>{const status=document.querySelector('#picker-status');window.scanMessages=[];new MutationObserver(()=>window.scanMessages.push(status.textContent)).observe(status,{childList:true});});
   const names=['demo-sop.pdf','demo-sop.docx','demo-sop.pptx','demo-sop.xlsx','utf8-sop-5500-txz-腔室清潔.txt','utf16-sop.md','oversize.txt','unsupported.rtf'];
   // Files live on the CI host, not in Android's filesystem.
   await picker.setFiles(avd?await Promise.all(names.map(async name=>({name,mimeType:'application/octet-stream',buffer:await readFile(join(fixture,name))}))):names.map(name=>join(fixture,name)));
 }else{
 const [picker]=await Promise.all([page.waitForEvent('filechooser'),page.locator('#pick-folder').click()]);
 assert.equal(await picker.element().getAttribute('id'),'folder-files');
 await picker.setFiles(folder);
 }
 const card=ext=>page.locator('.card[data-card^="'+ext+'-"]');
 const initialCard=ext=>ext==='txt'?card(ext).filter({has:page.getByRole('button',{name:'預覽 utf8-sop-5500-txz-腔室清潔',exact:true})}):card(ext);
 for(const kind of ['pdf','docx','pptx','xlsx','txt','md'])await initialCard(kind).waitFor();
 await card('txt').filter({has:page.getByRole('button',{name:'預覽 oversize',exact:true})}).waitFor();
 assert.equal(await page.locator('.card').count(),8);
 assert.equal(await page.locator('#refresh').isVisible(),false,'Fallback cannot rescan files without reselecting');assert.equal(await page.locator('#open-current-folder').count(),0);
 assert.match(await page.locator('#folder-location-help').textContent(),ios?/手機網頁無法取得完整路徑；可記住檔案 App 的所在位置/:/不是完整磁碟路徑.*無法指定系統選取視窗/);
 if(!mobile){
   assert.match(await page.locator('#folder-state').textContent(),/目前本機根資料夾：測試資料夾/);
   assert.match(await page.locator('#scope-path').textContent(),/測試資料夾/);
 }
 if(mobile){
   assert.equal(await page.locator('#picker-status').textContent(),'已讀取 8 份本機文件。','All eight source-supported files are now ready for reading, not metadata-only');
   assert.ok((await page.evaluate(()=>window.scanMessages)).some(text=>/正在讀取/.test(text)),'Expected visible progress before file reads complete');
 }
 phase='related search matches normalized partial names and bilingual folder labels without opening a document';
 const query=page.locator('#query');
 await query.fill('ＵＴＦ８ cham');
 assert.equal(await page.locator('.card').count(),1,'Expected UTF8 partial spelling plus chamber alias to find only the TXT');
 assert.match(await page.locator('.card').textContent(),/utf8-sop/u);
 await query.fill('chamb');
 assert.equal(await page.locator('.card').count(),mobile?1:8,'Expected chamber prefix to match a 腔室 label in a filename or folder');
 await query.fill('5500txz 清洗');
 assert.equal(await page.locator('.card').count(),1,'Expected hyphen-independent model plus Chinese cleaning alias');
 await query.fill('腔體清洗');
 assert.equal(await page.locator('.card').count(),1,'Compound Chinese searches match related terminology, not unrelated documents');
 await query.fill('chamb not-a-real-model');
 assert.equal(await page.locator('.card').count(),0,'Every typed term must match, including unknown models');
 await query.clear();
 if(!mobile){
 phase='central library groups actual child folders with expandable model and chamber headings';
 const tree=page.locator('#folder-tree');
 await tree.getByRole('button',{name:'設備商',exact:true}).click();
 assert.equal(await page.locator('#list-title').textContent(),'設備商');
 const model=page.locator('details.file-group[data-folder="設備商/機型"]');
 const chamber=model.locator('details.file-group[data-folder="設備商/機型/腔室"]');
 await model.locator(':scope > summary').waitFor();
 assert.match(await model.locator(':scope > summary').textContent(),/機型/u);
 assert.equal(await chamber.locator('.card:visible').count(),8);
 await model.locator(':scope > summary').click();
 assert.equal(await chamber.locator('.card:visible').count(),0,'Collapsing the model hides all its descendants');
 await model.locator(':scope > summary').click();
 assert.equal(await chamber.locator('.card:visible').count(),8);
 await chamber.locator(':scope > summary').click();
 assert.equal(await chamber.locator('.card:visible').count(),0,'The next-level chamber can collapse independently');
 await chamber.locator(':scope > summary').click();
 await tree.getByRole('button',{name:'展開 機型',exact:true}).click();
 const leaf=tree.getByRole('button',{name:'腔室',exact:true});
 await leaf.click();
 assert.equal(await leaf.getAttribute('aria-current'),'true');
 assert.equal(await page.locator('#list-title').textContent(),'腔室');
 assert.equal(await page.locator('.card').count(),8);
 await page.getByRole('navigation',{name:'目前資料夾路徑'}).getByRole('button',{name:'設備商',exact:true}).click();
 await page.locator('#query').fill('utf8-sop');
 assert.equal(await chamber.locator('.card').count(),1);
 assert.equal(await page.locator('.card').count(),1);
 await page.locator('#query').clear();
 await leaf.click();
 assert.equal(await page.locator('.card').count(),8);
 }
 const requireFullPage = async view=>{
   const b=await view.evaluate(el=>{
     const page=el.getBoundingClientRect();
     const panel=el.closest('#preview').getBoundingClientRect();
     const dock=document.querySelector('#dock').getBoundingClientRect();
     return {top:page.top,bottom:page.bottom,left:page.left,right:page.right,
       height:page.height,viewLeft:panel.left,viewRight:panel.right,viewBottom:Math.min(panel.bottom,dock.top||Infinity)};
   });
   assert.ok(b.height>100&&b.bottom<=b.viewBottom+1&&b.left>=b.viewLeft-1&&b.right<=b.viewRight+1,
     'The complete PDF page must fit inside the visible panel: '+JSON.stringify(b));
 };
 phase='preview four local documents and retain all tabs';
 for(const [ext,expected] of Object.entries({pdf:null,docx:'步驟一：確認腔室已冷卻。',pptx:'腔室保養：確認安全狀態',xlsx:'合格數量',txt:literal,md:'繁中維修紀錄'})){
   phase='open '+ext+' after prior documents were minimized';
   const open=initialCard(ext).locator('button.open');
   await open.click();
   const panelWidth=await page.locator('#preview').evaluate(panel=>({
     viewport:document.querySelector('#shell').getBoundingClientRect().width,
     preview:panel.getBoundingClientRect().width
   }));
   assert.ok(panelWidth.preview>=panelWidth.viewport*.88,'Opening any format should use the large workspace preview: '+JSON.stringify(panelWidth));
   if(!expected){
     await page.locator('.pdf-viewer[data-rendered-page="1"]').waitFor();
     const reading=await page.locator('.pdf-stage').evaluate(el=>({pane:el.clientHeight,screen:innerHeight}));
     assert.ok(reading.pane>=reading.screen*.79,'PDF view should fill almost the whole screen: '+JSON.stringify(reading));
     assert.equal(await page.locator('#workspace-bar').isVisible(),false,'Library navigation must not occupy the reader viewport');
     assert.equal(await page.locator('#dock').isVisible(),false,'Dock returns only when the reader is minimized');
     console.log('COMPACT_READER_GEOMETRY '+JSON.stringify(reading));
   }
   if(mobile){
     const layout=await page.evaluate(()=>{
       const library=document.querySelector('#library').getBoundingClientRect();
       const dock=document.querySelector('#dock').getBoundingClientRect();
       return {libraryBottom:library.bottom,dockTop:dock.top,dockHeight:dock.height};
     });
     assert.equal(layout.dockHeight,0,'The dock should not steal vertical space while reading');
   }
   if(expected){
     const content=page.getByText(expected,{exact:ext!=='txt'});
     await content.waitFor();
     const nativeText=await assertReadableDocumentText(content,ext+' original text');
     console.log('READABLE_LOCAL_DOCUMENT '+JSON.stringify({ext,...nativeText}));
     await content.click();
     assert.equal(await page.locator('#preview').isVisible(),true,'Clicking on document content must not minimize');
     const active=page.locator('.document-panel:not([hidden])');
     const geometry=await page.locator('.preview-head').evaluate(head=>{
       const box=e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};};
       const body=document.querySelector('.document-panel:not([hidden]) .document-reader'),root=document.documentElement;
       return {toolbar:box(head),body:box(body),controls:[...head.querySelectorAll('button,input,a,summary')].filter(x=>!x.closest('.office-overflow-actions')).map(box).filter(x=>x.width&&x.height),viewport:{x:0,y:0,width:root.clientWidth,height:root.clientHeight},scrollWidth:root.scrollWidth};
     });
     const layout=readingLayout(geometry);assert.ok(layout.ok,ext+' uses a single unobstructed toolbar and readable document area: '+JSON.stringify({geometry,layout}));
     assert.equal(await page.locator('#zoom-value').inputValue(),'100',ext+' default scale');
     assert.equal(await page.getByRole('button',{name:'框選翻譯',exact:true}).count(),0,'Region translation remains PDF-only');
     if(ext==='docx'){
      await revealOfficeItem(page,active,active.locator('.document-reader'),active.getByText('文件末尾：復歸點檢已完成。',{exact:true}));
      assert.ok(await active.locator('.document-reader').evaluate(el=>el.scrollTop>0),'Word end must be reachable by scrolling');
      const reader=active.locator('.document-reader');
      if(mobile){
        await page.locator('#office-overflow summary').click();
        const fit=page.locator('#office-overflow-actions').getByRole('button',{name:'適合整頁'});
        await fit.click();
        assert.equal(await page.locator('#office-overflow').getAttribute('open'),null);
      }
      await page.locator('#zoom-in').click();
      const retained=await reader.evaluate(el=>{el.scrollTop=el.scrollHeight;return el.scrollTop;});
      const zoom=await page.locator('#zoom-value').inputValue();
      await page.locator('#minimize').click();
      await open.click();
      assert.equal(await reader.evaluate(el=>el.scrollTop),retained,'Reopening Word retains the scroll position');
      assert.equal(await page.locator('#zoom-value').inputValue(),zoom,'Reopening Word retains zoom');
      await page.locator('#zoom-value').fill('100');
      await page.locator('#zoom-value').press('Enter');
     }else if(ext==='pptx'){
      await revealOfficeItem(page,active,active.locator('.document-reader'),active.getByText('第三張：復歸前確認',{exact:true}));
      assert.equal(await active.locator('.slide').count(),3);
     }else if(ext==='xlsx'){
      await active.getByRole('button',{name:'換件記錄',exact:true}).click();
      await revealOfficeItem(page,active,active.locator('.document-reader'),active.getByText('換件記錄第 36 筆',{exact:true}));
      assert.ok(await active.locator('.document-reader').evaluate(el=>el.scrollTop>0),'Last row of the second sheet must be reachable');
      await active.getByRole('button',{name:'點檢表',exact:true}).click();
     }else if(ext==='txt'){
      const long=await active.locator('pre').textContent();
      assert.ok(long.endsWith('純文字末尾：檢查完成'));
      assert.ok(await active.locator('.document-reader').evaluate(el=>{el.scrollTop=el.scrollHeight;return el.scrollTop>0;}));
     }
   }else{
     const first=page.locator('.pdf-viewer[data-rendered-page="1"] .pdf-paper[data-page="1"] canvas');
     await first.waitFor();
     assert.equal(await page.getByRole('slider',{name:'原文與中文草稿對照'}).count(),0,'The original-only surface has no compare slider');
     assert.equal(await page.locator('.pdf-paper').count(),3,'Open the complete PDF as one continuous scroll surface');
     const toolbar=await page.locator('.preview-head').evaluate(head=>{
       const box=e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};},stage=document.querySelector('.document-panel:not([hidden]) .pdf-stage'),root=document.documentElement;
       return {toolbar:box(head),body:box(stage),controls:[...head.querySelectorAll('button,input,a,summary')].map(box).filter(x=>x.width&&x.height),viewport:{x:0,y:0,width:root.clientWidth,height:root.clientHeight},scrollWidth:root.scrollWidth};
     });
     const layout=readingLayout(toolbar);assert.ok(layout.ok,'Original PDF and direct tools must remain visible and unobstructed: '+JSON.stringify({toolbar,layout}));
     const compact=await page.evaluate(()=>matchMedia('(max-width: 720px)').matches);
     const directRegion=page.locator('.reader-region-action');
     assert.equal(await directRegion.isVisible(),!compact,'Only desktop should have direct rectangle translation in the toolbar');
     assert.ok(await (await pdfTool(page,'button','框選翻譯')).isVisible(),'Rectangle translation must be discoverable in the mobile PDF drawer');
     await closePdfTools(page);
     assert.equal(await (await pdfTool(page,'button','上一頁')).isDisabled(),true);
     await closePdfTools(page);
     await first.click({position:{x:20,y:20}});
     assert.equal(await page.locator('#preview').isVisible(),true,'Clicking on paper must not minimize');
     await page.locator('.pdf-stage').evaluate(stage=>{stage.scrollTop=stage.querySelector('[data-page="2"]').offsetTop;});
     await page.locator('.pdf-viewer[data-rendered-page="2"]').waitFor();
     assert.equal(await page.getByRole('spinbutton',{name:'PDF 頁碼'}).inputValue(),'2','Scrolling changes the active page without using the toolbar');
     await (await pdfTool(page,'button','適合整頁')).click();
     await page.getByRole('spinbutton',{name:'PDF 頁碼'}).fill('3');
     await page.getByRole('spinbutton',{name:'PDF 頁碼'}).press('Enter');
     const last=page.locator('.pdf-viewer[data-rendered-page="3"] .pdf-paper[data-page="3"] canvas');
     await last.waitFor();await requireFullPage(last);
     assert.equal(await page.getByRole('spinbutton',{name:'PDF 頁碼'}).inputValue(),'3','The user-selected page is active');assert.ok(await last.isVisible()&&await last.evaluate(c=>c.width>0&&c.height>0&&c.closest('.pdf-paper')?.dataset.page==='3'),'The actual rendered page-3 surface is visible, rather than a stale page surface');
     const lastNext=await pdfTool(page,'button','下一頁');
     // The mobile drawer rebuilds its proxy on the asynchronous details toggle.
     await page.getByRole('button',{name:'下一頁',exact:true,disabled:true}).waitFor();
     assert.equal(await lastNext.isDisabled(),true);
     assert.match(await (await pdfTool(page,'link','另開 PDF ↗')).getAttribute('href'),/^blob:/,'the actual original PDF remains a local Blob');
     await closePdfTools(page);
   }
   if(expected){
     const scale=page.getByRole('spinbutton',{name:'縮放比例'});
     await page.getByRole('button',{name:'提高縮放倍率'}).click();
     assert.equal(await scale.inputValue(),'125');
     assert.equal(await page.locator('.document-panel:not([hidden]) .office-content').evaluate(el=>getComputedStyle(el).zoom),'1.25');
   }
   const gutter=page.locator(expected?'.document-panel:not([hidden]) .document-reader':'.pdf-stage');
   await gutter.click({position:{x:5,y:35}});

   await page.locator('#preview').waitFor({state:'hidden'});
   assert.equal(await page.locator('#workspace-bar').isVisible(),true,'Library navigation returns after clicking the dark margin');
   assert.equal(await page.locator('#dock').isVisible(),true,'The minimized file is reachable by its dock button');
   await page.locator('.dock-tab .tab-open').last().click();
   if(expected){
    await page.getByText(expected,{exact:ext!=='txt'}).waitFor();
    assert.equal(await page.getByRole('spinbutton',{name:'縮放比例'}).inputValue(),'125','document zoom survives minimizing');
   }else {
    await page.locator('.pdf-viewer[data-rendered-page="3"] .pdf-paper[data-page="3"] canvas').waitFor();
    assert.equal(await page.getByRole('spinbutton',{name:'PDF 頁碼'}).inputValue(),'3','closing from the dark gutter preserves the scroll position');
   }
   await page.locator('#minimize').click();
   await page.locator('#preview').waitFor({state:'hidden'});
 }
 assert.equal(await page.locator('.dock-tab').count(),6);
 await page.locator('.tab-open').filter({hasText:'PDF'}).click();
 await page.locator('.pdf-viewer[data-rendered-page="3"]').waitFor();
 phase='verify only viewer assets were needed before requesting translation';
 assert.deepEqual(requests.slice(baseline.length).sort(),[...pdfAssets,...sourceReaderAssets].map(file=>prefix+file).sort(), 'Only the exact pinned SOP-origin native viewer and integrity reader assets may load once after selection');
 phase='two workspaces retain the same open SOP page and pass only a local PDF Blob';
 await (await pdfTool(page,'button','翻譯翻譯')).click();
 await page.frameLocator('iframe.translation-app').getByRole('heading',{name:'翻譯工具測試'}).waitFor();
 await page.getByRole('button',{name:'SOP 檔案庫',exact:true}).click();
 await (await pdfTool(page,'button','翻成中文')).click();
 const translatedPage=page.locator('.pdf-viewer[data-translated-page="3"] :is(.pdf-paper[data-page="3"] img,.pdf-stage > img)');
 await translatedPage.waitFor();await translatedPage.evaluate(img=>img.decode());await requireFullPage(translatedPage);
 const scale=page.getByRole('spinbutton',{name:'縮放比例'});
 await scale.fill('200');await scale.press('Enter');
 await page.locator('.pdf-viewer[data-zoom="200"]').waitFor();
 await page.locator('.pdf-stage').dispatchEvent('wheel',{ctrlKey:true,deltaY:100});
 assert.equal(await scale.inputValue(),'175');
 const zoom=await page.locator('.pdf-stage').evaluate(stage=>{
   stage.scrollTop=stage.scrollHeight;
   return {top:stage.scrollTop,height:stage.clientHeight,scrollHeight:stage.scrollHeight};
 });
 assert.ok(zoom.top>0&&zoom.scrollHeight-zoom.height-zoom.top<=2,'Magnified page bottom must remain reachable: '+JSON.stringify(zoom));
 await (await pdfTool(page,'button','適合整頁')).click();assert.equal(await scale.inputValue(),'100');await requireFullPage(translatedPage);
 const drafts=page.locator('.pdf-rail .pdf-page-translation-image');
 await page.getByText(/已取得全冊 3 頁.*第 3 頁（至少 2 段）.*未列出的頁面不代表已驗證譯文/).waitFor({timeout:2500});
 assert.equal(await drafts.count(),3,'All translated sheets share the original continuous scroll rail');
 const wholeBridge=page.frameLocator('iframe[title="離線 PDF 翻譯引擎"]');
 assert.equal(await wholeBridge.locator('html').getAttribute('data-requests'),'312','Only one preview request per page, beginning at the current page');
 for(const i of [1,2,3]){
   const draft=drafts.nth(i-1);assert.equal(await draft.locator('..').getAttribute('data-page'),String(i));
   assert.ok(await draft.evaluate(el=>el.src.startsWith('blob:')));
 }
 phase='paired original/Chinese wipe reuses the same ready draft, keyboard and range input';
 const compare=page.getByRole('slider',{name:'原文與中文草稿對照'});
 await compare.waitFor({timeout:2500});
 assert.equal(await compare.inputValue(),'100');
 const compareStage=page.locator('.pdf-stage');
 const beforeCompare=await compareStage.evaluate(el=>[el.scrollTop,el.scrollLeft]);
 const pageBefore=await page.getByRole('spinbutton',{name:'PDF 頁碼'}).inputValue();
 const draftBefore=await translatedPage.getAttribute('src');
 await compare.press('Home');
 assert.equal(await compare.inputValue(),'0');
 assert.equal(await translatedPage.evaluate(el=>getComputedStyle(el).clipPath),'inset(0px 100% 0px 0px)');
 if(mobile){
   const rect=await compare.boundingBox();
   const point={x:rect.x+rect.width/2,y:rect.y+rect.height/2};
   // Android's CDP-attached Chrome reports hasTouch=false to Playwright even on
   // the emulator. Send the real browser touch event at CSS viewport coordinates.
   if(android){
     const touch=await context.newCDPSession(page);
     try{
       await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
       await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
     }finally{await touch.detach();}
   }else await page.touchscreen.tap(point.x,point.y);
   assert.ok(Number(await compare.inputValue())>=35&&Number(await compare.inputValue())<=65,'Native slider responds to a touch press');
 }
 await compare.fill('50');
 assert.equal(await translatedPage.evaluate(el=>getComputedStyle(el).clipPath),'inset(0px 50% 0px 0px)');
 await compare.press('End');
 assert.equal(await compare.inputValue(),'100');
 assert.equal(await translatedPage.evaluate(el=>getComputedStyle(el).clipPath),'none');
 assert.equal(await translatedPage.getAttribute('src'),draftBefore);
 assert.deepEqual(await compareStage.evaluate(el=>[el.scrollTop,el.scrollLeft]),beforeCompare);
 assert.equal(await page.getByRole('spinbutton',{name:'PDF 頁碼'}).inputValue(),pageBefore);
 assert.equal(await wholeBridge.locator('html').getAttribute('data-requests'),'312');
 const first=page.locator('.pdf-paper[data-page="1"] img');
 await page.locator('.pdf-stage').evaluate(el=>{el.scrollTop=0;});
 await page.locator('.pdf-viewer[data-translated-page="1"]').waitFor();
 const firstUrl=await first.getAttribute('src');
 await page.locator('.pdf-stage').evaluate(el=>{el.scrollTop=el.scrollHeight;});
 await page.locator('.pdf-viewer[data-translated-page="3"]').waitFor();
 const beforeSwitch=await page.locator('.pdf-stage').evaluate(el=>el.scrollTop);
 assert.equal(await wholeBridge.locator('html').getAttribute('data-requests'),'312','Scrolling never asks the worker to translate again');
 await (await pdfTool(page,'button','看原文')).click();
 assert.equal(await compare.isVisible(),false);
 await page.locator('.pdf-viewer[data-rendered-page="3"] .pdf-paper[data-page="3"] canvas').waitFor();
 assert.equal(await page.locator('.pdf-stage').evaluate(el=>el.scrollTop),beforeSwitch);
 await (await pdfTool(page,'button','翻成中文')).click();
 await (await pdfTool(page,'button','上一頁')).click();
 await page.locator('.pdf-viewer[data-translated-page="2"] .pdf-paper[data-page="2"] img').waitFor();
 assert.equal(await first.getAttribute('src'),firstUrl);
 console.log('CONTINUOUS_TRANSLATION '+JSON.stringify({pages:await drafts.count(),requests:await wholeBridge.locator('html').getAttribute('data-requests'),beforeSwitch,reused:true}));
 assert.deepEqual(requests.filter(path=>path.startsWith(translator)).sort(),[translator,translator+'sop-pdf.html'].sort());
 phase='fresh job ACK without page result: original remains readable and late right-page result still arrives';
 await (await pdfTool(page,'button','關閉這份預覽')).click();
 if(await page.locator('#preview').isVisible())await page.locator('#minimize').click();
 await card('pdf').locator('button.open').click();
 await page.locator('.pdf-viewer[data-rendered-page="1"] .pdf-paper[data-page="1"] canvas').waitFor();
 holdTranslationResponse=true;
 await page.clock.install();
 await (await pdfTool(page,'button','翻成中文')).click();
 const previewBridge=page.frameLocator('iframe[title="離線 PDF 翻譯引擎"]');
 await previewBridge.locator('[data-bridge-request="1"]').waitFor({state:'attached'});
 await page.clock.fastForward(91_000);
 await page.getByText(/還沒收到第 1 頁的翻譯預覽.*原文/u).waitFor();
 assert.equal(await compare.isDisabled(),true,'No ready current-page pair: no compare');
 await pdfTool(page,'button','重試翻譯');
 await closePdfTools(page);
 await page.locator('.pdf-viewer[data-rendered-page="1"] .pdf-paper[data-page="1"] canvas').waitFor();
 await previewBridge.locator('html').evaluate(()=>globalThis.sendFixturePreview(3));
 assert.equal(await compare.isDisabled(),true,'Wrong page cannot enable compare for the current page');
 await page.locator('.pdf-viewer[data-rendered-page="1"] .pdf-paper[data-page="1"] canvas').waitFor();
 await previewBridge.locator('html').evaluate(()=>globalThis.sendFixturePreview(1));
 await page.locator('.pdf-viewer[data-translated-page="1"] .pdf-paper[data-page="1"] img').waitFor();
 assert.equal(await compare.isEnabled(),true,'Matching rendered page activates the slider');
 assert.equal(await page.getByRole('button',{name:'重試翻譯'}).isVisible(),false);
 phase='invalid preview bytes cannot count as a translated page or erase an existing valid draft';
 await previewBridge.locator('[data-bridge-request="2"]').waitFor({state:'attached'});
 await previewBridge.locator('html').evaluate(()=>globalThis.sendMalformedPreview(2));
 await page.getByText(/第 2 頁的預覽圖無法顯示.*1 \/ 3.*原文/u).waitFor();
 assert.equal(await page.locator('.pdf-paper[data-page="2"] img').count(),0);
 assert.equal(await page.locator('.pdf-paper[data-page="1"] img').evaluate(img=>img.naturalWidth),595);
 await page.locator('#minimize').click();
 assert.equal(await page.locator('#query').evaluate(el=>el===document.activeElement),false,
  'minimizing a document must not open the Android on-screen keyboard');
 assert.equal(await page.evaluate(()=>document.activeElement?.getAttribute('aria-label')),'預覽 demo-sop',
  'minimizing must restore focus to the open button for the same PDF in the library');
 phase='invalid RTF must fail locally, valid large text retains terminal content';
 await page.locator('.card').filter({hasText:'unsupported'}).locator('button.open').click();
 await page.frameLocator('.advanced-office-reader').locator('body[data-failed]').waitFor({timeout:45000});
 await page.locator('#minimize').click();
 await page.locator('.card').filter({hasText:'oversize'}).locator('button.open').click();
 const large=page.locator('.document-panel:not([hidden]) .literal-text');await large.waitFor();
 assert.deepEqual(await large.evaluate(e=>[e.textContent.length,e.textContent.slice(-14)]),[81*26000+14,'LARGE TEXT END']);
 assert.equal(await page.getByRole('slider',{name:'原文與中文草稿對照'}).count(),0);
 await page.locator('#minimize').click();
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
 phase='fit a portrait after a landscape cover and sharpen only the zoomed page';
 const mixed=join(tmp,'mixed-reader.pdf');
 const makeMixed=spawnSync(process.env.PYTHON||'python3',['-c','from pathlib import Path; import sys; sys.path.insert(0, "tests"); from make_demo import pdf; pdf(Path(sys.argv[1]), mixed=True)',mixed],{encoding:'utf8'});
 assert.equal(makeMixed.status,0,makeMixed.stderr);
 await page.locator('#single-files').setInputFiles(avd?{name:'mixed-reader.pdf',mimeType:'application/pdf',buffer:await readFile(mixed)}:mixed);
 await card('pdf').locator('button.open').click();
 await page.locator('.pdf-viewer[data-rendered-page="1"]').waitFor();
 await (await pdfTool(page,'button','適合整頁')).click();
 await (await pdfTool(page,'button','下一頁')).click();
 const portrait=page.locator('.pdf-viewer[data-rendered-page="2"] .pdf-paper[data-page="2"] canvas');
 await portrait.waitFor();
 const fitRead=await portrait.evaluate(el=>{const stage=el.closest('.pdf-stage').getBoundingClientRect(),r=el.getBoundingClientRect();return {bounds:r.height,available:stage.height,fits:r.top>=stage.top-1&&r.bottom<=stage.bottom+1};});
 const sourcePixels=await portrait.evaluate(el=>el.width);
 const zoomField=page.getByRole('spinbutton',{name:'縮放比例'});
 await zoomField.fill('400');await zoomField.press('Enter');
 const sharper=await page.waitForFunction(width=>document.querySelector('.pdf-paper[data-page="2"] canvas:not([hidden])')?.width>width,sourcePixels,{timeout:4200}).then(()=>true,()=>false);
 assert.equal(await page.getByRole('spinbutton',{name:'PDF 頁碼'}).inputValue(),'2','Zoom retains the active page');
 assert.ok(fitRead.fits&&sharper,'expected portrait to fit and zoom to allocate finer pixels, actual '+JSON.stringify({fitRead,sourcePixels,sharper}));
 await page.locator('#minimize').click();
 phase='opt-in verified region overlays the same page without replacing the reading surface';
 await page.goto(address+prefix);
 await page.locator('#single-files').setInputFiles({name:'same-paper.pdf',mimeType:'application/pdf',buffer:await readFile(join(fixture,'demo-sop.pdf'))});
 await card('pdf').locator('button.open').click();
 const paper=page.locator('.pdf-paper[data-page="1"]'),sourceCanvas=paper.locator('canvas:not([hidden])');
 await sourceCanvas.waitFor();
 const originalPaper=await paper.boundingBox();
 const originalCanvasBytes=await sourceCanvas.evaluate(el=>el.toDataURL());
 const toolbarRow=await page.locator('.preview-head').evaluate(e=>e.getBoundingClientRect().height);
 assert.ok(toolbarRow<=45,'Same-paper mode must keep the single-row toolbar');
 const beforeRequest=roiFrames();
 await (await pdfTool(page,'button','框選翻譯')).click();
 await page.locator('#reader-region[data-same-paper]').waitFor();
 assert.equal(roiFrames(),beforeRequest,'No peer load or file transfer before a valid selection');
 assert.equal(await page.locator('#frames').evaluate(el=>el.inert),false,'Source stays interactive and in its original slot');
 const drag=async()=>{
  const rect=await paper.boundingBox();
  const x=rect.x+20,y=rect.y+30;
  await page.mouse.move(x,y);await page.mouse.down();
  await page.mouse.move(x+76,y+52,{steps:4});
  await paper.locator('.sop-region-rubberband').waitFor();
  await page.mouse.up();
 };
 await drag();
 const samePaperPeer=page.frameLocator('iframe[title="離線框選翻譯"]');
 await samePaperPeer.locator('html[data-received="1"]').waitFor({state:'attached'});
 if(runLargeNativePng)assert.ok(Number(await samePaperPeer.locator('html').getAttribute('data-preview-bytes'))>32*1024*1024,'Actual native encoded PNG exceeds former transfer cap');
 assert.equal(await paper.locator('.pdf-existing-translation-mask').count(),0,'Wrong request/page and progress alone must not paint');
 await samePaperPeer.locator('html').evaluate(()=>globalThis.releaseVerifiedTile());
 const tile=paper.locator('.pdf-existing-translation-mask');await tile.waitFor();
 const tileProof=await tile.evaluate(async el=>{
  await el.decode();const b=el.getBoundingClientRect(),p=el.parentElement.getBoundingClientRect();
  return {fullSheet:Math.abs(b.width-p.width)<1&&Math.abs(b.height-p.height)<1,
   clipped:el.style.clipPath.startsWith('inset('),pngWidth:el.naturalWidth};
 });
 assert.deepEqual(tileProof,{fullSheet:true,clipped:true,pngWidth:595*(runLargeNativePng?5:1)});
 assert.deepEqual(await paper.boundingBox(),originalPaper);
 assert.equal(await sourceCanvas.evaluate(el=>el.toDataURL()),originalCanvasBytes,'Original canvas pixels remain untouched');
 assert.equal(await page.locator('.pdf-rail .pdf-paper').count(),3);
 assert.equal(roiFrames(),beforeRequest+1,'Exactly one page-focus peer for the cold page');
 await page.getByRole('button',{name:'撤銷譯圖'}).click();assert.equal(await tile.count(),0);
 await drag();await tile.waitFor();
 assert.equal(roiFrames(),beforeRequest+1,'Warm rectangle reuses the downloaded full-page bitmap');
 const regionPage=page.getByRole('spinbutton',{name:'PDF 頁碼'});
 await regionPage.fill('2');await regionPage.press('Enter');
 await page.locator('#reader-region').waitFor({state:'hidden'});
 await page.locator('.pdf-viewer[data-rendered-page="2"]').waitFor();
 await (await pdfTool(page,'button','框選翻譯')).click();
 const paper2=page.locator('.pdf-paper[data-page="2"]');
 const drag2=async()=>{
  const rect=await paper2.boundingBox();
  await page.mouse.move(rect.x+20,rect.y+30);await page.mouse.down();
  await page.mouse.move(rect.x+96,rect.y+82,{steps:4});await page.mouse.up();
 };
 await drag2();
 await samePaperPeer.locator('html[data-received="1"]').waitFor({state:'attached'});
 await page.locator('#zoom-in').click();
 await page.locator('#reader-region').waitFor({state:'hidden'});
 assert.equal(await page.locator('iframe[title="離線框選翻譯"]').count(),0,'Zoom cancels the in-flight selected page');
 assert.equal(await paper2.locator('.pdf-page-translation-image').count(),0,'No canceled bitmap enters cache');
 await (await pdfTool(page,'button','適合整頁')).click();
 roiLegacy=true;
 await (await pdfTool(page,'button','框選翻譯')).click();
 await drag2();
 const older=page.frameLocator('iframe[title="離線框選翻譯"]');
 await older.locator('html').waitFor({state:'attached'});
 assert.equal(await older.locator('html').getAttribute('data-opened'),null,'Without the capability, no File is sent to the old peer');
 await page.keyboard.press('Escape');await page.locator('#reader-region').waitFor({state:'hidden'});
 await regionPage.fill('1');await regionPage.press('Enter');await sourceCanvas.waitFor();
 assert.equal(await tile.count(),0);
 console.log('SAME_PAPER_ROI '+JSON.stringify({...tileProof,onePeer:true,oldPeerFileTransfers:0,originalGeometry:true,toolbarRow}));
 if(!mobile){
  phase='already displayed page is locally clipped, with no extra translation request';
  holdTranslationResponse=false;
  await (await pdfTool(page,'button','顯示本頁中文')).click();
  const existing=paper.locator('.pdf-page-translation-image');
  await existing.waitFor();
  assert.equal(await page.locator('iframe[title="離線 PDF 翻譯引擎"]').count(),0);
  await (await pdfTool(page,'button','翻整份')).click();
  const wholePeer=page.frameLocator('iframe[title="離線 PDF 翻譯引擎"]');
  await wholePeer.locator('html[data-requests="23"]').waitFor({state:'attached'});
  const source=await existing.evaluate(el=>{window.existingSopDraft=el;return el.currentSrc;});
  await (await pdfTool(page,'button','看原文')).click();
  await (await pdfTool(page,'button','框選翻譯')).click();
  const count=roiFrames();
  await drag();
  await existing.waitFor();
  assert.equal(await existing.evaluate(el=>el===window.existingSopDraft&&el.style.clipPath.startsWith('inset(')),true);
  assert.equal(await existing.evaluate(el=>el.currentSrc),source);
  assert.equal(roiFrames(),count,'The same decoded page must not open another iframe');
  assert.equal(await page.getByRole('spinbutton',{name:'PDF 頁碼'}).inputValue(),'1');
  assert.match(await page.locator('#region-progress').textContent(),/草稿.*未重新翻譯/u);
  await page.getByRole('button',{name:'撤銷譯圖'}).click();
  assert.equal(await existing.isVisible(),false);
  assert.equal(await existing.evaluate(el=>el.currentSrc),source);
 }
 phase='verify no external traffic or document requests';
 assert.deepEqual(browserErrors,[]);
 assert.deepEqual(unexpected,[]);

 console.log('PASS: exact Pages artifact under /sop-browser/, '+(avd?'Android system Chrome on AVD (synthetic picker, bridge fixture)':android?'Desktop Chromium Pixel profile (not Android OS)':ios?'iPhone WebKit simulation: guidance, cancel, multiple files and scan feedback':'Chrome directory input and folder tree')+', six retained previews, strict text and opt-in Big5, no HTTP file/API traffic.');
 }
}catch(error){
 console.error('Failed step / case: '+phase+'; expected the behavior in the assertion, actual: '+error.message);
 throw error;
}finally{
 await scratch.close();
}

// Existing packaged-Pages CI also exercises a fresh mobile Chromium context.
// This is explicitly not the Android OS job.
if(process.env.GITHUB_ACTIONS==='true'&&!mobile){
 const pixel=spawnSync(process.execPath,[process.argv[1],output,'--android-profile'],{stdio:'inherit'});
 assert.equal(pixel.status,0,'Packaged Pages Pixel-profile phase failed');
}

// Desktop Chromium supports a retained read-only folder handle. Validate the
// same immutable Pages package with an isolated synthetic persisted handle.
if(process.env.GITHUB_ACTIONS==='true'&&!mobile){
 const memory=spawnSync(process.execPath,[resolve('tests/remembered-folder-pages-browser.mjs'),output],{stdio:'inherit',timeout:55000});
 assert.equal(memory.status,0,'Packaged remembered folder verification failed');
}

// The native-body scenario uses a separate browser and synthetic PDF, after
// this main browser is closed. Reuse the existing protected packaged check.
if(process.env.GITHUB_ACTIONS==='true'&&!mobile){
 const native=spawnSync(process.execPath,[resolve('tests/local-body-pages-browser.mjs'),output,'--android-profile'],{stdio:'inherit',timeout:55000});
 assert.equal(native.status,0,'Packaged local native body search phase failed');
}

// Check an adjacent visible paper in the real packaged WebKit viewer.
// The separate loopback fixture starts after the existing browser is closed.
if(ios){
 const visible=spawnSync(process.execPath,[resolve('tests/region-visible-page-webkit.mjs'),output],{stdio:'inherit',timeout:25000});
 assert.equal(visible.status,0,'Packaged WebKit actual-hit-page region phase failed');
}
