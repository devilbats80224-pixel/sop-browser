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
const ios=profile==='webkit',device=ios?'mobile':'desktop',name='foamtec-01.pdf';
const sha=b=>createHash('sha256').update(b).digest('hex'),original=await readFile(source);
assert.equal(original.length,2892117);assert.equal(sha(original),'4431086f75505db82509604209c2d959cff6cc6fc897aa3b67170e91cb85fc61');
const evidence=[],scratch=await makeScratch('sop-publicguide-'),mount=useScratch(scratch);

const assets=new Set(['/sop-browser/index.html','/sop-browser/app.js','/sop-browser/local-reader.js','/sop-browser/style.css','/sop-browser/mobile-pdf.mjs','/sop-browser/pdf.min.mjs','/sop-browser/pdf.worker.min.mjs','/offline-manual-translator/sop-full.html']);
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css'};
const server=createServer(async(req,res)=>{const raw=new URL(req.url,'http://127.0.0.1').pathname,p=raw.endsWith('/')?raw+'index.html':raw;if(!assets.has(p)||req.method!=='GET')return res.writeHead(404).end();try{const f=join(root,p),size=(await stat(f)).size;res.writeHead(200,{'content-type':mime[extname(f)],'content-length':size});createReadStream(f).pipe(res);}catch{res.writeHead(404).end();}});
let browser;scratch.prepare(()=>browser?.close(),()=>closeServer(server));
try{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 browser=await (ios?webkit:chromium).launch();const c=await browser.newContext(ios?devices['iPhone 13']:{viewport:{width:1280,height:840}});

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
 await p.locator('#single-files').setInputFiles({name,mimeType:'application/pdf',buffer:original});
 await p.locator('.card button.open').click();await p.locator('.pdf-viewer[data-rendered-page="1"]').waitFor();
 const fit=await pdfTool(p,'button','適合整頁');await fit.click();await p.locator('.pdf-viewer[data-rendered-page="1"]').waitFor();
 const paper=p.locator('.pdf-paper[data-page="1"]'),canvas=paper.locator('canvas:not([hidden])');await canvas.waitFor();
 const region=await pdfTool(p,'button','框選翻譯');await capture(profile+'-region-control.png',region,[],true);await region.click();
 const overflow=p.locator('#reader-overflow');if(ios&&await overflow.evaluate(e=>e.open))await overflow.locator('summary').click();
 await p.locator('#reader-region[data-same-paper]').waitFor();
 const bounds=await paper.boundingBox();assert.ok(bounds);
 const start={x:Math.round(bounds.x+bounds.width*.21),y:Math.round(bounds.y+bounds.height*.23),id:1};
 const finish={x:Math.round(bounds.x+bounds.width*.79),y:Math.round(bounds.y+bounds.height*.30),id:1};
 assert.ok(start.y>0&&finish.y<p.viewportSize().height);
 const rgba=await canvas.evaluate(el=>el.toDataURL());
 let touch;
 if(ios){touch=p._connection.toImpl(p).delegate._pageProxySession;assert.equal(typeof touch?.send,'function');await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[start]});}
 else{await p.mouse.move(start.x,start.y);await p.mouse.down();}
 for(let i=1;i<=6;i++){const point={x:start.x+(finish.x-start.x)*i/6,y:start.y+(finish.y-start.y)*i/6,id:1};if(ios)await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[point]});else await p.mouse.move(point.x,point.y);}
 const rubber=paper.locator('.sop-region-rubberband');await rubber.waitFor();const band=await rubber.boundingBox();assert.ok(band&&band.width>20&&band.height>10);
 // Actual in-view green selection (no simulated result or fake pointer).
 const selection=await p.screenshot({scale:'css',animations:'disabled'}),selectionName=profile+'-region-selection.png';await writeFile(join(shot,selectionName),selection,{flag:'wx'});evidence.push({file:selectionName,sha256:sha(selection),bytes:selection.length,dimensions:[selection.readUInt32BE(16),selection.readUInt32BE(20)],control:band,controls:[band]});
 if(ios)await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[finish]});else await p.mouse.up();
 const mask=paper.locator('img.pdf-existing-translation-mask');await mask.waitFor({timeout:110000});await mask.evaluate(e=>e.decode());assert.equal(await canvas.evaluate(e=>e.toDataURL()),rgba,'Original PDF canvas unchanged');
 const witness=await mask.evaluate(e=>({clip:e.style.clipPath,width:e.naturalWidth,height:e.naturalHeight,ready:e.complete}));assert.ok(witness.ready&&witness.clip.startsWith('inset(')&&witness.width>200&&witness.height>200);
 await capture(profile+'-region-result.png',p.locator('#region-undo'),[],true);
 await p.locator('#region-back').click();const show=await pdfTool(p,'button','顯示本頁中文');await show.click();if(ios&&await overflow.evaluate(e=>e.open))await overflow.locator('summary').click();
 const slider=p.getByRole('slider',{name:'原文與中文草稿對照'});await slider.waitFor();assert.ok(await slider.isEnabled());
 // Native keyboard or actual click at distinct positions; no fabricated target.
 await slider.focus();await slider.press('Home');assert.equal(await slider.inputValue(),'0');await capture(profile+'-slider-original.png',slider,[],true);
 await slider.press('End');assert.equal(await slider.inputValue(),'100');await capture(profile+'-slider-chinese.png',slider,[],true);
 await slider.press('Home');for(let i=0;i<50;i++)await slider.press('ArrowRight');assert.equal(await slider.inputValue(),'50');await capture(profile+'-slider-split.png',slider,[],true);
 assert.deepEqual(outside,[]);assert.deepEqual(errors,[]);assert.equal(evidence.length,6);
 await writeFile(join(shot,profile+'-capture.json'),JSON.stringify({schema:'sop-actual-public-region-slider-v1',commit:process.env.GITHUB_SHA,publicSource:'foamtec-01',sourceSHA:sha(original),sourceBytes:original.length,physicalPhone:false,evidence,actualRegionOriginalCanvasUnchanged:true,actualRegionMask:true,sliderPositions:[0,50,100],outward:0,completeTranslationClaim:false},null,2),{flag:'wx'});
 console.log(JSON.stringify({profile,actualRegionMask:true,sliderPositions:[0,50,100],outward:0,captures:evidence.length}));
}finally{await scratch.close();}
