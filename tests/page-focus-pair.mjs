import {makeScratch,useScratch,closeServer} from './test-scratch.mjs';
import assert from 'node:assert/strict';
import {actualControlCovered} from './layout-acceptance.mjs';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {chromium} from 'playwright';
import {pdfTool} from './pdf-toolbar-control.mjs';
import {readPinnedPeerRuntime,routePinnedPeerRuntime,peerTestOrigin} from './pinned-peer-runtime.mjs';
const [sender,producer,source]=process.argv.slice(2);
const target=Number(process.env.SOP_PAIR_PAGE??17),count=Number(process.env.SOP_PAIR_PAGES??18);
assert.ok(Number.isSafeInteger(target)&&target>1&&target<=count);
const assets=new Set(['index.html','app.js','local-reader.js','style.css','mobile-pdf.mjs','local-pdf-range.mjs','local-digest.mjs','local-digest-runtime/sha2.js','local-digest-runtime/utils.js','local-digest-runtime/_md.js','local-digest-runtime/_u64.js','pdf.min.mjs','pdf.worker.min.mjs']);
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
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const loopback='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({executablePath:process.env.CHROME_PATH,headless:true});
 const mobile=process.env.SOP_PAIR_MOBILE==='1';
 const ctx=await browser.newContext({viewport:{width:mobile?390:1240,height:900},deviceScaleFactor:1,isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'});
 const outside=[],cold=[],batch=[],phases=[],sent=[],faults=[];
 const runtime=await readPinnedPeerRuntime(join(producer,'..','peer-build.json'),producer,{required:process.env.SOP_REAL_RECEIVER_SMOKE==='1'});
 const origin=peerTestOrigin(runtime,loopback);
 await ctx.route(/^https?:/u,r=>routePinnedPeerRuntime(runtime,r,{localOrigin:loopback,outside}));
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
 const same=await mask.evaluate(e=>{window.pairedImage=e;return {src:e.currentSrc,clip:e.style.clipPath,decoded:e.complete&&e.naturalWidth>0&&e.naturalHeight>0,visible:getComputedStyle(e).visibility==='visible'&&getComputedStyle(e).display!=='none'};});
 assert.ok(same.decoded&&same.visible&&same.src,'A decoded translation layer must be visible on the selected source page');
 const values=[...same.clip.matchAll(/([-+]?\d+(?:\.\d+)?)%/g)].map(m=>Number(m[1])/100);assert.ok(values.length>=1&&values.length<=4,'Actual region clip must be declared');
 const [top,right=top,bottom=top,left=right]=values,clip={x:left,y:top,width:1-left-right,height:1-top-bottom},selected={x:(x-bounds.x)/bounds.width,y:(y-bounds.y)/bounds.height,width:(endX-x)/bounds.width,height:(endY-y)/bounds.height};
 const clipProof={clip,selected,covered:actualControlCovered(clip,selected,{targetCoverage:.95,frameCoverage:.95})};
 assert.ok(clipProof.covered&&clip.width<1&&clip.height<1,'The visible layer must be clipped to the actual selected region, not cover a different area: '+JSON.stringify(clipProof));
 assert.equal(await canvas.evaluate(e=>e.toDataURL()),original);
 assert.deepEqual(phases,[target]);assert.deepEqual(cold,[target]);assert.deepEqual(sent,[]);
 await p.getByRole('button',{name:'撤銷譯圖'}).click();await drag();await mask.waitFor();
 assert.equal(await mask.evaluate(e=>e===window.pairedImage),true);assert.deepEqual(phases,[target]);
 await (await pdfTool(p,'button','顯示本頁中文')).click();
 const whole=paper.locator('img.pdf-page-translation-image');
 assert.equal(await whole.evaluate((e,src)=>e===window.pairedImage&&e.currentSrc===src&&!e.style.clipPath,same.src),true);
 await p.waitForTimeout(400);
 assert.deepEqual(sent,[]);assert.deepEqual(batch,[]);assert.deepEqual(outside,[]);assert.deepEqual(faults,[]);
 console.log(JSON.stringify({profile:mobile?'mobile-chromium':'desktop-chromium',selectedPages:cold,firstMs:coldMs,clipProof,sourceUnchanged:true,repeatPeerRequests:phases.length-1,fullReused:true,fullRequestsAfterExplicitGesture:sent,legacyObservedProgress:batch,externalRequests:outside.length}));
}finally{await scratch.close();}
