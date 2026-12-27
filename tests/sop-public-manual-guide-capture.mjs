// Actual publisher public/manual workflow. No private files, fake translation, or source PDF in artifact.
import {makeScratch,useScratch,closeServer} from './test-scratch.mjs';
import assert from 'node:assert/strict';
import {pdfTool} from './pdf-toolbar-control.mjs';
import {readFile,stat,copyFile,writeFile} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {createHash} from 'node:crypto';
import {join,extname,resolve} from 'node:path';
import {createServer} from 'node:http';
import {webkit,chromium,devices} from 'playwright';
const [folder,source,profile,shot]=process.argv.slice(2),root=resolve(folder);
const ios=profile==='webkit',device=ios?'mobile':'desktop',name='amat-dps-200mm-chamber.pdf';
const sha=b=>createHash('sha256').update(b).digest('hex'),original=await readFile(source);
assert.equal(original.length,2892117);assert.equal(sha(original),'4431086f75505db82509604209c2d959cff6cc6fc897aa3b67170e91cb85fc61');
const evidence=[],scratch=await makeScratch('sop-public-guide-'),mount=useScratch(scratch);
await copyFile(source,join(mount,name));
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
 await capture('01-select-'+device+'.png',p.locator('#pick-folder'));
 if(ios){await p.locator('#folder-files').dispatchEvent('cancel');await capture('01-fallback-mobile.png',p.locator('#pick-files'));const [chooser]=await Promise.all([p.waitForEvent('filechooser'),p.locator('#pick-files').click()]);await chooser.setFiles(join(mount,name));}
 else{const [chooser]=await Promise.all([p.waitForEvent('filechooser'),p.locator('#pick-folder').click()]);await chooser.setFiles(mount);}
 await p.locator('.card[data-card^="pdf-"]').waitFor();assert.equal(await p.locator('.card').count(),1);
 await p.locator('#query').fill(name);assert.equal(await p.locator('.card').count(),1);await capture('02-search-'+device+'.png',p.locator('#query'));
 await p.locator('.card button.open').click();await p.locator('.pdf-viewer[data-rendered-page="1"]').waitFor();
 const fit=await pdfTool(p,'button','適合整頁');await capture('03-preview-'+device+'.png',fit);await fit.click();
 if(!ios)await p.setViewportSize({width:1250,height:650});
 await (await pdfTool(p,'button','適合整頁')).click();
 await capture(profile+'-01-translate.png',await pdfTool(p,'button','翻成中文'));await (await pdfTool(p,'button','翻成中文')).click({timeout:10000});
 await p.locator('.pdf-viewer[data-translated-page="1"] .pdf-paper[data-page="1"] img').waitFor({timeout:140000});
 const rendered=await p.locator('.pdf-viewer').evaluate(async el=>{const a=el.querySelector('.pdf-paper[data-page="1"] canvas'),b=el.querySelector('.pdf-paper[data-page="1"] img');await b.decode();const sample=src=>{const cv=document.createElement('canvas');cv.width=120;cv.height=150;cv.getContext('2d').drawImage(src,0,0,120,150);return cv.toDataURL();};return {page:el.dataset.renderedPage,translationPage:el.dataset.translatedPage,sourceWidth:a.width,targetWidth:b.naturalWidth,changedPixels:sample(a)!==sample(b)};});
 assert.equal(rendered.page,'1');assert.equal(rendered.translationPage,'1');assert.ok(rendered.sourceWidth>200&&rendered.targetWidth>200&&rendered.changedPixels);
 const assertPublicReading=t=>{assert.match(t,/DPS/u);assert.match(t,/腔[室體]/u);};
 const bridge=p.frameLocator('iframe[title="離線 PDF 翻譯引擎"]');
 assertPublicReading(await bridge.locator('#results section').first().locator('[data-side=translation]').innerText());
 await (await pdfTool(p,'button','看原文')).click();await p.locator('.pdf-viewer[data-rendered-page="1"] .pdf-paper[data-page="1"] canvas').waitFor();await (await pdfTool(p,'button','翻成中文')).click();
 await p.locator('#minimize').click();await p.locator('.dock-tab .tab-open').click();await p.locator('.pdf-viewer[data-translated-page="1"] .pdf-paper[data-page="1"] img').waitFor();
 await capture(profile+'-03-workspace.png',await pdfTool(p,'button','翻譯翻譯'));await (await pdfTool(p,'button','翻譯翻譯')).click();assert.equal(await p.locator('iframe[title="離線 PDF 翻譯引擎"]').count(),0);
 const app=p.frameLocator('iframe.translation-app');await app.getByRole('heading',{name:'離線翻譯整份設備文件'}).waitFor({timeout:50000});await app.locator('#file').waitFor({state:'attached'});
 await capture(profile+'-04-file.png',app.locator('#drop'));
 // Same actual offline workflow setting as the existing verified capture. No external provider requested.
 await app.locator('#public-auto').evaluate(el=>{el.checked=false;el.dispatchEvent(new Event('change'));});
 await app.locator('#file').setInputFiles({name,mimeType:'application/pdf',buffer:original});
 await app.locator('#pdf-compare-page').locator('option:enabled').nth(7).waitFor({state:'attached',timeout:140000});
 assert.equal(await app.locator('#results section').count(),8);assertPublicReading(await app.locator('#results section').first().locator('[data-side=translation]').innerText());
 await app.locator('#pdf-compare-page').selectOption('1');await app.locator('#pdf-compare-stage[data-page="1"][data-ready="true"]').waitFor({state:'visible',timeout:30000});
 await capture(profile+'-05-full-preview.png',app.locator('#pdf-compare-range'));await capture(profile+'-06-return.png',p.getByRole('button',{name:'SOP 檔案庫',exact:true}));
 await p.getByRole('button',{name:'SOP 檔案庫',exact:true}).click();await p.locator('.pdf-viewer[data-translated-page="1"] .pdf-paper[data-page="1"] img').waitFor();
 const pageNumber=p.getByRole('spinbutton',{name:'PDF 頁碼',exact:true});assert.equal(await pageNumber.inputValue(),'1');const extras=[pageNumber];
 if(!ios){const divider=p.getByRole('slider',{name:'原文與中文草稿對照',exact:true});await divider.waitFor({state:'visible'});assert.equal(await divider.isEnabled(),true);extras.push(divider);}
 await capture(profile+'-07-restored.png',await pdfTool(p,'button','看原文'),extras,true);
 await p.locator('#minimize').click();if(!ios)await p.setViewportSize({width:1280,height:840});
 const star=p.locator('.card[data-card^="pdf-"] .star');await capture('04-favorite-'+device+'.png',star);await star.click();assert.equal(await star.getAttribute('aria-pressed'),'true');
 assert.equal(await p.locator('#remembered-folder').isVisible(),false);await p.locator('#sop-storage > summary').click();const support=p.locator('#sop-storage-indexeddb');await support.waitFor();assert.match(await support.textContent(),/不支援記住 SOP 資料夾/);await capture('04-folder-support-'+device+'.png',support);
 assert.deepEqual(outside,[]);assert.deepEqual(errors,[]);assert.equal(evidence.length,ios?12:11);
 await writeFile(join(shot,profile+'-capture.json'),JSON.stringify({schema:'sop-actual-public-publisher-guide-v1',commit:process.env.GITHUB_SHA,publicSource:'foamtec-01',sourceSHA:sha(original),sourceBytes:original.length,physicalPhone:false,evidence,originalPage:1,returnedPage:1,workspacePagesObserved:8,completeTranslationClaim:false,actualSelectedPageChangedPixels:true,outward:0},null,2),{flag:'wx'});
 console.log(JSON.stringify({profile,actualPublicSource:true,originalPage:1,returnedPage:1,workspacePagesObserved:8,outward:0,captures:evidence.length}));
}finally{await scratch.close();}
