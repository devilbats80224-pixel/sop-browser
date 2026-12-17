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
 const file=resolve(root,served[path]),size=(await stat(file)).size;
 const type=file.endsWith('.html')?'text/html; charset=utf-8':file.endsWith('.css')?'text/css':'text/javascript';
 res.writeHead(200,{'content-type':type,'content-length':size});createReadStream(file).pipe(res);
});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
const base='http://127.0.0.1:'+server.address().port;
let browser;
try{
 browser=await chromium.launch({executablePath:process.env.CHROME_PATH,args:['--disable-background-networking','--disable-component-update']});
 const mobile=process.env.ROI_MOBILE==='1';
 const context=await browser.newContext({...(mobile?devices['Pixel 7']:{viewport:{width:1300,height:940}}),serviceWorkers:'block'});
 const network=[],errors=[];
 await context.route(/^https?:/u,r=>{
  const u=new URL(r.request().url());
  if(r.request().method()==='GET'&&u.origin===base&&Object.hasOwn(served,u.pathname))return r.continue();
  network.push([r.request().method(),u.origin,u.pathname]);return r.abort();
 });
 await context.addInitScript(()=>{
  window.regionStorageWrites=0;
  const original=Storage.prototype.setItem;
  if(location.pathname==='/sop-browser/')original.call(localStorage,'paperflow.private-corrections.v1.enabled','on');
  if(location.pathname.endsWith('/sop-full.html')){
   window.priorMemoryWasOn=localStorage.getItem('paperflow.private-corrections.v1.enabled')==='on';
   Storage.prototype.setItem=function(...args){window.regionStorageWrites++;return original.apply(this,args);};
  }
 });
 const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));await page.goto(base+'/sop-browser/');
 const bitmap=await page.evaluate(()=>{
  const c=document.createElement('canvas');c.width=1000;c.height=180;
  const g=c.getContext('2d');g.fillStyle='white';g.fillRect(0,0,c.width,c.height);
  g.fillStyle='black';g.font='64px sans-serif';g.fillText('DEGAS HEATER',45,104);
  return c.toDataURL('image/jpeg',.98).split(',')[1];
 });
 const picture=Buffer.from(bitmap,'base64'),ascii=s=>Buffer.from(s,'ascii');
 const text1='BT /F1 18 Tf 30 442 Td (PAGE ONE MUST NOT DRIVE THE CROP) Tj ET';
 const text2='BT /F1 14 Tf 30 420 Td (Chamber Status) Tj ET q 410 0 0 74 30 180 cm /Im1 Do Q';
 const stream=(text,attrs='')=>Buffer.concat([ascii('<< /Length '+text.length+' '+attrs+' >>\nstream\n'),text,ascii('\nendstream')]);
 const objects=[
  ascii('<< /Type /Catalog /Pages 2 0 R >>'),
  ascii('<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>'),
  ascii('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 500 500] /Resources << /Font << /F1 5 0 R >> >> /Contents 6 0 R >>'),
  ascii('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 500 500] /Resources << /Font << /F1 5 0 R >> /XObject << /Im1 8 0 R >> >> /Contents 7 0 R >>'),
  ascii('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'),
  stream(ascii(text1)),stream(ascii(text2)),
  stream(picture,'/Type /XObject /Subtype /Image /Width 1000 /Height 180 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode'),
 ];
 const parts=[ascii('%PDF-1.4\n')],offsets=[];let cursor=parts[0].length;
 for(const [i,o] of objects.entries()){
  offsets.push(cursor);const body=Buffer.concat([ascii((i+1)+' 0 obj\n'),o,ascii('\nendobj\n')]);parts.push(body);cursor+=body.length;
 }
 parts.push(ascii('xref\n0 9\n0000000000 65535 f \n'+offsets.map(v=>String(v).padStart(10,'0')+' 00000 n \n').join('')+
   'trailer\n<< /Size 9 /Root 1 0 R >>\nstartxref\n'+cursor+'\n%%EOF\n'));
 await page.locator('#single-files').setInputFiles({name:'synthetic-roi.pdf',mimeType:'application/pdf',buffer:Buffer.concat(parts)});
 await page.locator('.card .open').click();
 await page.locator('.pdf-viewer[data-rendered-page="1"]').waitFor({timeout:15000});
 await page.getByRole('button',{name:'下一頁',exact:true}).click();
 await page.locator('.pdf-viewer[data-rendered-page="2"]').waitFor({timeout:15000});
 const directRegion=page.locator('.reader-region-action');
 if(mobile){
  assert.equal(await directRegion.isVisible(),false,'Mobile: turn-page controls must not share a direct row with rectangle translation');
  assert.equal(await page.locator('iframe[title="離線框選翻譯"]').count(),0,'Turning the page must not start rectangle translation');
 }else assert.equal(await directRegion.isVisible(),true,'Desktop: preserve direct access to rectangle translation');
 const regionButton=await pdfTool(page,'button','框選翻譯');
 if(mobile)assert.equal(await regionButton.evaluate(el=>el.closest('#reader-overflow')!==null),true,'Mobile: intentional action is in the PDF menu');
 await regionButton.click();
 const frame=page.frameLocator('iframe[title="離線框選翻譯"]'),area=frame.locator('#pdf-compare-stage[data-ready="true"][data-page="2"][data-region="true"]');
 await area.waitFor({timeout:45000});await area.scrollIntoViewIfNeeded();
 assert.equal(await frame.locator('html').evaluate(()=>priorMemoryWasOn),true);
 assert.equal(await frame.locator('#memory-enabled').isChecked(),false);
 assert.equal(await frame.locator('#region-remember').isVisible(),false);
 const dims=await area.boundingBox();
 const start={x:dims.x+dims.width*.067,y:dims.y+dims.height*.505};
 const finish={x:dims.x+dims.width*.55,y:dims.y+dims.height*.617};
 if(mobile){
  const cdp=await context.newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[start]});
  for(let step=1;step<=6;step++)await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:start.x+(finish.x-start.x)*step/6,y:start.y+(finish.y-start.y)*step/6}]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
 }else{
  await page.mouse.move(start.x,start.y);await page.mouse.down();
  await page.mouse.move(finish.x,finish.y,{steps:6});await page.mouse.up();
 }
 const deadline=Date.now()+70000;
 let source='',zh='';
 do{
  // Read both fields from one browser turn. The crop handler updates them
  // together; separate awaits can mix the empty pre-OCR source with the new result.
  [source,zh]=await frame.locator('html').evaluate(()=>[
   document.getElementById('region-source').value,document.getElementById('region-translation').value]);
  if(source.trim()&&/除氣加熱器/u.test(zh))break;
  await new Promise(ok=>setTimeout(ok,250));
 }while(Date.now()<deadline);
 assert.match(source,/DEGAS HEATER/iu);
 assert.doesNotMatch(source,/PAGE ONE|Chamber Status/iu);
 assert.match(zh,/除氣加熱器/u,await frame.locator('#region-status').textContent());
 assert.equal(await area.getAttribute('data-page'),'2');
 assert.equal(await frame.locator('html').evaluate(()=>regionStorageWrites),0);
 await page.getByRole('button',{name:'〈 回到原頁',exact:true}).click();
 await page.locator('.pdf-viewer[data-rendered-page="2"]').waitFor();
 assert.equal(await page.getByRole('spinbutton',{name:'PDF 頁碼'}).inputValue(),'2');
 assert.equal(await page.locator('iframe[title="離線框選翻譯"]').count(),0);
 assert.equal(await page.evaluate(()=>document.activeElement?.matches(innerWidth<=720?'#reader-overflow summary':'.reader-region-action')),true,'Return focus to the actual visible launcher');
 assert.deepEqual(network,[]);assert.deepEqual(errors,[]);
 console.log(JSON.stringify({profile:mobile?'mobile Chromium touch':'Chrome desktop',page:2,source,translation:zh,oneFileSelection:true,returnedPage:2,fullDocumentTranslationStarted:false,outsideRequests:network.length,persistentWrites:0}));
}finally{await browser?.close();server.close();}
