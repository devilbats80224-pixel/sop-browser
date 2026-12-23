import {makeScratch,useScratch,closeServer} from './test-scratch.mjs';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {basename,join,resolve} from 'node:path';
import {chromium} from 'playwright';

const output=resolve(process.argv[2]??'pages-output'), prefix='/sop-browser/';
const assets=new Map([['index.html','text/html'],['app.js','text/javascript'],['local-reader.js','text/javascript'],['style.css','text/css']]);
const unexpected=[],errors=[];
const server=createServer(async(req,res)=>{
 const u=new URL(req.url,'http://127.0.0.1');
 if(u.pathname==='/favicon.ico')return res.writeHead(204).end();
 const file=u.pathname===prefix?'index.html':basename(u.pathname);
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
 await context.route(/^https?:/,route=>new URL(route.request().url()).origin===origin?route.continue():(unexpected.push(route.request().url()),route.abort()));
 await context.addInitScript(()=>{
  const permitted=mode=>{if(mode?.mode!=='read')throw Error('Only read permission is allowed');};
  globalThis.fixtureCalls={picker:0,query:0,request:0,scan:[],pickerStarts:[],pickerResolved:0};
  const nativeCompare=FileSystemDirectoryHandle.prototype.isSameEntry;
  const compare=async function(other){
   if(sessionStorage.getItem('fixture-compare')==='throw')throw Error('Fixture same-entry observation refused');
   return nativeCompare.call(this,other);
  };
  FileSystemDirectoryHandle.prototype.isSameEntry=compare;
  globalThis.fixtureRestoreCompare=()=>{FileSystemDirectoryHandle.prototype.isSameEntry=compare;};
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
   globalThis.fixtureCalls.pickerResolved++;return selected;
  };
  FileSystemDirectoryHandle.prototype.queryPermission=async options=>{
   permitted(options);globalThis.fixtureCalls.query++;
   await globalThis.fixtureHoldQuery;
   return sessionStorage.getItem('fixture-permission')??'granted';
  };
  FileSystemDirectoryHandle.prototype.requestPermission=async options=>{
   permitted(options);globalThis.fixtureCalls.request++;
   if(!navigator.userActivation.isActive)throw Error('Permission must be requested in direct user gesture');
   return sessionStorage.getItem('fixture-request-result')??'granted';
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
 const text=(page,id,pattern)=>page.locator('#'+id).filter({hasText:pattern}).waitFor();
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
     revision:typeof row.revision
    }:null);
   };
  };
 }));
 const optional=page=>page.getByRole('button',{name:'記住目前資料夾',exact:true});
 const select=page=>page.getByRole('button',{name:'選擇本機資料夾',exact:true}).click();
 const page=await newPage();
 await text(page,'remembered-folder-status',/尚未記住資料夾/);
 assert.equal(await stored(page),null,'No binding on first visit');
 assert.equal(await optional(page).isEnabled(),false,'No remembering before a directory is chosen');
 assert.equal(await page.locator('#open-current-folder').isVisible(),false);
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
 await text(page,'folder-location-help',/相對位置.*不是完整磁碟路徑/);
 await page.locator('#folder-select').selectOption('機型A');
 await page.getByRole('button',{name:'預覽 Primary-test',exact:true}).click();
 await page.locator('#minimize').click();
 assert.equal(await page.locator('.dock-tab').count(),1);
 await page.evaluate(()=>sessionStorage.setItem('fixture-pick','cancel'));
 await reopen.click();
 await text(page,'picker-status',/已取消.*保留目前資料夾/);
 assert.deepEqual(await page.evaluate(()=>fixtureCalls.pickerStarts),[null,'Primary']);
 assert.equal(await page.locator('#folder-select').inputValue(),'機型A');
 assert.equal(await page.locator('.dock-tab').count(),1);
 assert.equal(await stored(page),null,'Opening current picker does not remember it');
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
  assert.equal(await stored(page),null);
  await page.evaluate(()=>{sessionStorage.removeItem('fixture-compare');fixtureRestoreCompare();});
 }
 await page.reload();
 await text(page,'remembered-folder-status',/尚未記住資料夾/);
 assert.equal(await page.getByRole('button',{name:'預覽 Primary-test',exact:true}).count(),0,'Picker alone does not persist');
 await select(page);await optional(page).click();
 await text(page,'remembered-folder-status',/已記住：Primary/);
 assert.deepEqual(await stored(page),{recordKeys:['handle','revision'],name:'Primary',nativeHandle:true,revision:'string'});
 await page.reload();await page.getByRole('button',{name:'預覽 Primary-test',exact:true}).waitFor();
 assert.equal(await page.evaluate(()=>fixtureCalls.picker),0,'Granted restore never opens a picker');
 await page.locator('#folder-select').selectOption('機型A');
 await text(page,'scope-path',/Primary.*機型A/);
 await page.evaluate(()=>sessionStorage.setItem('fixture-permission','prompt'));
 await page.reload();
 await text(page,'remembered-folder-status',/重新授權/);
 assert.deepEqual(await page.evaluate(()=>[fixtureCalls.request,fixtureCalls.scan]),[0,[]]);
 await page.getByRole('button',{name:'重新授權資料夾',exact:true}).click();
 await page.getByRole('button',{name:'預覽 Primary-test',exact:true}).waitFor();
 assert.equal(await page.evaluate(()=>fixtureCalls.request),1);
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
 await scanRace.goto(origin+prefix);
 await scanRace.waitForFunction(()=>fixtureCalls.scan.includes('Primary'));
 await select(scanRace);
 await scanRace.evaluate(()=>fixtureReleaseScan());
 await scanRace.getByRole('button',{name:'預覽 Replacement-test',exact:true}).waitFor();
 assert.equal(await scanRace.getByRole('button',{name:'預覽 Primary-test',exact:true}).count(),0);
 await scanRace.close();
 // A real in-flight startIn picker must not revive the old remembered
 // handle after another tab replaces the binding (no local chooser epoch change).
 await page.evaluate(()=>{
  sessionStorage.removeItem('fixture-pick');
  globalThis.fixtureHoldPicker=new Promise(resolve=>{globalThis.fixtureReleasePicker=resolve;});
 });
 await page.getByRole('button',{name:'從目前資料夾重新選取',exact:true}).click();
 await page.waitForFunction(()=>fixtureCalls.pickerStarts.includes('Primary'));
 // An explicit newer choice may replace the binding; the current folder of a tab
 // that only auto-restored the old grant must not remain accessible via the stale scan.
 await optional(race).click();
 await text(race,'remembered-folder-status',/已記住：Replacement/);
 await text(page,'remembered-folder-status',/另一個分頁/);
 assert.equal(await page.getByRole('button',{name:'預覽 Primary-test',exact:true}).count(),0);
 await page.evaluate(()=>{fixtureReleasePicker();globalThis.fixtureHoldPicker=null;});
 // Wait for actual returned handle rather than a timing guess; reset scope
 // stays empty after the pending chooser promise resolves.
 await page.waitForFunction(()=>fixtureCalls.pickerResolved===1);
 assert.equal(await page.getByRole('button',{name:'預覽 Primary-test',exact:true}).count(),0);
 assert.equal(await page.locator('#open-current-folder').isVisible(),false);
 assert.equal((await stored(page)).name,'Replacement');
 await race.locator('#sop-storage > summary').click();
 await text(race,'sop-storage-indexeddb',/Replacement/);
 await race.getByRole('button',{name:'忘記資料夾',exact:true}).click();
 await text(race,'forget-folder-info',/不會刪除原始檔/);
 assert.equal((await stored(race)).name,'Replacement','No deletion before confirmation');
 await race.getByRole('button',{name:'確認忘記資料夾',exact:true}).click();
 await text(race,'remembered-folder-status',/尚未記住資料夾/);
 assert.deepEqual(await stored(race),{recordKeys:['handle','revision'],name:null,nativeHandle:false,revision:'string'});
 await race.getByRole('button',{name:'預覽 Replacement-test',exact:true}).waitFor();
 assert.deepEqual(await race.evaluate(()=>[localStorage.getItem('sop-favorites'),localStorage.getItem('translator-folder-sentinel')]),['["favorite-must-stay"]','keep']);
 await race.reload();await text(race,'remembered-folder-status',/尚未記住資料夾/);
 assert.equal(await race.getByRole('button',{name:'預覽 Replacement-test',exact:true}).count(),0);
 assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
 console.log('SOP remembered-folder: desktop Chromium packaged origin, serialized handle, read only, opt-in, reload, grant/prompt/denied/moved, cancellation, stale chooser and cross-tab, isolated cleanup; synthetic fixture, no actual user data.');
}finally{await scratch.close();}
