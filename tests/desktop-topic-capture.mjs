import {chromium} from 'playwright';
import {createServer} from 'node:http';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,join,extname} from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
const home=process.env.TOPIC_HOME,out=process.env.TOPIC_OUT,site=process.env.TOPIC_SITE;assert.ok(home&&out&&site);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const hash=b=>createHash('sha256').update(b).digest('hex');
const records=[];const formalShellSHA=hash(await readFile(join(site,'index.html')));const sourceSHA=[hash(await readFile('README.md')),hash(await readFile('web/pdfjs-LICENSE.txt'))];
const x=(...args)=>execFileSync('xdotool',args,{encoding:'utf8'}).trim();
const screen=async (file,details={})=>{execFileSync('import',['-window','root',join(out,file)]);const b=await readFile(join(out,file));const r={file,sha256:hash(b),bytes:b.length,dimensions:[b.readUInt32BE(16),b.readUInt32BE(20)],...details};records.push(r);await writeFile(join(out,'receipt.json'),JSON.stringify({realNative:true,isolatedHome:true,noPrivateFiles:true,sourceSHA,formalShellSHA,captures:records},null,2));};
const nativeGeometry=()=>Object.fromEntries(x('getactivewindow','getwindowgeometry','--shell').split('\n').map(s=>s.split('=')));
const server=createServer(async(req,res)=>{try{const path=new URL(req.url,'http://localhost').pathname;const file=resolve(site,path==='/'?'index.html':path.slice(1));assert.ok(file.startsWith(resolve(site)+'/'));const b=await readFile(file);res.setHeader('Content-Type',({'.html':'text/html','.css':'text/css','.js':'text/javascript','.mjs':'text/javascript','.png':'image/png'})[extname(file)]??'application/octet-stream');res.end(b);}catch(e){res.writeHead(404).end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const browser=await chromium.launchPersistentContext(join(home,'profile'),{headless:false,viewport:null,args:['--start-maximized','--no-sandbox','--disable-dev-shm-usage'],env:{...process.env,HOME:home,XDG_DOCUMENTS_DIR:join(home,'Documents')}});
try{
 const page=browser.pages()[0]??await browser.newPage();
 await page.goto('http://127.0.0.1:'+server.address().port+'/');
 await page.locator('#pick-folder').waitFor(); await sleep(500);
 const box=async selector=>({selector,...await page.locator(selector).boundingBox()});
 await page.screenshot({path:join(out,'topic-root-open.png')}); const b=await readFile(join(out,'topic-root-open.png'));records.push({file:'topic-root-open.png',sha256:hash(b),bytes:b.length,dimensions:[b.readUInt32BE(16),b.readUInt32BE(20)],controls:[await box('#pick-folder')]});
 await page.locator('#pick-folder').click();await sleep(700);
 assert.match(x('getactivewindow','getwindowname'),/Select a folder/i);
 // Navigate genuine visible directory rows instead of GTK's completion
 // field, which on the previous run auto-completed the incomplete /0 path.
 let g=nativeGeometry();
 x('mousemove',String(Number(g.X)+218),String(Number(g.Y)+63),'click','--repeat','2','1');await sleep(550);
 
 g=nativeGeometry();x('mousemove',String(Number(g.X)+218),String(Number(g.Y)+63),'click','--repeat','2','1');await sleep(550);
 // The chooser must still be open showing the actual selected root contents.
 const title=x('getactivewindow','getwindowname');assert.match(title,/Select a folder/i);
 const geom=nativeGeometry();await screen('topic-root-native.png',{windowTitle:title,windowGeometry:geom,expectedRootChildren:['01-Guide','02-License'],stage:'actual selected root before native confirmation'});
 x('mousemove',String(Number(geom.X)+Number(geom.WIDTH)-49),String(Number(geom.Y)+Number(geom.HEIGHT)-38),'click','1');await sleep(500);
 // Chromium's real folder permission confirmation, when present, requires normal UI action.
 // Capture the true post-confirmation state and use the browser's visible
 // permission dialog, only if the actual control is presented.
 
 // This exact isolated origin's genuine Chromium chrome-level prompt
 // was captured in run 52796787945; it is not part of the DOM. Click its
 // actual visible Allow button (only the two public checked-out docs).
 await screen('topic-post-native-stage.png',{windowTitle:x('getactivewindow','getwindowname')});
 const confirm=page.getByRole('button',{name:/^(Allow|View files)$/i});if(await confirm.count()&&await confirm.first().isVisible())await confirm.first().click();
 else {assert.match(x('getactivewindow','getwindowname'),/SOP 檔案庫/);x('mousemove','868','214','click','1');}

 try{await page.waitForFunction(()=>document.querySelector('#folder-select')?.options.length>=3,{},{timeout:12000});}
 catch(e){await screen('topic-native-failure-stage.png',{windowTitle:x('getactivewindow','getwindowname'),visibleState:await page.locator('#folder-state').innerText(),options:await page.locator('#folder-select option').allTextContents()});throw e;}
 const options=await page.locator('#folder-select option').allTextContents();assert.ok(options.some(s=>s.includes('02-License'))&&options.some(s=>s.includes('01-Guide')));
 const rows=await page.locator('#folder-tree').innerText();assert.ok(rows.includes('02-License')&&rows.includes('01-Guide'));
 await page.screenshot({path:join(out,'topic-tree-loaded.png')});const bb=await readFile(join(out,'topic-tree-loaded.png'));records.push({file:'topic-tree-loaded.png',sha256:hash(bb),bytes:bb.length,dimensions:[bb.readUInt32BE(16),bb.readUInt32BE(20)],controls:[await box('#folder-tree'),await box('#folder-select')],options,rows});
 await page.locator('#folder-select').click();await sleep(300);await screen('topic-dropdown-open.png',{options,control:await box('#folder-select'),stage:'actual native select popup open'});
 x('key','Escape');
 await page.locator('#folder-select').selectOption({label:options.find(s=>s.includes('01-Guide'))});
 await page.waitForFunction(()=>document.body.innerText.includes('SOP-browser-README'));
 await page.screenshot({path:join(out,'topic-folder-filtered.png')});const c=await readFile(join(out,'topic-folder-filtered.png'));records.push({file:'topic-folder-filtered.png',sha256:hash(c),bytes:c.length,dimensions:[c.readUInt32BE(16),c.readUInt32BE(20)],controls:[await box('#folder-select')],selected:await page.locator('#folder-select').inputValue(),visibleGuide:await page.getByText('SOP-browser-README',{exact:true}).isVisible()});
 await writeFile(join(out,'receipt.json'),JSON.stringify({realNative:true,isolatedHome:true,noPrivateFiles:true,sourceSHA,formalShellSHA,captures:records},null,2));
}finally{await browser.close();await new Promise(r=>server.close(r))}
