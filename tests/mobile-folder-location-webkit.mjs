import {sourceReaderAssets} from './local-reader-assets.mjs';
import assert from 'node:assert/strict';
import {webkit,devices} from 'playwright';
import {createServer} from 'node:http';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {once} from 'node:events';
import {createHash} from 'node:crypto';
import {makeScratch,useScratch,closeServer} from './test-scratch.mjs';
const output=resolve(process.argv[2]??'pages-output'),prefix='/sop-browser/';
const assets=new Map([['index.html','text/html'],['app.js','text/javascript'],['local-reader.js','text/javascript'],['style.css','text/css'],['manifest.webmanifest','application/manifest+json'],...['icon-180.png','icon-192.png','icon-512.png'].map(n=>[n,'image/png'])]);
for(const name of sourceReaderAssets)assets.set(name,'text/javascript');
const unexpected=[],errors=[];
const server=createServer(async(req,res)=>{
 const u=new URL(req.url,'http://127.0.0.1'),f=u.pathname===prefix?'index.html':u.pathname.slice(prefix.length);
 if(u.pathname==='/favicon.ico')return res.writeHead(204).end();
 if(req.method!=='GET'||!u.pathname.startsWith(prefix)||!assets.has(f)){unexpected.push(req.method+' '+u.pathname);return res.writeHead(404).end();}
 try{res.writeHead(200,{'content-type':assets.get(f)+'; charset=utf-8','cache-control':'no-store'}).end(await readFile(join(output,f)));}catch{res.writeHead(404).end();}
});
const scratch=await makeScratch('sop-mobile-'),tmp=useScratch(scratch);
let browser;scratch.prepare(()=>browser?.close(),()=>closeServer(server));
try{
 const roots=[join(tmp,'cloud','Downloads'),join(tmp,'local','Downloads'),join(tmp,'foreign','Other')];
 for(const [i,dir] of roots.entries()){await mkdir(dir,{recursive:true});await writeFile(join(dir,'source-'+i+'.txt'),'synthetic file '+i);}
 for(let i=1;i<154;i++)await writeFile(join(roots[0],'reference-'+i+'.txt'),'synthetic reference '+i);
 server.listen(0,'127.0.0.1');await once(server,'listening');const origin='http://127.0.0.1:'+server.address().port;
 browser=await webkit.launch();
 const context=await browser.newContext({...devices['iPhone 13'],serviceWorkers:'block'});
 await context.route(/^https?:/,r=>r.request().url().startsWith(origin+prefix)?r.continue():(unexpected.push(r.request().url()),r.abort()));
 await context.addInitScript(()=>{
  globalThis.copyObservations=[];
  const native=navigator.clipboard?.writeText;
  if(typeof native==='function')navigator.clipboard.writeText=function(value){
   let result;try{result=native.call(this,value);}catch(error){copyObservations.push({value,success:false});throw error;}
   return Promise.resolve(result).then(v=>{copyObservations.push({value,success:true});return v},e=>{copyObservations.push({value,success:false});throw e;});
  };
 });
 const p=await context.newPage();p.setDefaultTimeout(8000);p.on('pageerror',e=>errors.push(e.name));await p.goto(origin+prefix);
 assert.match(await p.evaluate(()=>navigator.userAgent),/iPhone/);
 assert.equal(await p.evaluate(()=>typeof showDirectoryPicker),'undefined','Actual WebKit fallback has no native directory picker');
 const at=id=>p.locator('#'+id),status=()=>at('folder-path-status').textContent(),state=()=>p.evaluate(()=>localStorage.getItem('sop-mobile-location-v1'));
 const waitStatus=pattern=>at('folder-path-status').filter({hasText:pattern}).waitFor();
 const waitFolder=pattern=>at('folder-state').filter({hasText:pattern}).waitFor();
 const noCopy=async()=>{assert.equal(await at('copy-folder-path').isVisible(),false,'Unconfirmed folder name is never a copyable path');assert.equal(await p.getByRole('button',{name:'複製資料夾名稱',exact:true}).count(),0);};
 const select=async(dir,name)=>{
  await p.bringToFront();
  const [chooser]=await Promise.all([p.waitForEvent('filechooser'),at('pick-folder').click()]);
  assert.equal(await chooser.element().getAttribute('id'),'folder-files');await chooser.setFiles(dir);
  await p.locator('.card').filter({hasText:name}).waitFor();
 };
 async function copy(label,value){
  const before=await p.evaluate(()=>copyObservations.length);
  assert.equal(await at('copy-folder-path').textContent(),label);await at('copy-folder-path').click();
  await p.waitForFunction(n=>copyObservations.length===n+1,before);
  assert.deepEqual(await p.evaluate(()=>copyObservations.at(-1)),{value,success:true},'Actual native WebKit clipboard write must succeed with exact user-visible value');
  await waitStatus(/已複製/);
 }
 async function shot(name,selectors){
  const out=process.env.SOP_FOLDER_CAPTURE_DIR;if(!out)return;await mkdir(out,{recursive:true});await p.evaluate(()=>document.fonts?.ready.then(()=>undefined));
  const controls=await p.evaluate(selectors=>selectors.map(selector=>{let e=document.querySelector(selector),b=e.getBoundingClientRect();return {selector,x:b.x+scrollX,y:b.y+scrollY,width:b.width,height:b.height};}),selectors);
  const png=await p.screenshot({path:join(out,name),fullPage:true,animations:'disabled',scale:'css'});
  const dimensions=[png.readUInt32BE(16),png.readUInt32BE(20)];assert.ok(controls.every(b=>b.width>0&&b.height>0&&b.x>=0&&b.y>=0&&b.x+b.width<=dimensions[0]+1&&b.y+b.height<=dimensions[1]+1));
  await writeFile(join(out,name+'.json'),JSON.stringify({name,sha256:createHash('sha256').update(png).digest('hex'),bytes:png.length,dimensions,controls}));
 }
 await select(roots[0],'source-0');await noCopy();await waitFolder(/Downloads · 154 份/);assert.match(await at('folder-location-help').textContent(),/手機網頁無法取得完整路徑；可記住檔案 App 的所在位置/);
 assert.equal(await at('desktop-folder-path-settings').isVisible(),false);
 assert.ok(await at('query').isVisible());assert.ok(await at('pick-files').isVisible());assert.equal(await at('refresh').isVisible(),false);assert.equal(await at('mobile-folder-location').isVisible(),false);await at('sop-storage').locator('summary').click();
 assert.equal(await at('open-current-folder').isVisible(),false);
 assert.equal(await at('mobile-folder-provider').inputValue(),'');
 assert.equal(await at('mobile-folder-relative').inputValue(),'Downloads');
 assert.ok(await at('save-mobile-folder').isDisabled());assert.equal(await state(),null);
 await noCopy();
 await shot('webkit-folder-before-confirm.png',['#folder-state','#folder-location-help','#mobile-folder-provider','#mobile-folder-relative']);
 await at('mobile-folder-provider').selectOption('icloud');await at('save-mobile-folder').click();
 await waitStatus(/iCloud Drive／Downloads/);assert.equal(JSON.parse(await state()).location,'iCloud Drive／Downloads');assert.ok(await at('save-mobile-folder').isDisabled());assert.equal(await at('save-mobile-folder').textContent(),'已記住');assert.equal(await at('picker-help').isVisible(),false);
 await copy('複製路徑','iCloud Drive／Downloads');
 await shot('webkit-folder-path-settings.png',['#folder-path-status','#copy-folder-path','#mobile-folder-provider','#save-mobile-folder']);
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),390);
 assert.deepEqual(await p.evaluate(()=>copyObservations.map(x=>x.value)),['iCloud Drive／Downloads'],'Before reload only confirmed logical location is copied');
 await p.reload();await waitStatus(/上次記住的檔案 App 位置.*iCloud Drive／Downloads/);assert.equal(await p.locator('.card').count(),0,'Locator never reopens a file');
 await copy('複製路徑','iCloud Drive／Downloads');
 await shot('webkit-folder-path-reopen.png',['#folder-path-display','#pick-folder']);
 await select(roots[1],'source-1');await waitFolder(/Downloads · 1 份/);await noCopy();await at('sop-storage').locator('summary').click();
 assert.doesNotMatch(await status(),/iCloud Drive/);assert.equal(await at('mobile-folder-provider').inputValue(),'');assert.ok(await at('confirm-mobile-folder').isVisible());
 await noCopy();
 // A same-name folder is not automatically the old location. User selects the actual other provider.
 await at('mobile-folder-provider').selectOption('iphone');await at('save-mobile-folder').click();await waitStatus(/我的 iPhone／Downloads/);
 await select(roots[1],'source-1');await waitFolder(/Downloads · 1 份/);await noCopy();await at('confirm-mobile-folder').click();await waitStatus(/我的 iPhone／Downloads/);
 const otherTab=await context.newPage();await otherTab.goto(origin+prefix);await otherTab.evaluate(()=>localStorage.setItem('sop-mobile-location-v1',JSON.stringify({root:'Downloads',provider:'icloud',relative:'其他／Downloads',location:'iCloud Drive／其他／Downloads'})));await at('copy-folder-path').waitFor({state:'hidden'});await noCopy();
 assert.ok(await at('confirm-mobile-folder').isVisible(),'A different tab cannot silently rebind the selected folder');
 await noCopy();await otherTab.close();await p.bringToFront();
 await at('mobile-folder-provider').selectOption('iphone');await at('save-mobile-folder').click();await waitStatus(/我的 iPhone／Downloads/);
 await select(roots[2],'source-2');await waitFolder(/Other · 1 份/);await noCopy();
 assert.equal(await at('confirm-mobile-folder').isVisible(),false);assert.doesNotMatch(await status(),/Downloads/);
 await noCopy();assert.equal(JSON.parse(await state()).location,'我的 iPhone／Downloads');
 await p.evaluate(()=>{localStorage.setItem('sop-favorites','["keep"]');localStorage.setItem('translator-sentinel','unchanged');});
 await p.locator('[data-storage-clear="folder"]').check();await at('sop-storage-clear').click();await at('sop-storage-apply').click();
 assert.equal(await state(),null);assert.equal(await p.evaluate(()=>localStorage.getItem('sop-favorites')),'["keep"]');assert.equal(await p.evaluate(()=>localStorage.getItem('translator-sentinel')),'unchanged');
 assert.equal(await p.locator('.card').count(),0,'Confirmed folder clear unloads current mobile file list');
 assert.equal(await p.locator('#folder-select option').count(),1,'Confirmed folder clear unloads mobile folder tree');
 assert.equal(await at('copy-folder-path').isVisible(),false);assert.equal(await at('mobile-folder-provider').inputValue(),'');
 assert.equal(await readFile(join(roots[2],'source-2.txt'),'utf8'),'synthetic file 2','Original source file remains intact');
 // A live selected folder can be unloaded even without a persisted path.
 await select(roots[2],'source-2');await p.locator('[data-storage-clear="folder"]').check();await at('sop-storage-clear').click();await at('sop-storage-apply').click();
 assert.equal(await p.locator('.card').count(),0);assert.equal(await state(),null);
 assert.equal(await readFile(join(roots[2],'source-2.txt'),'utf8'),'synthetic file 2');
 assert.deepEqual(await p.evaluate(()=>copyObservations.map(x=>x.value)),['iCloud Drive／Downloads'],'After reload only previously confirmed logical location is copied; relative names never are');
 assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
 await context.close();console.log('Actual iPhone WebKit Files app logical location, clipboard, same-name confirmation and local-only clear passed');
}finally{await scratch.close();}
