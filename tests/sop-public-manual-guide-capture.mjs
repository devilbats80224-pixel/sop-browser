// Actual publisher public/manual workflow. No private files, fake translation, or source PDF in artifact.
import {makeScratch,useScratch,closeServer} from './test-scratch.mjs';
import assert from 'node:assert/strict';
import {pdfTool} from './pdf-toolbar-control.mjs';
import {readFile,stat,copyFile,writeFile,mkdir} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {createHash} from 'node:crypto';
import {join,extname,resolve} from 'node:path';
import {createServer} from 'node:http';
import {webkit,chromium,devices} from 'playwright';
const [folder,source,profile,shot]=process.argv.slice(2),root=resolve(folder);
const ios=profile==='webkit',device=ios?'mobile':'desktop',name='amat-dps-200mm-chamber.pdf';
const sha=b=>createHash('sha256').update(b).digest('hex'),original=await readFile(source);
assert.equal(original.length,2892117);assert.equal(sha(original),'4431086f75505db82509604209c2d959cff6cc6fc897aa3b67170e91cb85fc61');
const evidence=[],scratch=await makeScratch('sop-publicguide-'),mount=useScratch(scratch);
const selected=join(mount,'Foamtec');await mkdir(selected);await copyFile(source,join(selected,name));
const assets=new Set(['/sop-browser/index.html','/sop-browser/app.js','/sop-browser/local-reader.js','/sop-browser/style.css','/sop-browser/mobile-pdf.mjs','/sop-browser/pdf.min.mjs','/sop-browser/pdf.worker.min.mjs','/offline-manual-translator/sop-pdf.html','/offline-manual-translator/index.html']);
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css'};
const server=createServer(async(req,res)=>{const raw=new URL(req.url,'http://127.0.0.1').pathname,p=raw.endsWith('/')?raw+'index.html':raw;if(!assets.has(p)||req.method!=='GET')return res.writeHead(404).end();try{const f=join(root,p),size=(await stat(f)).size;res.writeHead(200,{'content-type':mime[extname(f)],'content-length':size});createReadStream(f).pipe(res);}catch{res.writeHead(404).end();}});
let browser;scratch.prepare(()=>browser?.close(),()=>closeServer(server));
try{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 browser=await (ios?webkit:chromium).launch();const c=await browser.newContext(ios?devices['iPhone 13']:{viewport:{width:1280,height:840}});
 await c.addInitScript(()=>Object.defineProperty(window,'showDirectoryPicker',{value:undefined,configurable:true}));
 const outside=[];await c.route(/^https?:/u,r=>r.request().url().startsWith(base+'/')&&r.request().method()==='GET'?r.continue():(outside.push(r.request().method()),r.abort()));
 const p=await c.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.name));
 async function capture(file,target,extras=[],clean=false){
  await target.scrollIntoViewIfNeeded();const v=p.viewportSize(),bounds=[];
  for(const t of [target,...extras]){const b=await t.boundingBox();assert.ok(b&&v&&b.x>=0&&b.y>=0&&b.x+b.width<=v.width+2&&b.y+b.height<=v.height+2,'actual visible '+file);const hit=await t.evaluate(e=>{const r=e.getBoundingClientRect(),h=e.ownerDocument.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return h===e||e.contains(h);});assert.ok(hit,'actual control unobscured '+file);bounds.push(b);}
  if(!clean)await p.evaluate(b=>{const e=document.createElement('div');e.id='guide-callout';Object.assign(e.style,{position:'fixed',zIndex:'2147483647',pointerEvents:'none',border:'3px solid #c92026',borderRadius:'5px',boxSizing:'border-box',left:Math.max(0,b.x-2)+'px',top:Math.max(0,b.y-2)+'px',width:(b.width+4)+'px',height:(b.height+4)+'px'});document.body.append(e);},bounds[0]);
  const png=await p.screenshot({scale:'css',animations:'disabled'});await p.evaluate(()=>document.getElementById('guide-callout')?.remove());assert.ok(png.length>9000);await writeFile(join(shot,file),png,{flag:'wx'});
  evidence.push({file,sha256:sha(png),bytes:png.length,dimensions:[png.readUInt32BE(16),png.readUInt32BE(20)],control:bounds[0],controls:bounds});
 }
 await p.goto(base+'/sop-browser/index.html');
 assert.equal(profile,'desktop');
 if(ios){await p.locator('#folder-files').dispatchEvent('cancel');await capture('01-fallback-mobile.png',p.locator('#pick-files'));const [chooser]=await Promise.all([p.waitForEvent('filechooser'),p.locator('#pick-files').click()]);await chooser.setFiles(join(mount,name));}
 else{const [chooser]=await Promise.all([p.waitForEvent('filechooser'),p.locator('#pick-folder').click()]);await chooser.setFiles(selected);}
 await p.locator('.card[data-card^="pdf-"]').waitFor();assert.equal(await p.locator('.card').count(),1);
 await p.locator('#query').fill(name);assert.equal(await p.locator('.card').count(),1);await capture('02-search-'+device+'.png',p.locator('#query'));
 const star=p.locator('.card[data-card^="pdf-"] .star');await capture('04-favorite-'+device+'.png',star);await star.click();assert.equal(await star.getAttribute('aria-pressed'),'true');
 assert.equal(await p.locator('#remembered-folder').isVisible(),false);await p.locator('#sop-storage > summary').click();const support=p.locator('#sop-storage-indexeddb');await support.waitFor();assert.match(await support.textContent(),/不支援記住 SOP 資料夾/);await capture('04-folder-support-'+device+'.png',support);
 assert.deepEqual(outside,[]);assert.deepEqual(errors,[]);assert.equal(evidence.length,3);assert.ok((await p.locator('body').innerText()).includes('Foamtec'));
 await writeFile(join(shot,profile+'-capture.json'),JSON.stringify({schema:'sop-actual-public-publisher-guide-v1',commit:process.env.GITHUB_SHA,publicSource:'foamtec-01',sourceSHA:sha(original),sourceBytes:original.length,physicalPhone:false,evidence,listingOnly:true,actualPublisherFolder:'Foamtec',completeTranslationClaim:false,outward:0},null,2),{flag:'wx'});
 console.log(JSON.stringify({profile,actualPublicSource:true,listingOnly:true,actualPublisherFolder:'Foamtec',outward:0,captures:evidence.length}));
}finally{await scratch.close();}
