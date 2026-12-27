import assert from 'node:assert/strict';
import {readFile,stat,writeFile} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {createHash} from 'node:crypto';
import {join,extname,resolve} from 'node:path';
import {createServer} from 'node:http';
import {webkit,chromium,devices} from 'playwright';
import {pdfTool} from './pdf-toolbar-control.mjs';
const [folder,source,profile,shot]=process.argv.slice(2),root=resolve(folder),ios=profile==='webkit';
const sha=b=>createHash('sha256').update(b).digest('hex'),evidence=[],outside=[],errors=[];
const assets=new Set(['/sop-browser/index.html','/sop-browser/app.js','/sop-browser/local-reader.js','/sop-browser/style.css','/sop-browser/mobile-pdf.mjs','/sop-browser/pdf.min.mjs','/sop-browser/pdf.worker.min.mjs']);
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css'};
const server=createServer(async(req,res)=>{const raw=new URL(req.url,'http://127.0.0.1').pathname,p=raw.endsWith('/')?raw+'index.html':raw;if(!assets.has(p)||req.method!=='GET')return res.writeHead(404).end();try{const f=join(root,p),size=(await stat(f)).size;res.writeHead(200,{'content-type':mime[extname(f)],'content-length':size});createReadStream(f).pipe(res);}catch{res.writeHead(404).end();}});
let browser;
try{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 browser=await (ios?webkit:chromium).launch();const c=await browser.newContext(ios?devices['iPhone 13']:{viewport:{width:1280,height:840}});
 await c.route(/^https?:/u,r=>r.request().url().startsWith(base+'/')&&r.request().method()==='GET'?r.continue():(outside.push(r.request().method()),r.abort()));
 const p=await c.newPage();p.on('pageerror',e=>errors.push(e.name));
 async function capture(file,target){await target.scrollIntoViewIfNeeded();const b=await target.boundingBox(),v=p.viewportSize();assert.ok(b&&b.x>=0&&b.y>=0&&b.x+b.width<=v.width+2&&b.y+b.height<=v.height+2,'actual visible '+file+' '+JSON.stringify(b));const png=await p.screenshot({scale:'css',animations:'disabled'});await writeFile(join(shot,file),png,{flag:'wx'});evidence.push({file,sha256:sha(png),bytes:png.length,dimensions:[png.readUInt32BE(16),png.readUInt32BE(20)],control:b,controls:[b]});}
 await p.goto(base+'/sop-browser/index.html');
 await p.locator('#folder-files').setInputFiles(source);
 await p.locator('.card').first().waitFor();assert.equal(await p.locator('.card').count(),2);
 const select=p.locator('#folder-select');assert.ok((await select.locator('option').allTextContents()).some(x=>x.includes('製程腔體')));
 if(ios){const val=await select.locator('option').filter({hasText:'製程腔體'}).getAttribute('value');await select.selectOption(val);assert.equal(await p.locator('.card').count(),1);await capture(profile+'-classified.png',select);await select.selectOption('');}
 else{const side=p.locator('#folder-tree');const tree=side.getByText('dps-200mm',{exact:true});await tree.click();await side.getByText('製程腔體',{exact:true}).waitFor();await capture(profile+'-classified.png',side.getByText('製程腔體',{exact:true}));await side.getByText('全部資料夾',{exact:true}).click();}
 for(const file of ['foamtec-01','foamtec-07']){await p.locator('.card').filter({hasText:file}).locator('button.open').click();await p.locator('.pdf-viewer[data-rendered-page="1"]:visible').waitFor();if(file==='foamtec-01')await capture(profile+'-minimize.png',p.locator('#minimize'));await p.locator('#minimize').click();}
 assert.equal(await p.locator('.dock-tab').count(),2);await capture(profile+'-dock.png',p.locator('.dock-tab').first());
 await p.getByRole('button',{name:'切換到 foamtec-01'}).click();await p.locator('.pdf-viewer[data-rendered-page="1"]:visible').waitFor();await p.locator('#minimize').click();
 await p.locator('#remember-folder-label').click();assert.match(await p.locator('#folder-label-status').innerText(),/已記住名稱：applied-materials/);await capture(profile+'-remember-name.png',p.locator('#remember-folder-label'));
 await p.reload();await p.locator('#folder-label-hint').waitFor();assert.match(await p.locator('#folder-label-status').innerText(),/上次選取名稱：applied-materials/);assert.equal(await p.locator('.card').count(),0);await capture(profile+'-reselect-name.png',p.locator('#folder-label-status'));
 await p.locator('#forget-folder-label').click();assert.equal(await p.evaluate(()=>localStorage.getItem('sop-folder-label-v1')),null);assert.ok(await p.locator('#folder-label-status').isVisible());assert.match(await p.locator('#folder-label-status').innerText(),/已清除/);
 assert.deepEqual(outside,[]);assert.deepEqual(errors,[]);
 await writeFile(join(shot,profile+'-library-capture.json'),JSON.stringify({schema:'actual-public-classified-library-v1',commit:process.env.GITHUB_SHA,sourceSHA:['4431086f75505db82509604209c2d959cff6cc6fc897aa3b67170e91cb85fc61','47ebfb3224f0748255fbe6187fd5daa26be55b5535c892d8fcaee0adb8b9abef'],physicalPhone:false,folder:'applied-materials',actualFiles:2,actualDock:2,restored:true,labelOnly:true,outward:0,evidence},null,2));
}finally{await browser?.close();await new Promise(r=>server.close(r));}
