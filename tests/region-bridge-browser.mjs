import {makeScratch,useScratch,closeServer} from './test-scratch.mjs';
import {chromium,devices} from 'playwright';
import {pdfTool} from './pdf-toolbar-control.mjs';

import assert from 'node:assert/strict';
import {createReadStream} from 'node:fs';
import {stat} from 'node:fs/promises';
import {createServer} from 'node:http';
import {resolve} from 'node:path';

const root=resolve(process.argv[2]??'pair-proof');
const served={
 '/sop-browser/':'sop-browser/index.html',
 '/sop-browser/app.js':'sop-browser/app.js',
 '/sop-browser/local-reader.js':'sop-browser/local-reader.js',
 '/sop-browser/style.css':'sop-browser/style.css',
 '/sop-browser/mobile-pdf.mjs':'sop-browser/mobile-pdf.mjs',
 '/sop-browser/pdf.min.mjs':'sop-browser/pdf.min.mjs',
 '/sop-browser/pdf.worker.min.mjs':'sop-browser/pdf.worker.min.mjs',
 '/offline-manual-translator/sop-full.html':'offline-manual-translator/sop-full.html',
};
const server=createServer(async(req,res)=>{
 const path=new URL(req.url,'http://127.0.0.1').pathname;
 if(req.method!=='GET'||!Object.hasOwn(served,path))return res.writeHead(404).end();
 try{
  const file=resolve(root,served[path]),size=(await stat(file)).size;
  const type=file.endsWith('.html')?'text/html; charset=utf-8':file.endsWith('.css')?'text/css':'text/javascript';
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
 browser=await chromium.launch({executablePath:process.env.CHROME_PATH,args:['--disable-background-networking','--disable-component-update']});
 const mobile=process.env.ROI_MOBILE==='1';
 const context=await browser.newContext({...(mobile?devices['Pixel 7']:{viewport:{width:1180,height:680}}),serviceWorkers:'block'});
 const network=[],requests=[],errors=[];
 await context.route(/^https?:/u,r=>{
  const u=new URL(r.request().url());
  if(r.request().method()==='GET'&&u.origin===base&&Object.hasOwn(served,u.pathname)){
   requests.push(u.pathname+u.search);return r.continue();
  }
  network.push([r.request().method(),u.origin,u.pathname]);return r.abort();
 });
 await context.addInitScript(()=>{
  window.regionStorageWrites=0;
  const original=Storage.prototype.setItem;
  if(location.pathname==='/sop-browser/'){
   original.call(localStorage,'paperflow.private-corrections.v1.enabled','on');
   window.regionWire=[];
   const NativeChannel=window.MessageChannel;
   window.MessageChannel=class extends NativeChannel{
    constructor(){
     super();
     this.port1.addEventListener('message',e=>{
      const {type,id,request,page,rect,state,reason,regions}=e.data??{};
      if(type==='sop:region-render-result:v1'||type==='sop:full-accepted:v1')
       window.regionWire.push({type,id,request,page,rect,state,reason,regions});
     });
    }
   };
  }
  if(location.pathname.endsWith('/sop-full.html')){
   window.priorMemoryWasOn=localStorage.getItem('paperflow.private-corrections.v1.enabled')==='on';
   Storage.prototype.setItem=function(...args){window.regionStorageWrites++;return original.apply(this,args);};
  }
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
  '<< /Type /Pages /Kids [3 0 R 4 0 R 8 0 R] /Count 3 >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 100] /Resources << /Font << /F1 5 0 R >> >> /Contents 6 0 R >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 100] /Resources << /Font << /F1 5 0 R >> >> /Contents 7 0 R >>',
  '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  stream('BT /F1 17 Tf 1 0 0 1 20 45 Tm (PAGE ONE ONLY.) Tj ET'),
  stream('BT /F1 17 Tf 1 0 0 1 20 45 Tm (Close the valve.) Tj ET q 0 0 0 rg 160 50 25 8 re f Q'),
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 100] /Resources << /Font << /F1 5 0 R >> >> /Contents 9 0 R >>',
  stream('BT /F1 17 Tf 1 0 0 1 20 45 Tm (Close the valve.) Tj ET q 0 0 0 rg 23 50 25 8 re f Q'),
 ];
 const parts=[ascii('%PDF-1.4\n')],offsets=[];let cursor=parts[0].length;
 for(const [i,o] of objects.entries()){
  offsets.push(cursor);const chunk=ascii((i+1)+' 0 obj\n'+o+'\nendobj\n');parts.push(chunk);cursor+=chunk.length;
 }
 parts.push(ascii('xref\n0 10\n0000000000 65535 f \n'+offsets.map(v=>String(v).padStart(10,'0')+' 00000 n \n').join('')+
   'trailer\n<< /Size 10 /Root 1 0 R >>\nstartxref\n'+cursor+'\n%%EOF\n'));
 await page.locator('#single-files').setInputFiles({name:'synthetic-roi.pdf',mimeType:'application/pdf',buffer:Buffer.concat(parts)});
 await page.locator('.card .open').click();
 await page.locator('.pdf-viewer[data-rendered-page="1"]').waitFor({timeout:15000});
 await page.getByRole('button',{name:'下一頁',exact:true}).click();
 await page.locator('.pdf-viewer[data-rendered-page="2"]').waitFor({timeout:15000});
 const mainURL=page.url(),paper=page.locator('.pdf-paper[data-page="2"]'),stage=page.locator('.pdf-stage');
 const direct=page.locator('.reader-region-action');
 assert.equal(await direct.isVisible(),!mobile,'Mobile region launcher belongs in the PDF menu');
 assert.equal(await page.locator('iframe[title="離線框選翻譯"]').count(),0);
 const view=async(target=paper)=>({position:await target.boundingBox(),
  scroll:await stage.evaluate(el=>[el.scrollLeft,el.scrollTop]),
  page:await page.getByRole('spinbutton',{name:'PDF 頁碼'}).inputValue(),
  zoom:await page.getByRole('spinbutton',{name:'縮放比例'}).inputValue(),
  source:await target.locator('canvas:not([hidden])').evaluate(el=>el.toDataURL())});
 const before=await view();
 const regionButton=await pdfTool(page,'button','框選翻譯');
 if(mobile)assert.equal(await regionButton.evaluate(el=>el.closest('#reader-overflow')!==null),true);
 await regionButton.click();
 await page.locator('#reader-region[data-same-paper]').waitFor({timeout:8000});
 assert.equal(await page.locator('#frames').evaluate(el=>el.inert),false,'The same paper is interactive');
 assert.equal(await page.locator('iframe[title="離線框選翻譯"]').count(),0,'No peer load before selecting text');
 assert.equal(page.url(),mainURL);
 const cdp=mobile?await context.newCDPSession(page):null;
 const drag=async (end,target=paper)=>{
  const dims=await target.boundingBox();
  const start={x:dims.x+dims.width*.03,y:dims.y+dims.height*.32};
  const finish={x:dims.x+dims.width*end,y:dims.y+dims.height*.69};
  if(cdp){
   await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[start]});
   for(let step=1;step<=6;step++)await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:start.x+(finish.x-start.x)*step/6,y:start.y+(finish.y-start.y)*step/6}]});
   await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  }else{
   await page.mouse.move(start.x,start.y);await page.mouse.down();await page.mouse.move(finish.x,finish.y,{steps:6});await page.mouse.up();
  }
 };
 await drag(.49);
 const peer=page.locator('iframe[title="離線框選翻譯"]');
 await peer.waitFor({state:'attached'});
 assert.equal(await peer.isVisible(),false,'The real engine must stay hidden; no stock translator layout');
 assert.match(await peer.getAttribute('src'),/\/sop-full\.html\?sopRegion=1$/u);
 const frame=page.frameLocator('iframe[title="離線框選翻譯"]');
 const tile=paper.locator('.sop-region-reading-overlay');
 const result=async n=>await page.waitForFunction(i=>window.regionWire.filter(m=>m.type==='sop:region-render-result:v1')[i],n,{timeout:70000})
  .then(h=>h.jsonValue());
 const translated=await result(0);
 assert.equal(translated.state,'verified-region-render','Expected a real OCR/translation tile, got '+JSON.stringify(translated));
 assert.equal(translated.page,2);
 await tile.waitFor();
 assert.equal(await page.locator('.pdf-paper[data-page="1"] .sop-region-reading-overlay').count(),0);
 const proof=await tile.evaluate(async(el,rect)=>{
  await el.decode();const b=el.getBoundingClientRect(),p=el.parentElement.getBoundingClientRect();
  const positioned=Math.abs((b.x-p.x)/p.width-rect.x)<.005&&Math.abs((b.y-p.y)/p.height-rect.y)<.005&&
    Math.abs(b.width/p.width-rect.w)<.005&&Math.abs(b.height/p.height-rect.h)<.005;
  const c=document.createElement('canvas');c.width=el.naturalWidth;c.height=el.naturalHeight;
  const ctx=c.getContext('2d');ctx.drawImage(el,0,0);
  const d=ctx.getImageData(0,0,c.width,c.height).data;
  let opaque=0,ink=0;
  for(let i=0;i<d.length;i+=4){if(d[i+3])opaque++;if(d[i+3]===255&&d[i]<120)ink++;}
  return {positioned,ink,opaque,pixels:c.width*c.height};
 },translated.rect);
 assert.ok(proof.positioned&&proof.ink>20&&proof.opaque<proof.pixels,'Expected positioned, nonblank, sparse PNG: '+JSON.stringify(proof));
 assert.deepEqual(await view(),before,'Overlay must not change page, source canvas, zoom or scroll');
 assert.equal(page.url(),mainURL);
 assert.equal(await frame.locator('html').evaluate(()=>priorMemoryWasOn),true);
 assert.equal(await frame.locator('#memory-enabled').isChecked(),false);
 assert.equal(await frame.locator('html').evaluate(()=>regionStorageWrites),0);
 await page.getByRole('button',{name:'撤銷譯圖'}).click();
 assert.equal(await tile.count(),0);
 await drag(.65);
 const held=await result(1);
 assert.equal(held.page,2);
 assert.notEqual(held.request,translated.request);
 assert.equal(held.state,'source-preserved',JSON.stringify(held));
 assert.ok(['unverified-native-region','ocr-not-single-clear-line'].includes(held.reason),
  'The wider mixed crop must be held by native ownership or the independent one-line OCR gate: '+JSON.stringify(held));
 assert.equal(await tile.count(),0);
 assert.deepEqual(await view(),before);
 assert.equal(await frame.locator('html').evaluate(()=>regionStorageWrites),0);
 await page.getByRole('button',{name:'〈 回到原頁',exact:true}).click();
 assert.equal(await peer.count(),0);
 assert.deepEqual(await view(),before);
 assert.equal(await page.evaluate(()=>document.activeElement?.matches(innerWidth<=720?'#reader-overflow summary':'.reader-region-action')),true,'Return focus to the actual visible launcher');
 assert.equal(page.url(),mainURL);
 assert.equal(requests.filter(p=>p==='/offline-manual-translator/sop-full.html?sopRegion=1').length,1);
 assert.equal(requests.filter(p=>p.startsWith('/offline-manual-translator/')).length,1,'No whole-document translator or extra requests');
 // The separately verified same-sized crop on page 3 intersects actual ink.
 // Hold at the native/paint boundary, regardless of OCR or language result.
 await page.getByRole('button',{name:'下一頁',exact:true}).click();
 await page.locator('.pdf-viewer[data-rendered-page="3"]').waitFor({timeout:15000});
 const intersecting=page.locator('.pdf-paper[data-page="3"]'),intersectionBefore=await view(intersecting);
 await (await pdfTool(page,'button','框選翻譯')).click();
 await page.locator('#reader-region[data-same-paper]').waitFor({timeout:8000});
 await drag(.49,intersecting);
 const collision=await result(2);
 assert.equal(collision.page,3);
 assert.equal(collision.state,'source-preserved',JSON.stringify(collision));
 assert.equal(collision.reason,'unverified-native-region','An actual paint/native-glyph collision must be refused before OCR');
 assert.equal(await intersecting.locator('.sop-region-reading-overlay').count(),0);
 assert.deepEqual(await view(intersecting),intersectionBefore);
 assert.equal(await peer.isVisible(),false);
 assert.equal(await frame.locator('html').evaluate(()=>regionStorageWrites),0);
 await page.getByRole('button',{name:'〈 回到原頁',exact:true}).click();
 assert.equal(await peer.count(),0);
 assert.deepEqual(await view(intersecting),intersectionBefore);
 assert.equal(page.url(),mainURL);
 assert.equal(requests.filter(p=>p==='/offline-manual-translator/sop-full.html?sopRegion=1').length,2);
 assert.deepEqual(network,[]);assert.deepEqual(errors,[]);
 console.log(JSON.stringify({profile:mobile?'mobile Chromium touch':'Chrome desktop',page:2,verifiedTile:true,positioned:proof.positioned,
  transparentPixels:proof.pixels-proof.opaque,unchangedOriginal:true,unchangedPageZoomScroll:true,undo:true,overlappingArtworkPreserved:true,mixedSelectionHold:held.reason,actualGlyphCollision:collision.reason,
  samePreview:true,visibleTranslator:false,outsideRequests:network.length,persistentWrites:0}));
}finally{await scratch.close();}
