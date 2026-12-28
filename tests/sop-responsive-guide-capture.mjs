import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {createServer} from 'node:http';
import {readFile,mkdir,readdir,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {pdfTool} from './pdf-toolbar-control.mjs';
const out=resolve(process.env.SOP_CAPTURE_DIR),stage=resolve('pages-output'),folder=join(out,'synthetic-folder'),fixture=join(folder,'示範設備','示範機型');
await mkdir(out,{recursive:true});assert.deepEqual(await readdir(out),[]);
const captures=[],sources=JSON.parse(await readFile(join(stage,'build.json'),'utf8')),H=b=>createHash('sha256').update(b).digest('hex');
await mkdir(fixture,{recursive:true});
const gen=spawnSync('python3',['tests/make_demo.py',fixture],{encoding:'utf8'});assert.equal(gen.status,0);
const txt=join(fixture,'教學示範清潔.txt');await writeFile(txt,'教學示範：確認安全狀態。');
const assets=new Map([['','index.html'],...Object.keys(sources.sha256).map(name=>[name,name])]),prefix='/sop-browser/';
const server=createServer(async(req,res)=>{try{const p=new URL(req.url,'http://127.0.0.1').pathname,k=p.startsWith(prefix)?assets.get(p.slice(prefix.length)):null;if(req.method!=='GET'||!k)return res.writeHead(404).end();const b=await readFile(join(stage,k));res.writeHead(200,{'content-type':k.endsWith('.html')?'text/html; charset=utf-8':k.endsWith('.css')?'text/css':k.endsWith('.png')?'image/png':k.endsWith('.webmanifest')?'application/manifest+json':'text/javascript'}).end(b);}catch{res.writeHead(500).end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const responsive=[];
try{for(const [mode,mobile,engine,width] of [['desktop',false,chromium,1280],...[[chromium,'chromium'],[webkit,'webkit']].flatMap(([browser,name])=>[320,375,390,430].map(w=>[name+'-'+w,true,browser,w]))]){
 const browser=await engine.launch();let context;
 try{context=await browser.newContext({...mobile?{viewport:{width,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1}:{viewport:{width:1280,height:840}},serviceWorkers:'block'});
 let outward=0;const errors=[];
 if(!mobile)await context.addInitScript(()=>Object.defineProperty(window,'showDirectoryPicker',{value:undefined,configurable:true}));
 await context.route(/^https?:/,r=>{if(r.request().url().startsWith(origin+prefix))return r.continue();outward++;return r.abort();});
 const p=await context.newPage();p.on('pageerror',e=>errors.push(e.name));await p.goto(origin+prefix);
 async function shot(file,target,label){
  if(mobile||file!=='03-preview')return;
  await target.scrollIntoViewIfNeeded();let b=await target.boundingBox();const v=p.viewportSize();assert.ok(b&&v);
  if(b.y<25||b.y+b.height>v.height-5){await target.evaluate(el=>el.scrollIntoView({block:'center',inline:'nearest'}));b=await target.boundingBox();}
  assert.ok(b&&b.x>=0&&b.y>=0&&b.x+b.width<=v.width+2&&b.y+b.height<=v.height+2,'visible callout '+file);
  await p.evaluate(({b,label})=>{const box=document.createElement('div');box.id='guide-callout';Object.assign(box.style,{position:'fixed',zIndex:'2147483647',pointerEvents:'none',boxSizing:'border-box',border:'3px solid #c92026',borderRadius:'6px',left:Math.max(0,b.x-2)+'px',top:Math.max(0,b.y-2)+'px',width:(b.width+4)+'px',height:(b.height+4)+'px'});const tag=document.createElement('span');Object.assign(tag.style,{position:'absolute',left:'0',top:b.y<28?'calc(100% + 2px)':'-22px',background:'#c92026',color:'#fff',font:'bold 12px sans-serif',padding:'2px 4px',whiteSpace:'nowrap'});tag.textContent=label;box.append(tag);document.body.append(box);},{b,label});
  const name=file+'-'+mode+'.png',png=await p.screenshot({scale:'css',animations:'disabled'});await p.evaluate(()=>document.getElementById('guide-callout')?.remove());assert.ok(png.length>9000);await writeFile(join(out,name),png,{flag:'wx'});
  captures.push({name,sha256:H(png),bytes:png.length,dimensions:[png.readUInt32BE(16),png.readUInt32BE(20)],mode});
 }
 async function folderShot(name,selectors){
  if(mode!=='webkit-390'||!process.env.SOP_FOLDER_CAPTURE_DIR)return;
  const dest=process.env.SOP_FOLDER_CAPTURE_DIR;await mkdir(dest,{recursive:true});
  await p.evaluate(()=>document.fonts?.ready.then(()=>undefined));
  const controls=await p.evaluate(selectors=>selectors.map(selector=>{const e=document.querySelector(selector),b=e.getBoundingClientRect();return {selector,x:b.x+scrollX,y:b.y+scrollY,width:b.width,height:b.height};}),selectors);
  const png=await p.screenshot({path:join(dest,name),fullPage:true,animations:'disabled',scale:'css'});
  const dimensions=[png.readUInt32BE(16),png.readUInt32BE(20)];
  assert.ok(controls.every(b=>b.width>0&&b.height>0&&b.x>=0&&b.y>=0&&b.x+b.width<=dimensions[0]+1&&b.y+b.height<=dimensions[1]+1),'Exact screenshot control bounds');
  await writeFile(join(dest,name+'.json'),JSON.stringify({name,sha256:H(png),bytes:png.length,dimensions,controls}));
 }
 await shot('01-select',p.locator('#pick-folder'),'① 選擇資料夾');
 await folderShot('webkit-select.png',['#pick-folder']);
 if(mobile){await p.locator('#folder-more > summary').click();const [c]=await Promise.all([p.waitForEvent('filechooser'),p.locator('#pick-files').click()]);await c.setFiles([join(fixture,'demo-sop.pdf'),txt]);}
 else{const [c]=await Promise.all([p.waitForEvent('filechooser'),p.locator('#pick-folder').click()]);await c.setFiles(folder);}
 await p.locator('.card[data-card^="pdf-"]').waitFor();assert.ok(await p.locator('.card').count()>=2);
 await p.locator('#query').fill('demo-sop.pdf');assert.equal(await p.locator('.card').count(),1);
 if(mobile){assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),width,mode+' listing overflow');}
 await shot('02-search',p.locator('#query'),'② 搜尋文件');
 await p.locator('.card[data-card^="pdf-"] button.open').click();await p.locator('.pdf-viewer[data-rendered-page="1"]').waitFor();
 const fit=await pdfTool(p,'button','適合整頁');await shot('03-preview',fit,'③ 適合整頁');if(mobile){await fit.tap();assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),width,mode+' preview overflow');}else await fit.click();
 await p.locator('#minimize').click();await p.locator('.card[data-card^="pdf-"] .star').waitFor();
 if(mobile){
  await p.locator('#query').fill('');await p.locator('.card').filter({hasText:'教學示範清潔'}).locator('button.open').click();
  await p.locator('#preview-title').waitFor();await p.locator('#minimize').click();
  assert.equal(await p.locator('.dock-tab').count(),2);
  const full=await p.locator('.dock-tab .tab-open').evaluateAll(nodes=>nodes.map(n=>({client:n.clientWidth,scroll:n.scrollWidth,max:getComputedStyle(n).maxWidth})));
  assert.ok(full.every(q=>q.client>=q.scroll-1&&q.max==='none'),'Mobile dock names must remain readable');
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),width);
  await p.getByRole('button',{name:/切換到 demo-sop/}).click();await p.locator('.pdf-viewer[data-rendered-page="1"]:visible').waitFor();await p.locator('#minimize').click();
  await p.locator('#query').fill('demo-sop.pdf');
 }

 const star=p.locator('.card[data-card^="pdf-"] .star');await shot('04-favorite',star,'④ 收藏');await star.click();assert.equal(await p.locator('.card[data-card^="pdf-"] .star').getAttribute('aria-pressed'),'true');
 assert.equal(await p.locator('#remember-folder').count(),0);
 await p.locator('#sop-storage > summary').click();const support=p.locator('#sop-storage-indexeddb');await support.waitFor();if(!mobile)assert.match(await support.textContent(),/無法記住資料夾存取授權/);
 await shot('04-folder-support',support,'④ 本機設定');
 if(!mobile||mode==='webkit-390'){
  await p.locator('#folder-path-input').fill('/Volumes/Synthetic/SOP');
  await p.locator('#save-folder-path').click();
  assert.equal(await p.evaluate(()=>localStorage.getItem('sop-manual-path-v1')),'/Volumes/Synthetic/SOP');
  assert.match(await p.locator('#folder-path-status').textContent(),mobile?/尚未核對為目前資料夾/:/目前資料夾/);
  await folderShot('webkit-folder-path-settings.png',['#folder-path-input','#save-folder-path']);
  await p.reload();await p.locator('#folder-path-display').waitFor();
  assert.match(await p.locator('#folder-path-status').textContent(),/尚未核對為目前資料夾/);
  assert.equal(await p.locator('.card').count(),0,'Manual path cannot reopen or read a source');
  await folderShot('webkit-folder-path-reopen.png',['#folder-path-display','#pick-folder']);
  await p.locator('#sop-storage > summary').click();
  assert.ok(await p.locator('#save-folder-path').isDisabled());
  if(!mobile){await p.locator('#folder-files').setInputFiles(folder);await p.locator('.card').first().waitFor();assert.match(await p.locator('#folder-path-status').textContent(),/尚未核對為目前資料夾/);}
  await p.locator('[data-storage-clear="folder"]').check();await p.locator('#sop-storage-clear').click();await p.locator('#sop-storage-apply').click();
  assert.equal(await p.evaluate(()=>localStorage.getItem('sop-manual-path-v1')),null);
 }
 assert.equal(outward,0);assert.deepEqual(errors,[]);responsive.push({mode,width,actualFileSelection:true,actualSearch:true,actualFit:true,actualFavorite:true,outward:0});
 }finally{await context?.close();await browser.close();}
}}finally{await new Promise(r=>server.close(r));}
await writeFile(join(out,'capture.json'),JSON.stringify({schema:'sop-browser-dual-synthetic-screenshots-v1',source:sources,syntheticOnly:true,externalRequests:0,physicalPhone:false,responsive,captures},null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({actualCaptured:captures.length,syntheticOnly:true,externalRequests:0}));
