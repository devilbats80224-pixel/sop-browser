import {makeScratch,useScratch,closeServer} from './test-scratch.mjs';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {chromium} from 'playwright';
import {pdfTool} from './pdf-toolbar-control.mjs';
const [sender,producer,source]=process.argv.slice(2);
const target=Number(process.env.SOP_PAIR_PAGE??17),count=Number(process.env.SOP_PAIR_PAGES??18);
assert.ok(Number.isSafeInteger(target)&&target>1&&target<=count);
const assets=new Set(['index.html','app.js','local-reader.js','style.css','mobile-pdf.mjs','pdf.min.mjs','pdf.worker.min.mjs']);
const peers=new Set(['sop-full.html','sop-pdf.html']);
const server=createServer(async(req,res)=>{
 const match=/^\/(sop-browser|offline-manual-translator)\/([a-z.-]+)$/u.exec(new URL(req.url,'http://localhost').pathname);
 if(req.method!=='GET'||!match)return res.writeHead(404).end();
 const local=match[1]==='sop-browser',name=match[2];
 if(!(local?assets:peers).has(name))return res.writeHead(404).end();
 try{res.setHeader('Content-Type',name.endsWith('.html')?'text/html':name.endsWith('.css')?'text/css':'text/javascript');res.end(await readFile(join(local?sender:producer,name)));}catch{res.writeHead(404).end();}
});
const scratch=await makeScratch('sop-test-');
useScratch(scratch);
let browser;
scratch.prepare(()=>browser?.close(),()=>closeServer(server));
try{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({executablePath:process.env.CHROME_PATH,headless:true});
 const mobile=process.env.SOP_PAIR_MOBILE==='1';
 const ctx=await browser.newContext({viewport:{width:mobile?390:1240,height:900},deviceScaleFactor:1,isMobile:mobile,hasTouch:mobile});
 const outside=[],cold=[],batch=[],phases=[],sent=[],faults=[];
 await ctx.route(/^https?:/u,r=>r.request().url().startsWith(origin+'/')&&r.request().method()==='GET'?r.continue():(outside.push(1),r.abort()));
 await ctx.addInitScript(()=>{
  const emit=(k,v)=>console.info('FOCUS_PAIR '+JSON.stringify([k,v]));
  if(location.pathname.includes('sop-browser')){
   const original=MessagePort.prototype.postMessage;
   MessagePort.prototype.postMessage=function(packet,...rest){if(packet?.type==='sop:page:v1')emit('sent',packet.page);return original.call(this,packet,...rest);};
  }
  if(location.pathname.includes('sop-full')||location.pathname.includes('sop-pdf')){
   const method=location.pathname.includes('sop-full')?'cold':'batch',seen=new Set();
   addEventListener('message',e=>{if(e.data?.mode==='page-focus')emit('gesture',e.data.page);});
   new MutationObserver(()=>{
    const status=document.querySelector('#status')?.textContent??'';
    for(const m of status.matchAll(/(?:翻譯第 |離線辨識圖片：第 )(\d+) \//gu)){
     const page=Number(m[1]);if(!seen.has(page)){seen.add(page);emit(method,page);}
    }
   }).observe(document,{subtree:true,childList:true,characterData:true});
  }
 });
 const p=await ctx.newPage();
 p.on('pageerror',e=>faults.push(String(e)));p.on('console',m=>{if(m.text().startsWith('FOCUS_PAIR ')){
  const [k,n]=JSON.parse(m.text().slice(11));({cold,batch,gesture:phases,sent})[k].push(n);
 }});
 await p.goto(origin+'/sop-browser/index.html');
 await p.locator('#single-files').setInputFiles({name:'public-or-synthetic-fixture.pdf',mimeType:'application/pdf',buffer:await readFile(source)});
 await p.locator('.card button.open').click();await p.locator('.pdf-viewer[data-rendered-page="1"]').waitFor();
 const pageBox=p.getByRole('spinbutton',{name:'PDF 頁碼'});
 await pageBox.fill(String(target));await pageBox.press('Enter');await p.locator(`.pdf-viewer[data-rendered-page="${target}"]`).waitFor();
 assert.equal(await pageBox.getAttribute('max'),String(count));
 await (await pdfTool(p,'button','適合整頁')).click();
 await p.locator(`.pdf-viewer[data-rendered-page="${target}"]`).waitFor();
 const paper=p.locator(`.pdf-paper[data-page="${target}"]`),canvas=paper.locator('canvas:not([hidden])');
 await p.waitForTimeout(350);
 const original=await canvas.evaluate(e=>e.toDataURL());
 await (await pdfTool(p,'button','框選翻譯')).click();
 const bounds=await paper.boundingBox(),x=Math.round(bounds.x+24),y=Math.round(bounds.y+25);
 const endX=Math.round(bounds.x+bounds.width*.9),endY=Math.round(bounds.y+bounds.height*.85);
 async function drag(){await p.mouse.move(x,y);await p.mouse.down();await p.mouse.move(endX,endY,{steps:8});await p.mouse.up();}
 const started=Date.now();await drag();
 const mask=paper.locator('img.pdf-existing-translation-mask');await mask.waitFor({timeout:110000});
 const coldMs=Date.now()-started;
 const after=await paper.screenshot({animations:'disabled'});
 await mask.evaluate(e=>e.style.visibility='hidden');
 const before=await paper.screenshot({animations:'disabled'});
 await mask.evaluate(e=>e.style.removeProperty('visibility'));
 const same=await mask.evaluate(e=>{window.pairedImage=e;return {src:e.currentSrc,clip:e.style.clipPath};});
 const changed=await p.evaluate(async({a,b,w,h,l,t,r,d})=>{
  async function rgba(s){const im=new Image();im.src='data:image/png;base64,'+s;await im.decode();
   const c=document.createElement('canvas');c.width=im.width;c.height=im.height;const g=c.getContext('2d');g.drawImage(im,0,0);return {pixels:g.getImageData(0,0,c.width,c.height).data,width:c.width,height:c.height};}
  const first=await rgba(a),second=await rgba(b);
  const u=first.pixels,v=second.pixels;if(u.length!==v.length||first.width!==second.width)throw Error('unequal pixel lengths');
  let inside=0,outside=0;
  const actualW=first.width;
  for(let i=0;i<u.length;i+=4){
   if(u[i]===v[i]&&u[i+1]===v[i+1]&&u[i+2]===v[i+2]&&u[i+3]===v[i+3])continue;
   const x=i/4%actualW,y=Math.floor(i/4/actualW);
   if(x>=l-3&&x<=r+3&&y>=t-3&&y<=d+3)inside++;else outside++;
  } return {inside,outside,actualW,expectedW:w};
 },{a:before.toString('base64'),b:after.toString('base64'),w:bounds.width,h:bounds.height,l:x-bounds.x,t:y-bounds.y,r:endX-bounds.x,d:endY-bounds.y});
 assert.ok(changed.inside>0,JSON.stringify(changed));assert.equal(changed.outside,0,JSON.stringify(changed));
 assert.equal(await canvas.evaluate(e=>e.toDataURL()),original);
 assert.deepEqual(phases,[target]);assert.deepEqual(cold,[target]);assert.deepEqual(sent,[]);
 await p.getByRole('button',{name:'撤銷譯圖'}).click();await drag();await mask.waitFor();
 assert.equal(await mask.evaluate(e=>e===window.pairedImage),true);assert.deepEqual(phases,[target]);
 await (await pdfTool(p,'button','顯示本頁中文')).click();
 const whole=paper.locator('img.pdf-page-translation-image');
 assert.equal(await whole.evaluate((e,src)=>e===window.pairedImage&&e.currentSrc===src&&!e.style.clipPath,same.src),true);
 await p.waitForTimeout(400);
 assert.deepEqual(sent,[]);assert.deepEqual(batch,[]);assert.deepEqual(outside,[]);assert.deepEqual(faults,[]);
 console.log(JSON.stringify({profile:mobile?'mobile-chromium':'desktop-chromium',selectedPages:cold,firstMs:coldMs,changed,sourceUnchanged:true,repeatPeerRequests:phases.length-1,fullReused:true,fullRequestsAfterExplicitGesture:sent,legacyObservedProgress:batch,externalRequests:outside.length}));
}finally{await scratch.close();}
