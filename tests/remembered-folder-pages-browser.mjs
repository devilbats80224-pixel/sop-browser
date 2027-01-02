import {sourceReaderAssets} from './local-reader-assets.mjs';
import {makeScratch,useScratch,closeServer} from './test-scratch.mjs';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {basename,join,resolve} from 'node:path';
import {chromium} from 'playwright';

const captureDir=process.env.SOP_FOLDER_CAPTURE_DIR;
if(captureDir)await mkdir(captureDir,{recursive:true});
const output=resolve(process.argv[2]??'pages-output'), prefix='/sop-browser/';
const assets=new Map([['index.html','text/html'],['app.js','text/javascript'],['local-reader.js','text/javascript'],['style.css','text/css'],['manifest.webmanifest','application/manifest+json'],...['icon-180.png','icon-192.png','icon-512.png'].map(n=>[n,'image/png'])]);
for(const name of sourceReaderAssets)assets.set(name,'text/javascript');
const unexpected=[],errors=[];
const server=createServer(async(req,res)=>{
 const u=new URL(req.url,'http://127.0.0.1');
 if(u.pathname==='/favicon.ico')return res.writeHead(204).end();
 const file=u.pathname===prefix?'index.html':u.pathname.slice(prefix.length);
 if(req.method!=='GET'||!u.pathname.startsWith(prefix)||!assets.has(file)){
  unexpected.push(req.method+' '+u.pathname);return res.writeHead(404).end();
 }
 try{res.writeHead(200,{'content-type':assets.get(file)+'; charset=utf-8','cache-control':'no-store'}).end(await readFile(join(output,file)));}
 catch{res.writeHead(404).end();}
});
const scratch=await makeScratch('sop-test-');
useScratch(scratch);
let browser;
scratch.prepare(()=>browser?.close(),()=>closeServer(server));
try{
 server.listen(0,'127.0.0.1');await once(server,'listening');
 const origin='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{});
 const context=await browser.newContext({serviceWorkers:'block'});
 // Real native clipboard in the isolated headless Chromium profile. This
 // permits only the synthetic loopback origin, never a user/browser setting.
 await context.grantPermissions(['clipboard-read','clipboard-write'],{origin});
 await context.route(/^https?:/,route=>new URL(route.request().url()).origin===origin?route.continue():(unexpected.push(route.request().url()),route.abort()));
 await context.addInitScript(()=>{
  const permitted=mode=>{if(mode?.mode!=='read')throw Error('Only read permission is allowed');};
  globalThis.fixtureCalls={picker:0,query:0,request:0,scan:[],pickerStarts:[],pickerResolved:0};
  globalThis.copyObservations=[];
  const nativeClipboard=navigator.clipboard?.writeText;
  if(typeof nativeClipboard==='function')navigator.clipboard.writeText=function(value){
   let result;try{result=nativeClipboard.call(this,value);}catch(error){copyObservations.push({value,success:false});throw error;}
   return Promise.resolve(result).then(v=>{copyObservations.push({value,success:true});return v},e=>{copyObservations.push({value,success:false});throw e;});
  };
  const nativeCompare=FileSystemDirectoryHandle.prototype.isSameEntry;
  const compare=async function(other){
   if(sessionStorage.getItem('fixture-compare')==='throw')throw Error('Fixture same-entry observation refused');
   return nativeCompare.call(this,other);
  };
  FileSystemDirectoryHandle.prototype.isSameEntry=compare;
  globalThis.fixtureRestoreCompare=()=>{FileSystemDirectoryHandle.prototype.isSameEntry=compare;};
  const freshReadGrants=new WeakSet();
  globalThis.showDirectoryPicker=async options=>{
   permitted(options);globalThis.fixtureCalls.picker++;
   if(!navigator.userActivation.isActive)throw Error('Folder picker requires direct user gesture');
   if(options.startIn!==undefined&&!(options.startIn instanceof FileSystemDirectoryHandle))throw Error('Must start in the actual selected directory handle');
   globalThis.fixtureCalls.pickerStarts.push(options.startIn?.name??null);
   if(options.startIn&&sessionStorage.getItem('fixture-compare')==='missing')FileSystemDirectoryHandle.prototype.isSameEntry=undefined;
   if(options.startIn&&globalThis.fixtureHoldPicker)await globalThis.fixtureHoldPicker;
   if(sessionStorage.getItem('fixture-pick')==='cancel')throw new DOMException('Cancelled','AbortError');
   const hub=await navigator.storage.getDirectory();
   const selected=await hub.getDirectoryHandle(sessionStorage.getItem('fixture-pick')??'Primary',{create:true});
   freshReadGrants.add(selected);globalThis.fixtureCalls.pickerResolved++;return selected;
  };
  // Native permission is receiver-specific. A lexical arrow's receiver
  // is the page, not the exact freshly picked native directory handle.
  FileSystemDirectoryHandle.prototype.queryPermission=async function(options){
   permitted(options);globalThis.fixtureCalls.query++;
   await globalThis.fixtureHoldQuery;
   return freshReadGrants.has(this)?'granted':sessionStorage.getItem('fixture-permission')??'granted';
  };
  FileSystemDirectoryHandle.prototype.requestPermission=async options=>{
   permitted(options);globalThis.fixtureCalls.request++;
   if(!navigator.userActivation.isActive)throw Error('Permission must be requested in direct user gesture');
   return sessionStorage.getItem('fixture-request-result')??'granted';
  };
  // Real OPFS native source, but the test deliberately normalizes the
  // returned File mtime to show different bytes with exactly the same
  // path/name/size/mtime (the index stamp remains unchanged).
  const nativeFile=FileSystemFileHandle.prototype.getFile;
  FileSystemFileHandle.prototype.getFile=async function(){
   const f=await nativeFile.call(this);
   return f.name.endsWith('-test.txt')?new File([f],f.name,{type:f.type,lastModified:1730000000000}):f;
  };
  const nativeFileHandle=FileSystemDirectoryHandle.prototype.getFileHandle;
  FileSystemDirectoryHandle.prototype.getFileHandle=async function(name,options){
   if(name==='Primary-test.txt'&&options?.create===false){
    if(sessionStorage.getItem('fixture-preview-error')==='true')throw new DOMException('Fixture source refused','NotAllowedError');
    if(globalThis.fixtureHoldPreview){
     globalThis.fixturePreviewLookupStarted=true;await globalThis.fixtureHoldPreview;
     const handle=await nativeFileHandle.call(this,name,options);globalThis.fixturePreviewLookupResolved=true;return handle;
    }
   }
   return nativeFileHandle.call(this,name,options);
  };
  const original=FileSystemDirectoryHandle.prototype.entries;
  FileSystemDirectoryHandle.prototype.entries=function(){
   const name=this.name;
   if(name==='Primary'||name==='Replacement')globalThis.fixtureCalls.scan.push(name);
   if(sessionStorage.getItem('fixture-missing')===name)throw new DOMException('Detached fixture','NotFoundError');
   if(name==='Primary'&&globalThis.fixtureHoldScan){
    const held=globalThis.fixtureHoldScan, real=this;
    return (async function*(){await held;yield* original.call(real);})();
   }
   return original.call(this);
  };
 });
 const newPage=async()=>{
  const page=await context.newPage();page.setDefaultTimeout(6000);
  page.on('pageerror',err=>errors.push(String(err)));
  await page.goto(origin+prefix);return page;
 };
 const text=(page,id,pattern)=>page.locator('#'+id).filter({hasText:pattern}).waitFor({state:'attached'});
 const stored=page=>page.evaluate(()=>new Promise((resolve,reject)=>{
  const open=indexedDB.open('sop-browser-folder-preferences',1);
  open.onerror=()=>reject(open.error);
  open.onsuccess=()=>{
   const db=open.result,tx=db.transaction('preferences'),q=tx.objectStore('preferences').get('lastFolder');
   tx.onabort=()=>{db.close();reject(tx.error);};
   tx.oncomplete=()=>{
    const row=q.result;db.close();resolve(row?{
     recordKeys:Object.keys(row).sort(),name:row.handle?.name??null,
     nativeHandle:row.handle instanceof FileSystemDirectoryHandle,
     path:row.path??null,revision:typeof row.revision
    }:null);
   };
  };
 }));

 const select=page=>page.locator('#pick-folder').click();
 const page=await newPage();
 const shot=async(name,selectors)=>{
  if(!captureDir)return;
  await page.evaluate(()=>document.fonts?.ready.then(()=>undefined));
  const controls=await page.evaluate(selectors=>selectors.map(selector=>{const e=document.querySelector(selector),b=e.getBoundingClientRect();return {selector,x:b.x+scrollX,y:b.y+scrollY,width:b.width,height:b.height};}),selectors);
  const png=await page.screenshot({path:join(captureDir,name),fullPage:true,animations:'disabled',scale:'css'});
  const dimensions=[png.readUInt32BE(16),png.readUInt32BE(20)];
  assert.ok(controls.every(b=>b.width>0&&b.height>0&&b.x>=0&&b.y>=0&&b.x+b.width<=dimensions[0]+1&&b.y+b.height<=dimensions[1]+1),'Exact screenshot control bounds');
  await writeFile(join(captureDir,name+'.json'),JSON.stringify({name,sha256:createHash('sha256').update(png).digest('hex'),bytes:png.length,dimensions,controls}));
 };
 await text(page,'remembered-folder-status',/尚未記住資料夾/);
 assert.equal(await stored(page),null,'No binding on first visit');
 assert.equal(await page.locator('#remember-folder').count(),0,'No extra remember action');
 assert.equal(await page.locator('#open-current-folder').isVisible(),false);
 await shot('native-desktop-select.png',['#pick-folder']);
 await page.evaluate(async()=>{
  const hub=await navigator.storage.getDirectory();
  for(const name of ['Primary','Replacement']){
   const dir=await hub.getDirectoryHandle(name,{create:true});
   const nested=await dir.getDirectoryHandle('機型A',{create:true});
   const file=await nested.getFileHandle(name+'-test.txt',{create:true});
   const out=await file.createWritable();
   await out.write(name+' synthetic bytes');await out.close();
  }
  localStorage.setItem('sop-favorites','["favorite-must-stay"]');
  localStorage.setItem('translator-folder-sentinel','keep');
 });
 await select(page);
 await text(page,'folder-state',/Primary/);
 await page.getByRole('button',{name:'預覽 Primary-test',exact:true}).waitFor();
 const reopen=page.getByRole('button',{name:'從目前資料夾重新選取',exact:true});
 await reopen.waitFor();
 assert.equal(await page.locator('#folder-more').count(),0,'No More menu');
 assert.equal(await page.locator('#pick-folder').count(),1);
 await text(page,'folder-location-help',/相對位置.*不是完整磁碟路徑/);
 await text(page,'remembered-folder-status',/已記住：Primary/);
 assert.equal(await page.locator('#copy-folder-path').isVisible(),false,'Handle name is not an absolute path');
 const copyDesktopPath=async value=>{
  await page.bringToFront();
  const before=await page.evaluate(()=>copyObservations.length);
  const button=page.getByRole('button',{name:'複製路徑',exact:true});await button.click();
  await page.waitForFunction(n=>copyObservations.length===n+1,before);
  assert.deepEqual(await page.evaluate(()=>copyObservations.at(-1)),{value,success:true},'Actual native desktop clipboard receives exactly the user-provided absolute path');
  await text(page,'folder-path-status',/已複製/);
  assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),value,'Native desktop clipboard independently reads the exact path back');
 };
 await page.locator('#sop-storage > summary').click();
 await page.locator('#folder-path-input').fill('C:\\SOP\\Primary');await page.locator('#save-folder-path').click();
 await text(page,'folder-path-status',/目前資料夾.*Primary/);
 assert.equal((await stored(page)).path,'C:\\SOP\\Primary');
 await copyDesktopPath('C:\\SOP\\Primary');
 const unc=String.raw`\\server\share\Primary`;
 await page.locator('#folder-path-input').fill(unc);await page.locator('#save-folder-path').click();
 await page.waitForFunction(value=>document.querySelector('#folder-path-status').textContent.includes(value),unc);
 assert.equal((await stored(page)).path,unc,'Explicit UNC path bound to exact selected directory');
 await copyDesktopPath(unc);
 await page.locator('#folder-path-input').fill('C:\\SOP\\Primary');await page.locator('#save-folder-path').click();
 await page.waitForFunction(()=>document.querySelector('#folder-path-status').textContent.includes('C:\\SOP\\Primary'));
 assert.equal((await stored(page)).path,'C:\\SOP\\Primary');
 await shot('native-desktop-path-settings.png',['#folder-path-display','#folder-path-input','#save-folder-path']);
 await page.locator('#sop-storage > summary').click();
 await page.locator('#folder-select').selectOption('機型A');
 await page.getByRole('button',{name:'預覽 Primary-test',exact:true}).click();
 await page.getByText('Primary synthetic bytes',{exact:true}).waitFor();
 const originalId=await page.locator('.card').getAttribute('data-card');
 await page.locator('#zoom-in').click();
 const originalZoom=await page.locator('#zoom-value').inputValue();
 await page.locator('#minimize').click();
 assert.equal(await page.locator('.dock-tab').count(),1);
 const dock=()=>page.getByRole('button',{name:'切換到 Primary-test',exact:true});
 await dock().click();await page.getByText('Primary synthetic bytes',{exact:true}).waitFor();
 assert.equal(await page.locator('#zoom-value').inputValue(),originalZoom,'Unchanged exact bytes keep zoom');
 await page.locator('#minimize').click();
 // Prove an actual same-path/same-size/same-mtime edit while root stays
 // chosen: no picker/reselection clears the provisional stamp index.
 const change=async value=>page.evaluate(async text=>{
  const hub=await navigator.storage.getDirectory();
  const dir=await (await hub.getDirectoryHandle('Primary')).getDirectoryHandle('機型A');
  const handle=await dir.getFileHandle('Primary-test.txt'),old=await handle.getFile();
  const write=await handle.createWritable();await write.write(text);await write.close();
  const fresh=await handle.getFile();
  if(old.name!==fresh.name||old.size!==fresh.size||old.lastModified!==fresh.lastModified)throw Error('Fixture metadata must remain unchanged');
 },value);
 await change('Changed synthetic bytes');
 await dock().click();await page.getByText('Changed synthetic bytes',{exact:true}).waitFor();
 await text(page,'preview-source-status',/已核對原檔新版本/);
 assert.equal(await page.getByText('Primary synthetic bytes',{exact:true}).count(),0);
 assert.equal(await page.locator('.dock-tab').count(),1);
 assert.notEqual(await page.locator('.card').getAttribute('data-card'),originalId);
 await page.locator('#minimize').click();
 await change('Primary synthetic bytes');
 await dock().click();await page.getByText('Primary synthetic bytes',{exact:true}).waitFor();
 await page.locator('#minimize').click();
 assert.equal(await page.locator('.card').getAttribute('data-card'),originalId);
 // Refused direct native lookup does not expose or retire stale content.
 await page.evaluate(()=>sessionStorage.setItem('fixture-preview-error','true'));
 await dock().click();await text(page,'picker-status',/無法核對目前原檔/);
 assert.equal(await page.locator('#preview').isVisible(),false);assert.equal(await page.locator('.dock-tab').count(),1);
 await page.evaluate(()=>sessionStorage.removeItem('fixture-preview-error'));
 await page.evaluate(()=>sessionStorage.setItem('fixture-pick','cancel'));
 await reopen.click();
 await text(page,'picker-status',/已取消.*保留目前資料夾/);
 assert.deepEqual(await page.evaluate(()=>fixtureCalls.pickerStarts),[null,'Primary']);
 assert.equal(await page.locator('#folder-select').inputValue(),'機型A');
 assert.equal(await page.locator('.dock-tab').count(),1);
 assert.equal((await stored(page)).name,'Primary','Cancellation preserves original stored folder');
 await page.evaluate(()=>sessionStorage.removeItem('fixture-pick'));
 await reopen.click();
 await text(page,'picker-status',/仍使用目前資料夾/);
 assert.deepEqual(await page.evaluate(()=>fixtureCalls.pickerStarts),[null,'Primary','Primary']);
 assert.equal(await page.locator('#folder-select').inputValue(),'機型A');
 assert.equal(await page.locator('.dock-tab').count(),1);
 for(const compare of ['throw','missing']){
  await page.evaluate(mode=>sessionStorage.setItem('fixture-compare',mode),compare);
  await reopen.click();
  await text(page,'picker-status',/無法核對目前資料夾.*保留內容/);
  assert.equal(await page.locator('#folder-select').inputValue(),'機型A');
  assert.equal(await page.locator('.dock-tab').count(),1);
  assert.equal((await stored(page)).name,'Primary');
  await page.evaluate(()=>{sessionStorage.removeItem('fixture-compare');fixtureRestoreCompare();});
 }
 // An in-flight exact preview source lookup must not reopen the old
 // root after the user explicitly selects a different directory.
 await page.evaluate(()=>{
  globalThis.fixturePreviewLookupStarted=false;globalThis.fixturePreviewLookupResolved=false;
  globalThis.fixtureHoldPreview=new Promise(resolve=>{globalThis.fixtureReleasePreview=resolve;});
 });
 await dock().click();
 await page.waitForFunction(()=>fixturePreviewLookupStarted===true);
 await page.evaluate(()=>sessionStorage.setItem('fixture-pick','Replacement'));
 await select(page);
 await page.getByRole('button',{name:'預覽 Replacement-test',exact:true}).waitFor();
 await page.evaluate(()=>{fixtureReleasePreview();globalThis.fixtureHoldPreview=null;});
 // Wait for the actual returned native file handle before checking that
 // the old source did not reopen (not a timer or stale snapshot).
 await page.waitForFunction(()=>fixturePreviewLookupResolved===true);
 assert.equal(await page.getByRole('button',{name:'預覽 Primary-test',exact:true}).count(),0);
 assert.equal(await page.locator('.dock-tab').count(),0);
 assert.equal(await page.locator('#preview').isVisible(),false);
 await page.evaluate(()=>sessionStorage.removeItem('fixture-pick'));
 await text(page,'remembered-folder-status',/已記住：Replacement/);
 assert.equal((await stored(page)).path,null,'Different folder cannot inherit first path');
 await page.reload();await page.getByRole('button',{name:'預覽 Replacement-test',exact:true}).waitFor();
 assert.equal(await page.getByRole('button',{name:'預覽 Primary-test',exact:true}).count(),0,'New folder restored automatically');
 await select(page);
 await text(page,'remembered-folder-status',/已記住：Primary/);
 assert.deepEqual(await stored(page),{recordKeys:['handle','path','revision'],name:'Primary',nativeHandle:true,path:null,revision:'string'});
 await page.locator('#sop-storage > summary').click();
 await page.locator('#folder-path-input').fill('C:\\SOP\\Primary');await page.locator('#save-folder-path').click();
 await text(page,'folder-path-status',/目前資料夾.*Primary/);
 assert.equal((await stored(page)).path,'C:\\SOP\\Primary');
 await page.locator('#sop-storage > summary').click();
 await page.reload();await page.getByRole('button',{name:'預覽 Primary-test',exact:true}).waitFor();
 assert.equal(await page.evaluate(()=>fixtureCalls.picker),0,'Granted restore never opens a picker');
 await text(page,'folder-path-status',/目前資料夾.*Primary/);
 await page.locator('#folder-select').selectOption('機型A');
 await text(page,'scope-path',/Primary.*機型A/);
 await page.evaluate(()=>sessionStorage.setItem('fixture-permission','prompt'));
 await page.reload();
 await text(page,'remembered-folder-status',/重新選取同一資料夾/);
 await text(page,'folder-path-status',/尚未核對為目前資料夾.*Primary/);
 await shot('native-desktop-auto-reopen.png',['#restore-remembered-folder','#folder-path-display']);
 assert.deepEqual(await page.evaluate(()=>[fixtureCalls.request,fixtureCalls.scan]),[0,[]]);
 const rememberedRevision=()=>page.evaluate(()=>new Promise((resolve,reject)=>{
  const q=indexedDB.open('sop-browser-folder-preferences',1);q.onerror=()=>reject(q.error);
  q.onsuccess=()=>{const db=q.result,t=db.transaction('preferences'),r=t.objectStore('preferences').get('lastFolder');t.oncomplete=()=>{db.close();resolve(r.result?.revision);};t.onabort=()=>{db.close();reject(t.error);};};
 }));
 const revision=await rememberedRevision();
 const restore=page.getByRole('button',{name:'重新選取已記住資料夾',exact:true});
 for(const [mode,notice] of [['cancel',/已取消重新選取/],['Replacement',/不是原先記住的資料夾/]]){
  await page.evaluate(value=>sessionStorage.setItem('fixture-pick',value),mode);
  await restore.click();await text(page,'remembered-folder-status',notice);
  assert.equal(await rememberedRevision(),revision);
  assert.deepEqual(await page.evaluate(()=>[fixtureCalls.request,fixtureCalls.scan]),[0,[]]);
  assert.equal(await page.getByRole('button',{name:'預覽 Replacement-test',exact:true}).count(),0);
 }
 await page.evaluate(()=>sessionStorage.removeItem('fixture-pick'));
 await restore.click();
 await page.getByRole('button',{name:'預覽 Primary-test',exact:true}).waitFor();
 assert.equal(await rememberedRevision(),revision);
 await text(page,'folder-path-status',/目前資料夾.*Primary/);
 assert.deepEqual(await page.evaluate(()=>[fixtureCalls.request,fixtureCalls.pickerStarts,fixtureCalls.scan]),[0,['Primary','Primary','Primary'],['Primary']]);
 await page.evaluate(()=>sessionStorage.setItem('fixture-permission','denied'));await page.reload();
 await text(page,'remembered-folder-status',/請重新選取/);
 assert.deepEqual(await page.evaluate(()=>[fixtureCalls.request,fixtureCalls.scan]),[0,[]]);
 await page.evaluate(()=>{sessionStorage.removeItem('fixture-permission');sessionStorage.setItem('fixture-missing','Primary');});await page.reload();
 await text(page,'remembered-folder-status',/找不到或未掛載/);
 assert.equal(await page.getByRole('button',{name:'預覽 Primary-test',exact:true}).count(),0);
 await page.evaluate(()=>{sessionStorage.removeItem('fixture-missing');sessionStorage.setItem('fixture-pick','cancel');});
 await select(page);
 await text(page,'picker-status',/沒有選取文件/);
 await page.reload();await page.getByRole('button',{name:'預覽 Primary-test',exact:true}).waitFor();
 // Starting another chooser while queryPermission is pending must not resurrect the old folder.
 const race=await context.newPage();
 race.setDefaultTimeout(6000);
 race.on('pageerror',err=>errors.push(String(err)));
 await race.addInitScript(()=>{
  globalThis.fixtureHoldQuery=new Promise(resolve=>{globalThis.fixtureRelease=resolve;});
  sessionStorage.setItem('fixture-pick','Replacement');
 });
 await race.goto(origin+prefix);
 await race.waitForFunction(()=>fixtureCalls.query===1);
 await select(race);
 await race.getByRole('button',{name:'預覽 Replacement-test',exact:true}).waitFor();
 await race.evaluate(()=>fixtureRelease());
 assert.deepEqual(await race.evaluate(()=>fixtureCalls.scan),['Replacement']);
 // Old scan may already be inside a document read when the picker wins.
 const scanRace=await context.newPage();
 scanRace.setDefaultTimeout(6000);
 scanRace.on('pageerror',err=>errors.push(String(err)));
 await scanRace.addInitScript(()=>{
  globalThis.fixtureHoldScan=new Promise(resolve=>{globalThis.fixtureReleaseScan=resolve;});
  sessionStorage.setItem('fixture-pick','Replacement');
 });
 await page.evaluate(()=>sessionStorage.removeItem('fixture-pick'));
 await select(page);await text(page,'remembered-folder-status',/已記住：Primary/);
 await scanRace.goto(origin+prefix);
 await scanRace.waitForFunction(()=>fixtureCalls.scan.includes('Primary'));
 await select(scanRace);
 await scanRace.evaluate(()=>fixtureReleaseScan());
 await scanRace.getByRole('button',{name:'預覽 Replacement-test',exact:true}).waitFor();
 assert.equal(await scanRace.getByRole('button',{name:'預覽 Primary-test',exact:true}).count(),0);
 await scanRace.close();
 await select(page);await text(page,'remembered-folder-status',/已記住：Primary/);
 // A real in-flight startIn picker must not revive the old remembered
 // handle after another tab replaces the binding (no local chooser epoch change).
 const pickerPrior=await page.evaluate(()=>({resolved:fixtureCalls.pickerResolved,started:fixtureCalls.pickerStarts.length}));
 await page.evaluate(()=>{
  sessionStorage.removeItem('fixture-pick');
  globalThis.fixtureHoldPicker=new Promise(resolve=>{globalThis.fixtureReleasePicker=resolve;});
 });
 await page.getByRole('button',{name:'從目前資料夾重新選取',exact:true}).click();
 await page.waitForFunction(n=>fixtureCalls.pickerStarts.length===n+1&&fixtureCalls.pickerStarts.at(-1)==='Primary',pickerPrior.started);
 // An explicit newer choice may replace the binding; the current folder of a tab
 // that only auto-restored the old grant must not remain accessible via the stale scan.
 await select(race);
 await text(race,'remembered-folder-status',/已記住：Replacement/);
 await text(page,'remembered-folder-status',/另一個分頁/);
 assert.equal(await page.getByRole('button',{name:'預覽 Primary-test',exact:true}).count(),0);
 await page.evaluate(()=>{fixtureReleasePicker();globalThis.fixtureHoldPicker=null;});
 // Wait for actual returned handle rather than a timing guess; reset scope
 // stays empty after the pending chooser promise resolves.
 await page.waitForFunction(n=>fixtureCalls.pickerResolved===n+1,pickerPrior.resolved);
 assert.equal(await page.getByRole('button',{name:'預覽 Primary-test',exact:true}).count(),0);
 assert.equal(await page.locator('#open-current-folder').isVisible(),false);
 assert.equal((await stored(page)).name,'Replacement');
 await race.getByRole('button',{name:'預覽 Replacement-test',exact:true}).click();
 await race.getByText('Replacement synthetic bytes',{exact:true}).waitFor();
 await race.locator('#minimize').click();assert.equal(await race.locator('.dock-tab').count(),1);
 const recentBefore=await race.evaluate(()=>localStorage.getItem('sop-recent'));
 await race.locator('#sop-storage > summary').click();
 await text(race,'sop-storage-indexeddb',/Replacement/);
 await race.locator('[data-storage-clear="folder"]').check();await race.locator('#sop-storage-clear').click();
 await text(race,'sop-storage-warning',/不會刪除原始檔/);
 assert.equal((await stored(race)).name,'Replacement','No deletion before confirmation');
 await race.getByRole('button',{name:'取消清除'}).click();
 assert.equal((await stored(race)).name,'Replacement','Cancellation preserves the remembered folder');
 assert.equal(await race.locator('.card').count(),1,'Cancellation preserves live selected files');
 assert.equal(await race.locator('.dock-tab').count(),1,'Cancellation preserves the open preview');
 await race.locator('[data-storage-clear="folder"]').check();await race.locator('#sop-storage-clear').click();
 await race.getByRole('button',{name:'確認清除已記住的資料夾',exact:true}).click();
 await text(race,'sop-storage-result',/已關閉目前資料夾與預覽，清除已記住的資料夾及路徑/);
 await text(race,'remembered-folder-status',/尚未記住資料夾/);
 assert.deepEqual(await stored(race),{recordKeys:['handle','path','revision'],name:null,nativeHandle:false,path:null,revision:'string'});
 assert.equal(await race.locator('.card').count(),0,'Confirmed folder clear must unload the current document list, expected no cards');
 assert.equal(await race.locator('.dock-tab').count(),0,'Confirmed folder clear must close open document previews');
 assert.equal(await race.locator('#folder-select option').count(),1,'Confirmed folder clear must unload the folder tree');
 assert.equal(await race.locator('#preview').isVisible(),false);
 assert.equal(await race.locator('#pick-folder').textContent(),'選擇本機資料夾');
 assert.equal(await race.locator('#open-current-folder').isVisible(),false);
 assert.equal(await race.locator('#copy-folder-path').isVisible(),false);
 assert.equal(await race.locator('#query').inputValue(),'');
 assert.deepEqual(await race.evaluate(()=>[localStorage.getItem('sop-favorites'),localStorage.getItem('translator-folder-sentinel'),localStorage.getItem('sop-recent')]),['["favorite-must-stay"]','keep',recentBefore]);
 assert.equal(await race.evaluate(async()=>{const hub=await navigator.storage.getDirectory();const dir=await (await hub.getDirectoryHandle('Replacement')).getDirectoryHandle('機型A');return (await (await dir.getFileHandle('Replacement-test.txt')).getFile()).text();}),'Replacement synthetic bytes','Source file remains intact independently of the app');
 await race.reload();await text(race,'remembered-folder-status',/尚未記住資料夾/);
 assert.equal(await race.getByRole('button',{name:'預覽 Replacement-test',exact:true}).count(),0);
 assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
 console.log('SOP remembered-folder: desktop Chromium packaged origin, serialized handle, read only, automatic remember and identity-bound path, reload, grant/prompt/denied/moved, cancellation, stale chooser and cross-tab, isolated cleanup; synthetic fixture, no actual user data.');
}finally{await scratch.close();}
