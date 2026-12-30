import assert from 'node:assert/strict';
import {createServer} from 'node:http';import {createHash} from 'node:crypto';
import {readFile,mkdir,writeFile,unlink,realpath} from 'node:fs/promises';import {join} from 'node:path';
import {spawnSync} from 'node:child_process';import {chromium,devices} from 'playwright';
const [stage,home,out]=process.argv.slice(2),H=b=>createHash('sha256').update(b).digest('hex');
const dir=await realpath(join(home,'Documents','SOP-Public')),pdf=join(dir,'amat-dps-200mm-chamber.pdf'),source=await readFile(pdf);
assert.equal(H(source),'4431086f75505db82509604209c2d959cff6cc6fc897aa3b67170e91cb85fc61');
const record={schema:'sop-real-public-path-search-v1',commit:process.env.GITHUB_SHA,base:'d4b714819cda5dfa2c6d2a56ec4a0dd627d3ce63',sourceSHA:H(source),actualCompletePath:dir,publicSampleOnly:true,isolatedHome:true,noPrivateFiles:true,actualNativeChooser:true,physicalPhone:false,sourceApp:JSON.parse(await readFile(join(stage,'build.json'),'utf8')).sha256,captures:[],externalRequests:0};
const server=createServer(async(req,res)=>{try{const p=new URL(req.url,'http://localhost').pathname;const f=p==='/'?'index.html':p.slice(1);if(!/^[a-z0-9.-]+$/i.test(f))return res.writeHead(404).end();res.writeHead(200,{'content-type':f.endsWith('.mjs')||f.endsWith('.js')?'text/javascript':f.endsWith('.html')?'text/html; charset=utf-8':f.endsWith('.css')?'text/css':f.endsWith('.png')?'image/png':'application/json'});res.end(await readFile(join(stage,f)));}catch{res.writeHead(404).end();}});await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
const wait=ms=>new Promise(r=>setTimeout(r,ms));function cmd(program,...a){const p=spawnSync(program,a,{encoding:'utf8',timeout:15000});if(p.error||p.status!==0)throw Error(program+' failed: '+String(p.stderr??'').slice(0,200));return p.stdout.trim();}
const key=(...a)=>cmd('xdotool','key','--clearmodifiers',...a);function active(){const id=cmd('xdotool','getactivewindow');return {id,title:cmd('xdotool','getwindowname',id),geometry:cmd('xdotool','getwindowgeometry','--shell',id)};}
async function modal(){for(let i=0;i<40;i++){try{const w=active();if(/select|choose|open|folder|file|directory/i.test(w.title)&&!/SOP 檔案庫|Chromium|Chrome/i.test(w.title))return w;}catch{}await wait(200);}throw Error('Actual OS picker window did not activate');}
async function clickText(words){const temporary=join(out,'ocr-temp.png');cmd('import','-window','root',temporary);let result;try{result=cmd('tesseract',temporary,'stdout','tsv');}catch{return false;}finally{await unlink(temporary).catch(()=>{});}const entries=result.split('\n').slice(1).map(l=>l.split('\t')).filter(a=>a.length>=12&&a[0]==='5'),match=entries.find(a=>words.test(a[11]));if(!match)return false;cmd('xdotool','mousemove',String(Math.round(Number(match[6])+Number(match[8])/2)),String(Math.round(Number(match[7])+Number(match[9])/2)),'click','1');return true;}
async function choose(page,selector){
 await page.bringToFront();void page.locator(selector).click().catch(()=>{});const w=await modal();key('ctrl+l');await wait(200);cmd('xdotool','type','--clearmodifiers','--delay','5',dir);await wait(300);assert.equal(active().id,w.id);key('Return');await wait(850);
 if(active().id===w.id){let clicked=await clickText(/^(Open|Select|Choose)$/i);if(!clicked){const geom=Object.fromEntries(w.geometry.split('\n').map(s=>s.split('=')));cmd('xdotool','mousemove',String(+geom.X + +geom.WIDTH-49),String(+geom.Y + +geom.HEIGHT-38),'click','1');}await wait(900);}
 for(let i=0;i<6;i++){await clickText(/^(Allow|View)$/i);if(await page.locator('.card').count())break;await wait(500);}
 await page.locator('.card').waitFor({timeout:15000});assert.match(await page.locator('#folder-state').textContent(),/SOP-Public/);
}
async function shot(p,file,selectors,metadata={}){
 const v=p.viewportSize();assert.ok(v);const controls=[];
 for(const selector of selectors){const e=p.locator(selector).first();await e.waitFor({state:'visible'});const b=await e.boundingBox();assert.ok(b&&b.x>=0&&b.y>=0&&b.x+b.width<=v.width+2&&b.y+b.height<=v.height+2,selector+' outside visible full frame');controls.push({selector,...b});}
 const b=await p.screenshot({scale:'css',animations:'disabled'});await writeFile(join(out,file),b);record.captures.push({file,sha256:H(b),bytes:b.length,dimensions:[b.readUInt32BE(16),b.readUInt32BE(20)],controls,...metadata});
}
const env={...process.env,HOME:home,XDG_CONFIG_HOME:join(home,'.config'),XDG_CACHE_HOME:join(home,'.cache'),XDG_DATA_HOME:join(home,'.local','share'),LANG:'en_US.UTF-8',LC_ALL:'en_US.UTF-8'};
let context,browser;
try{
 context=await chromium.launchPersistentContext(join(home,'profile'),{headless:false,env,args:['--no-first-run','--disable-default-apps','--disable-features=Translate','--start-maximized','--window-size=1440,1000'],viewport:{width:1280,height:840},locale:'en-US',serviceWorkers:'block',acceptDownloads:true});
 await context.grantPermissions(['clipboard-read','clipboard-write'],{origin:base});await context.route('**/*',r=>r.request().url().startsWith(base)||/^(blob:|data:)/.test(r.request().url())?r.continue():(record.externalRequests++,r.abort()));
 const p=context.pages()[0]??await context.newPage();await p.goto(base+'/');assert.equal(await p.evaluate(()=>typeof showDirectoryPicker),'function');
 await choose(p,'#pick-folder');await p.locator('#sop-storage > summary').click();await p.locator('#folder-path-input').fill(dir);await p.locator('#save-folder-path').waitFor({state:'visible'});await p.waitForFunction(()=>!document.querySelector('#save-folder-path').disabled);
 await p.locator('#folder-path-input').scrollIntoViewIfNeeded();await shot(p,'sop-real-path-entry-desktop.png',['#folder-path-input','#save-folder-path'],{inputValue:await p.locator('#folder-path-input').inputValue()});assert.equal(await p.locator('#folder-path-input').inputValue(),dir);
 await p.locator('#save-folder-path').click();await p.getByText('已儲存路徑。',{exact:true}).waitFor();await p.waitForFunction(path=>document.querySelector('#folder-path-status')?.textContent.includes(path),dir);
 // A normal same-entry native picker is the reselect route for a currently
 // authorized folder; preserve the real saved path and test actual clipboard.
 await p.locator('#folder-path-status').scrollIntoViewIfNeeded();await shot(p,'sop-real-path-saved-desktop.png',['#folder-path-status','#copy-folder-path','#folder-path-result'],{savedText:await p.locator('#folder-path-status').innerText(),savedResult:await p.locator('#folder-path-result').innerText()});
 await p.locator('#copy-folder-path').click();assert.equal(await p.evaluate(()=>navigator.clipboard.readText()),dir);record.copyReadback=true;await p.locator('#sop-storage > summary').click();
 await p.locator('#pick-folder').scrollIntoViewIfNeeded();await shot(p,'sop-real-path-reselect-desktop.png',['#pick-folder','#folder-path-status'],{button:await p.locator('#pick-folder').innerText(),pathText:await p.locator('#folder-path-status').innerText()});
 await choose(p,'#pick-folder');await p.waitForFunction(path=>document.querySelector('#folder-path-status')?.textContent.includes(path),dir);await p.locator('#folder-path-status').scrollIntoViewIfNeeded();
 await shot(p,'sop-real-path-reselected-desktop.png',['#folder-path-status','#copy-folder-path','.card .open'],{pathText:await p.locator('#folder-path-status').innerText(),filename:await p.locator('.card .open').innerText()});
 assert.equal(await p.locator('.card').count(),1);record.sameRealFolderReselected=true;
 await p.locator('#query').fill('amat-dps-200mm-chamber.pdf');assert.equal(await p.locator('.card').count(),1);await shot(p,'sop-real-search-desktop.png',['.search','.card .open'],{input:await p.locator('#query').inputValue(),filename:await p.locator('.card .open').innerText()});
 await context.close();context=null;
 browser=await chromium.launch();const c=await browser.newContext({...devices['Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block'});await c.route('**/*',r=>r.request().url().startsWith(base)||/^(blob:|data:)/.test(r.request().url())?r.continue():(record.externalRequests++,r.abort()));
 const m=await c.newPage();await m.goto(base+'/');await m.locator('#single-files').setInputFiles(pdf);await m.locator('.card').waitFor();await m.locator('#query').fill('amat-dps-200mm-chamber.pdf');assert.equal(await m.locator('.card').count(),1);await m.locator('.search').scrollIntoViewIfNeeded();await shot(m,'sop-real-search-mobile.png',['.search','.card .open'],{input:await m.locator('#query').inputValue(),filename:await m.locator('.card .open').innerText()});await c.close();
 assert.equal(record.externalRequests,0);record.complete=true;
}finally{await context?.close();await browser?.close();await new Promise(r=>server.close(r));await writeFile(join(out,'receipt.json'),JSON.stringify(record,null,2)+'\n');}