import {sourceReaderAssets} from './local-reader-assets.mjs';
import {makeScratch,useScratch,closeServer} from './test-scratch.mjs';
import {webkit,devices} from 'playwright';
import {pdfTool,closePdfTools} from './pdf-toolbar-control.mjs';

import assert from 'node:assert/strict';
import {createReadStream} from 'node:fs';
import {stat} from 'node:fs/promises';
import {createServer} from 'node:http';
import {resolve} from 'node:path';

const root=resolve(process.argv[2]??'pages-output');
const served={
 '/sop-browser/':'index.html',
 '/sop-browser/manifest.webmanifest':'manifest.webmanifest',
 '/sop-browser/icon-180.png':'icon-180.png',
 '/sop-browser/icon-192.png':'icon-192.png',
 '/sop-browser/icon-512.png':'icon-512.png',
 '/sop-browser/app.js':'app.js',
 '/sop-browser/local-reader.js':'local-reader.js',
 '/sop-browser/style.css':'style.css',
 '/sop-browser/mobile-pdf.mjs':'mobile-pdf.mjs',
 '/sop-browser/pdf.min.mjs':'pdf.min.mjs',
 '/sop-browser/pdf.worker.min.mjs':'pdf.worker.min.mjs',
 '/offline-manual-translator/sop-full.html':null,
};
for(const name of sourceReaderAssets)served['/sop-browser/'+name]=name;
const server=createServer(async(req,res)=>{
 const path=new URL(req.url,'http://127.0.0.1').pathname;
 if(req.method!=='GET'||!Object.hasOwn(served,path))return res.writeHead(404).end();
 if(path==='/offline-manual-translator/sop-full.html'){
  res.writeHead(200,{'content-type':'text/html; charset=utf-8'});
  return res.end(`<!doctype html><title>Synthetic receiver</title><script>
   const nonce='0123456789abcdef0123456789abcdef';
   addEventListener('message',e=>{if(e.source===parent&&e.origin===location.origin&&e.data?.mode==='page-focus'&&e.data.nonce===nonce)
    parent.postMessage({type:'fixture:observed-focus',page:e.data.page},location.origin);});
   parent.postMessage({type:'sop:full-ready:v1',pageFocus:'whole-page-focus:v1',nonce},location.origin);
  </script>`);
 }
 try{
  const file=resolve(root,served[path]),size=(await stat(file)).size;
  const type=file.endsWith('.webmanifest')?'application/manifest+json':file.endsWith('.png')?'image/png':file.endsWith('.html')?'text/html; charset=utf-8':file.endsWith('.css')?'text/css':'text/javascript';
  res.writeHead(200,{'content-type':type,'content-length':size});createReadStream(file).pipe(res);
 }catch{res.writeHead(404).end();}
});
const scratch=await makeScratch('sop-test-');
useScratch(scratch);
let browser;
scratch.prepare(()=>browser?.close(),()=>closeServer(server));
try{
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 const base='http://127.0.0.1:'+server.address().port;
 browser=await webkit.launch({headless:true});
 const mobile=true;
 const context=await browser.newContext({...(mobile?devices['iPhone 13']:{viewport:{width:1180,height:680}}),serviceWorkers:'block'});
 const network=[],requests=[],errors=[];
 await context.route(/^https?:/u,r=>{
  const u=new URL(r.request().url());
  if(r.request().method()==='GET'&&u.origin===base&&Object.hasOwn(served,u.pathname)){
   requests.push(u.pathname+u.search);return r.continue();
  }
  network.push([r.request().method(),u.origin,u.pathname]);return r.abort();
 });
 await context.addInitScript(()=>{
  window.regionRequestedPages=[];
  if(location.pathname==='/sop-browser/')
   addEventListener('message',e=>{
    if(e.origin===location.origin&&e.data?.type==='fixture:observed-focus')window.regionRequestedPages.push(e.data.page);
   });
 });
 const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
 await page.goto(base+'/sop-browser/');
 const ascii=s=>Buffer.from(s,'ascii');
 const stream=s=>'<< /Length '+Buffer.byteLength(s,'ascii')+' >>\nstream\n'+s+'\nendstream';
 // The first box contains exactly one native English line and no artwork.
 // A wider box includes the detached artwork; that mixed crop must not paint.
 // Page 3 separately has artwork directly intersecting the native text ink.
 const objects=[
  '<< /Type /Catalog /Pages 2 0 R >>',
  '<< /Type /Pages /Kids [3 0 R 4 0 R 8 0 R 10 0 R] /Count 4 >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 100] /Resources << /Font << /F1 5 0 R >> >> /Contents 6 0 R >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 100] /Resources << /Font << /F1 5 0 R >> >> /Contents 7 0 R >>',
  '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  stream('BT /F1 17 Tf 1 0 0 1 20 45 Tm (PAGE ONE ONLY.) Tj ET'),
  stream('BT /F1 17 Tf 1 0 0 1 20 45 Tm (Close the valve.) Tj ET q 0 0 0 rg 160 50 25 8 re f Q'),
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 9 0 R >>',
  stream('BT /F1 17 Tf 1 0 0 1 20 45 Tm (Close the valve.) Tj ET q 0 0 0 rg 23 50 25 8 re f Q'),
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 9 0 R >>',
 ];
 const parts=[ascii('%PDF-1.4\n')],offsets=[];let cursor=parts[0].length;
 for(const [i,o] of objects.entries()){
  offsets.push(cursor);const chunk=ascii((i+1)+' 0 obj\n'+o+'\nendobj\n');parts.push(chunk);cursor+=chunk.length;
 }
 parts.push(ascii('xref\n0 '+(objects.length+1)+'\n0000000000 65535 f \n'+offsets.map(v=>String(v).padStart(10,'0')+' 00000 n \n').join('')+
   'trailer\n<< /Size '+(objects.length+1)+' /Root 1 0 R >>\nstartxref\n'+cursor+'\n%%EOF\n'));
 await page.locator('#single-files').setInputFiles({name:'synthetic-roi.pdf',mimeType:'application/pdf',buffer:Buffer.concat(parts)});
 await page.locator('.card .open').click();
 await page.locator('.pdf-viewer[data-rendered-page="1"]').waitFor({timeout:15000});
 const box=page.getByRole('spinbutton',{name:'PDF 頁碼'});
 await box.fill('3');await box.press('Enter');
 await page.locator('.pdf-viewer[data-rendered-page="3"]').waitFor({timeout:15000});
 await (await pdfTool(page,'button','適合整頁')).click();
 const mainURL=page.url(),paper=page.locator('.pdf-paper[data-page="3"]'),stage=page.locator('.pdf-stage');
 const direct=page.locator('.reader-region-action');
 assert.equal(await direct.isVisible(),!mobile,'Mobile region launcher belongs in the PDF menu');
 assert.equal(await page.locator('iframe[title="離線框選翻譯"]').count(),0);
 await paper.evaluate(el=>{const stage=el.closest('.pdf-stage');stage.scrollTop=el.offsetTop-Math.min(80,stage.clientHeight/4)-38;});
 await page.waitForFunction(()=>document.querySelector('.pdf-viewer').dataset.renderedPage==='2',null,{timeout:5000});
 await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
 const before=await stage.evaluate(el=>[el.scrollLeft,el.scrollTop]);
 const regionButton=await pdfTool(page,'button','框選翻譯');
 if(mobile)assert.equal(await regionButton.evaluate(el=>el.closest('#reader-overflow')!==null),true);
 await regionButton.click();
 await closePdfTools(page);
 await page.locator('#reader-region[data-same-paper]').waitFor({timeout:8000});
 assert.equal(await page.locator('#frames').evaluate(el=>el.inert),false,'The same paper is interactive');
 assert.equal(await page.locator('iframe[title="離線框選翻譯"]').count(),0,'No peer load before selecting text');
 assert.equal(page.url(),mainURL);
 // WebKit's pinned Playwright touch proxy requires the final point on
 // touchEnd. An empty array does not emit a trusted DOM pointerup.
 const cdp=page._connection.toImpl(page).delegate._pageProxySession;
 assert.equal(typeof cdp?.send,'function');
 await page.evaluate(()=>{
  window.touchTrace=[];
  for(const type of ['pointerdown','pointerup'])document.addEventListener(type,e=>{
   if(e.isTrusted&&e.pointerType==='touch')window.touchTrace.push([type,e.target.closest('.pdf-paper')?.dataset.page,e.isPrimary]);
  },{capture:true});
 });
 const dims=await paper.boundingBox();assert.ok(dims);
 const start={x:dims.x+dims.width*.181,y:dims.y+dims.height*.222,id:1};
 const finish={x:dims.x+dims.width*.925,y:dims.y+dims.height*.269,id:1};
 const send=(type,point)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:[point]});
 await send('touchStart',start);
 for(let i=1;i<=6;i++)await send('touchMove',{x:start.x+(finish.x-start.x)*i/6,y:start.y+(finish.y-start.y)*i/6,id:1});
 await send('touchEnd',finish);
 await page.waitForFunction(()=>window.touchTrace.length===2);
 assert.deepEqual(await page.evaluate(()=>window.touchTrace),[['pointerdown','3',true],['pointerup','3',true]]);
 await page.waitForFunction(()=>window.regionRequestedPages.length===1,null,{timeout:4000});
 assert.deepEqual(await page.evaluate(()=>window.regionRequestedPages),[3]);
 assert.deepEqual(await stage.evaluate(el=>[el.scrollLeft,el.scrollTop]),before,'binding the actual paper must not scroll');
 assert.equal(await box.inputValue(),'3');
 assert.deepEqual(requests.filter(x=>x.startsWith('/offline-manual-translator/')),['/offline-manual-translator/sop-full.html?sopPageFocus=1']);
 assert.deepEqual(network,[]);assert.deepEqual(errors,[]);
 console.log('Visible page 3 receives one trusted WebKit region request while the viewer began on logical page 2.');
}finally{await scratch.close();}
