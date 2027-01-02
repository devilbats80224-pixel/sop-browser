import {makeScratch,useScratch,closeServer} from './test-scratch.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {join,resolve} from 'node:path';
import {once} from 'node:events';
import {spawnSync} from 'node:child_process';
import {chromium,devices} from 'playwright';
import {pdfTool,closePdfTools} from './pdf-toolbar-control.mjs';
const root=resolve(process.argv[2]??'pages-output');
const scratch=await makeScratch('sop-test-');
const tmp=useScratch(scratch);
const gen=spawnSync('python3',['tests/make_demo.py','--bridge-smoke',tmp],{encoding:'utf8'});
assert.equal(gen.status,0,gen.stderr);
const assets=['index.html','app.js','local-reader.js','style.css','mobile-pdf.mjs','local-pdf-range.mjs','local-digest.mjs','local-digest-runtime/sha2.js','local-digest-runtime/utils.js','local-digest-runtime/_md.js','local-digest-runtime/_u64.js','pdf.min.mjs','pdf.worker.min.mjs','manifest.webmanifest','icon-180.png','icon-192.png','icon-512.png'];
const server=createServer(async(req,res)=>{
 const pathname=new URL(req.url,'http://localhost').pathname,prefix='/sop-browser/';
 const name=pathname.startsWith(prefix)?pathname.slice(prefix.length)||'index.html':null;
 if(req.method!=='GET'||!assets.includes(name))return res.writeHead(404).end();
 res.writeHead(200,{'Content-Type':name.endsWith('.html')?'text/html':name.endsWith('.css')?'text/css':name.endsWith('.png')?'image/png':name.endsWith('.webmanifest')?'application/manifest+json':'text/javascript'}).end(await readFile(join(root,name)));
});
let browser;
scratch.prepare(()=>browser?.close(),()=>closeServer(server));
try{
 server.listen(0,'127.0.0.1');await once(server,'listening');
 browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
 for(const [label,options] of [['Pixel7 touch',devices['Pixel 7']],['desktop',{viewport:{width:1100,height:780}}]]){
  const ctx=await browser.newContext(options),page=await ctx.newPage(),origin='http://127.0.0.1:'+server.address().port,egress=[];
  await page.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():(egress.push(r.request().url()),r.abort()));
  await page.goto(origin+'/sop-browser/');
  await page.locator('#single-files').setInputFiles(join(tmp,'demo-sop.pdf'));
  await page.locator('.card button.open').click();
  await page.locator('.pdf-viewer[data-rendered-page="1"]').waitFor();
  await (await pdfTool(page,'button','下一頁')).click();
  await page.locator('.pdf-viewer[data-rendered-page="2"]').waitFor();
  const zoom=async value=>{
   const z=await pdfTool(page,'spinbutton','縮放比例');await z.fill(String(value));await z.press('Enter');await closePdfTools(page);
   await page.waitForFunction(v=>document.querySelector('.pdf-viewer')?.dataset.zoom===String(v),value);
  };
  const bounds=()=>page.locator('.pdf-stage').evaluate(stage=>{
   const paper=stage.querySelector('.pdf-paper[data-page="2"]');
   const get=()=>{
    const s=stage.getBoundingClientRect(),p=paper.getBoundingClientRect();
    return {left:p.left-s.left,right:s.left+stage.clientWidth-p.right,offset:stage.scrollLeft};
   };
   stage.scrollLeft=0;const start=get();stage.scrollLeft=1e6;return {start,end:get()};
  });
  for(const value of [125,100,175,100]){
   await zoom(value);
   const b=await bounds();
   assert.ok(b.start.left>=-.5,`${label} ${value}% left original page clipped at minimum pan: ${JSON.stringify(b)}`);
   assert.ok(b.end.right>=-.5,`${label} ${value}% right original page clipped at maximum pan: ${JSON.stringify(b)}`);
   if(value===100)assert.equal(b.end.offset,0,`${label}: restoring old 100% clears horizontal pan`);
   else assert.ok(b.end.offset>0,`${label}: zoomed rail must allow panning`);
   assert.equal(await page.getByRole('spinbutton',{name:'PDF 頁碼'}).inputValue(),'2');
   console.log(JSON.stringify({label,value,...b}));
  }
  await zoom(125);await (await pdfTool(page,'button','適合整頁')).click();await closePdfTools(page);
  await page.waitForFunction(()=>document.querySelector('.pdf-rail')?.classList.contains('pdf-fit-sheets'));
  const fitted=await bounds();
  assert.ok(fitted.start.left>=-.5&&fitted.end.right>=-.5&&fitted.end.offset===0,'Fit must show both edges');
  assert.equal(await page.getByRole('spinbutton',{name:'PDF 頁碼'}).inputValue(),'2');
  assert.deepEqual(egress,[]);await ctx.close();
 }
}finally{await scratch.close();}
