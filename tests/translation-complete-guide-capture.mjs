import {makeScratch,useScratch,closeServer} from './test-scratch.mjs';
import assert from 'node:assert/strict';
import {pdfTool} from './pdf-toolbar-control.mjs';
import {readFile, stat, copyFile, mkdir, writeFile} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {createHash} from 'node:crypto';
import {join,extname,resolve} from 'node:path';
import {createServer} from 'node:http';
import {webkit,chromium,devices} from 'playwright';
import {readPinnedPeerRuntime,routePinnedPeerRuntime,peerTestOrigin} from './pinned-peer-runtime.mjs';
const [folder,source,profile='webkit',shot]=process.argv.slice(2),root=resolve(folder);
const evidence=[];
const isDps=createHash("sha256").update(await readFile(source)).digest("hex")==="4431086f75505db82509604209c2d959cff6cc6fc897aa3b67170e91cb85fc61";
const scratch=await makeScratch('sop-test-');
const mount=useScratch(scratch);
await copyFile(source,join(mount,'public-manual.pdf'));
const assets=new Set(['/sop-browser/index.html','/sop-browser/app.js','/sop-browser/local-reader.js','/sop-browser/style.css','/sop-browser/mobile-pdf.mjs','/sop-browser/local-pdf-range.mjs','/sop-browser/local-digest.mjs','/sop-browser/local-digest-runtime/sha2.js','/sop-browser/local-digest-runtime/utils.js','/sop-browser/local-digest-runtime/_md.js','/sop-browser/local-digest-runtime/_u64.js','/sop-browser/pdf.min.mjs','/sop-browser/pdf.worker.min.mjs','/offline-manual-translator/sop-pdf.html','/offline-manual-translator/index.html']);
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css'};
const server=createServer(async(req,res)=>{
 const raw=new URL(req.url,'http://127.0.0.1').pathname;const path=raw.endsWith('/')?raw+'index.html':raw;
 if(!assets.has(path)||req.method!=='GET')return res.writeHead(404).end();
 const file=join(root,path);try{const size=(await stat(file)).size;res.writeHead(200,{'content-type':mime[extname(path)],'content-length':size});createReadStream(file).pipe(res);}catch{res.writeHead(404).end();}
});
let browser;
scratch.prepare(()=>browser?.close(),()=>closeServer(server));
try{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const loopback='http://127.0.0.1:'+server.address().port;
 const verifySynthetic=process.env.SOP_REAL_RECEIVER_SMOKE==='1';
 const ios=profile==='webkit';browser=await (ios?webkit:chromium).launch(ios?{}:{executablePath:process.env.CHROME_PATH});
 const c=await browser.newContext({... (ios?devices['iPhone 13']:profile==='android'?devices['Pixel 7']:{viewport:{width:1250,height:650}}),serviceWorkers:'block'});
 const outside=[],runtime=await readPinnedPeerRuntime(join(root,'peer-build.json'),join(root,'offline-manual-translator'));
 const base=peerTestOrigin(runtime,loopback);
 await c.route(/^https?:/u,r=>routePinnedPeerRuntime(runtime,r,{localOrigin:loopback,outside}));
 const p=await c.newPage();const errors=[];
 async function capture(name,target,label,extras=[]){
 if(!shot)return;
 const needed=ios?new Set(['01-translate','03-workspace','04-file','05-full-preview','06-return','07-restored']):new Set(['03-workspace','04-file','05-full-preview','06-return','07-restored']);
 if(!needed.has(name))return;
 await target.scrollIntoViewIfNeeded();const v=p.viewportSize(),targets=[target,...extras],bounds=[];
 for(const t of targets){const b=await t.boundingBox();assert.ok(b&&v&&b.x>=0&&b.y>=0&&b.x+b.width<=v.width+2&&b.y+b.height<=v.height+2,'actual visible '+name);const hit=await t.evaluate(e=>{const r=e.getBoundingClientRect(),h=e.ownerDocument.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return h===e||e.contains(h);});assert.equal(hit,true,'actual unobscured '+name);bounds.push(b);}
 // Exact original result view is clean: guide HTML owns its simultaneous numeric markers.
 // Single-action frames only; captions already name the action, so no text tag covers an adjacent control.
 if(name!=='07-restored')await p.evaluate(({b})=>{const el=document.createElement('div');el.id='guide-callout';Object.assign(el.style,{position:'fixed',zIndex:'2147483647',pointerEvents:'none',border:'3px solid #c92026',borderRadius:'5px',boxSizing:'border-box',left:Math.max(0,b.x-2)+'px',top:Math.max(0,b.y-2)+'px',width:(b.width+4)+'px',height:(b.height+4)+'px'});document.body.append(el);},{b:bounds[0]});
 const png=await p.screenshot({scale:'css',animations:'disabled'});await p.evaluate(()=>document.getElementById('guide-callout')?.remove());assert.ok(png.length>9000);const file=profile+'-'+name+'.png';await writeFile(join(shot,file),png,{flag:'wx'});evidence.push({file,sha256:createHash('sha256').update(png).digest('hex'),bytes:png.length,dimensions:[png.readUInt32BE(16),png.readUInt32BE(20)],control:bounds[0],controls:bounds});}
p.on('pageerror',e=>errors.push(String(e)));p.on('crash',()=>console.error('Browser renderer crashed'));
 await p.goto(base+'/sop-browser/index.html');
 await p.locator('#folder-files').setInputFiles(mount);
 await p.locator('.card button.open').click();
 await p.locator('.pdf-viewer[data-rendered-page="1"]').waitFor();
 await (await pdfTool(p,'button','下一頁')).click();
 await p.locator('.pdf-viewer[data-rendered-page="2"]').waitFor();
 await (await pdfTool(p,'button','適合整頁')).click();
 const orig=await p.locator('.pdf-paper[data-page="2"] canvas').evaluate(a=>{
  const r=a.getBoundingClientRect(), stage=a.closest('.pdf-stage').getBoundingClientRect();
  return r.height>100&&r.top>=stage.top-1&&r.bottom<=stage.bottom+1&&r.right<=stage.right+1;
 });
 const start=performance.now();
 await capture('01-translate',await pdfTool(p,'button','翻成中文'),'翻成中文');await (await pdfTool(p,'button','翻成中文')).click({timeout:10000});
 await p.locator('.pdf-viewer[data-translated-page="2"] .pdf-paper[data-page="2"] img').waitFor({timeout:140000});
 const rendered=await p.locator('.pdf-viewer').evaluate(async el=>{
  const a=el.querySelector('.pdf-paper[data-page="2"] canvas'),b=el.querySelector('.pdf-paper[data-page="2"] img');
  await b.decode();
  const panel=el.closest('#preview').getBoundingClientRect(), stage=el.querySelector('.pdf-stage').getBoundingClientRect();
  const fits=src=>{const r=src.getBoundingClientRect();return r.height>100&&r.bottom<=Math.min(panel.bottom,stage.bottom)+1&&r.right<=stage.right+1;};
  const translatedFits=fits(b);
  const w=120,h=150, sample=src=>{const cv=document.createElement('canvas');cv.width=w;cv.height=h;cv.getContext('2d').drawImage(src,0,0,w,h);return cv.toDataURL();};
  return {sourceWidth:a.width,zhWidth:b.naturalWidth,page:el.dataset.renderedPage,translationPage:el.dataset.translatedPage,translatedFits,changedPixels:sample(a)!==sample(b)};
 });
 assert.equal(rendered.page,'2');assert.equal(rendered.translationPage,'2');assert.ok(rendered.sourceWidth>200&&rendered.zhWidth>200);assert.equal(rendered.changedPixels,true);
 rendered.originalFits=orig;
 assert.equal(rendered.originalFits,true,'original PDF page must fit the visible panel');
 assert.equal(rendered.translatedFits,true,'Chinese preview must fit the visible panel');
 const p2ReadyMs=Math.round(performance.now()-start);
 if(verifySynthetic){
  const bridge=p.frameLocator('iframe[title="離線 PDF 翻譯引擎"]');
  const reading=await bridge.locator('#results section').nth(1).locator('[data-side=translation]').innerText();
  assert.match(reading,/(?:關閉|關上|關緊)\s*閥(?:門)?/u,'real translation engine must retain the requested action');
  assert.doesNotMatch(reading,/Close the valve/iu,'original English must not be the result');
 }

 function assertDpsP2(text){
   assert.match(text,/腔體刷洗預防保養流程/u);
   assert.match(text,/步驟 1：[\s\S]*按照正確程序與安全規範/u);
   assert.match(text,/步驟 4：[\s\S]*HT4754 UltraSOLV® 海綿/u);
   assert.doesNotMatch(text,/Using proper procedures|Place HT4754|CHAMBER SCRUB PM PROCEDURE/u);
 }
 if(isDps){
  const bridge=p.frameLocator('iframe[title="離線 PDF 翻譯引擎"]');
  assertDpsP2(await bridge.locator('#results section').nth(1).locator('[data-side=translation]').innerText());
  await p.getByText(/這次使用離線快捷翻譯，未連網查詞/).waitFor();
 }
 await (await pdfTool(p,'button','看原文')).click();
 await p.locator('.pdf-viewer[data-rendered-page="2"] .pdf-paper[data-page="2"] canvas').waitFor();
 await (await pdfTool(p,'button','翻成中文')).click();
 await p.locator('#minimize').click();
 await p.locator('.dock-tab .tab-open').click();
 await p.locator('.pdf-viewer[data-translated-page="2"] .pdf-paper[data-page="2"] img').waitFor();
 await capture('02-result',await pdfTool(p,'button','看原文'),'中文預覽：切回原文');
 await capture('03-workspace',await pdfTool(p,'button','翻譯翻譯'),'開啟整份翻譯');await (await pdfTool(p,'button','翻譯翻譯')).click();
 assert.equal(await p.locator('iframe[title="離線 PDF 翻譯引擎"]').count(),0,'switching workspace must release the background engine but not the SOP page');
 const app=p.frameLocator('iframe.translation-app');
 await app.getByRole('heading',{name:'翻譯翻譯',exact:true}).waitFor({timeout:50000});
 await app.locator('#file').waitFor({state:'attached'});
 if(shot){await capture('04-file',app.locator('#drop'),'放入同一份文件');await app.locator('#public-auto').evaluate(el=>{el.checked=false;el.dispatchEvent(new Event('change'));});await app.locator('#file').setInputFiles({name:'workspace-demo.pdf',mimeType:'application/pdf',buffer:await readFile(source)});await app.locator('#pdf-compare-page').locator('option:enabled').nth(2).waitFor({state:'attached',timeout:140000});assert.equal(await app.locator('#results section').count(),3);assert.match(await app.locator('#results section').nth(1).locator('[data-side=translation]').innerText(),/(?:關閉|關上|關緊)\s*閥(?:門)?/u);await app.locator('#pdf-compare-page').selectOption('2');await app.locator('#pdf-compare-stage[data-page="2"][data-ready="true"]').waitFor({state:'visible',timeout:30000});await capture('05-full-preview',app.locator('#pdf-compare-range'),'整份翻譯：原譯文對照');await capture('06-return',p.getByRole('button',{name:'SOP 檔案庫',exact:true}),'返回檔案庫');}
 let fullPagesMs=null;
 if(isDps){
  const fullStart=performance.now();
  const supplement=process.env.SOP_TRANSLATION_SMOKE_PDF;
  await app.locator('#file').setInputFiles({name:'workspace-manual.pdf',mimeType:'application/pdf',buffer:await readFile(supplement||source)});
  if(supplement){
   await app.locator('#pdf-compare-stage[data-page="1"][data-ready="true"]').waitFor({state:'visible',timeout:80000});
   assert.match(await app.locator('#results section').first().locator('[data-side=translation]').innerText(),/安全檢查/u);
  }else{
   await app.locator('#pdf-compare-page').locator('option:enabled').nth(7).waitFor({state:'attached',timeout:140000});
   assertDpsP2(await app.locator('#results section').nth(1).locator('[data-side=translation]').innerText());
   await app.locator('#pdf-compare-page').selectOption('2');
   await app.locator('#pdf-compare-stage[data-page="2"][data-ready="true"]').waitFor({state:'visible',timeout:30000});
  }
  fullPagesMs=Math.round(performance.now()-fullStart);
 }
 await p.getByRole('button',{name:'SOP 檔案庫',exact:true}).click();
 await p.locator('.pdf-viewer[data-translated-page="2"] .pdf-paper[data-page="2"] img').waitFor();
 if(shot){const pageNumber=p.getByRole('spinbutton',{name:'PDF 頁碼',exact:true});assert.equal(await pageNumber.inputValue(),'2');const extras=[pageNumber];if(!ios){const divider=p.getByRole('slider',{name:'原文與中文草稿對照',exact:true});await divider.waitFor({state:'visible'});assert.equal(await divider.isEnabled(),true);extras.push(divider);}await capture('07-restored',await pdfTool(p,'button','看原文'),'返回同一文件與頁碼',extras);await writeFile(join(shot,profile+'-capture.json'),JSON.stringify({schema:'sop-actual-complete-workflow-v1',syntheticOnly:true,physicalPhone:false,evidence,originalPage:2,returnedPage:2,fullWorkspace:true,outward:outside.length},null,2),{flag:'wx'});}assert.deepEqual(outside,[]);
 assert.deepEqual(errors,[]);
 console.log(JSON.stringify({profile,...rendered,translatedPageMs:p2ReadyMs,fullPagesMs,outsideRequests:outside.length}));
}finally{await scratch.close();}


// The checked-out sender may ship its cold rectangle workflow only when the
// deployed peer supports the pinned exact selected whole-page receiver.
if(process.env.SOP_REAL_RECEIVER_SMOKE==='1'&&!shot){
 const peer=JSON.parse(await readFile(join(root,'peer-build.json'),'utf8'));
 const pinned=peer.sop_full_sha256;
 assert.match(pinned??'',/^[a-f0-9]{64}$/u,'Published translator manifest lacks the exact ROI receiver; do not release the SOP button');
 // CI has already fetched all three manifest-pinned peers. Verify the
 // exact staged receiver and use it for the real selected-page run, without refetch.
 const bytes=await readFile(join(root,'offline-manual-translator','sop-full.html'));
 assert.equal(createHash('sha256').update(bytes).digest('hex'),pinned,'Unexpected exact staged ROI receiver bytes');
 const {execFileSync}=await import('node:child_process');
 for(const phone of ['0','1'])execFileSync(process.execPath,['tests/page-focus-pair.mjs',join(root,'sop-browser'),join(root,'offline-manual-translator'),source],
  {stdio:'inherit',env:{...process.env,SOP_PAIR_PAGE:'2',SOP_PAIR_PAGES:'3',SOP_PAIR_MOBILE:phone}});
}
