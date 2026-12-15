import assert from 'node:assert/strict';
import {readFile,stat,mkdtemp,copyFile,rm} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {join,extname,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {createServer} from 'node:http';
import {webkit,chromium,devices} from 'playwright';
const [folder,source,profile='webkit',shot]=process.argv.slice(2),root=resolve(folder);
const mount=await mkdtemp(join(tmpdir(),'sop-browser-fixture-'));
await copyFile(source,join(mount,'public-manual.pdf'));
const assets=new Set(['/sop-browser/index.html','/sop-browser/app.js','/sop-browser/local-reader.js','/sop-browser/style.css','/sop-browser/mobile-pdf.mjs','/sop-browser/pdf.min.mjs','/sop-browser/pdf.worker.min.mjs','/offline-manual-translator/sop-pdf.html','/offline-manual-translator/index.html']);
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css'};
const server=createServer(async(req,res)=>{
 const raw=new URL(req.url,'http://127.0.0.1').pathname;const path=raw.endsWith('/')?raw+'index.html':raw;
 if(!assets.has(path)||req.method!=='GET')return res.writeHead(404).end();
 const file=join(root,path);try{const size=(await stat(file)).size;res.writeHead(200,{'content-type':mime[extname(path)],'content-length':size});createReadStream(file).pipe(res);}catch{res.writeHead(404).end();}
});await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
let browser;
try{
 const ios=profile==='webkit';browser=await (ios?webkit:chromium).launch(ios?{}:{executablePath:process.env.CHROME_PATH});
 const c=await browser.newContext(ios?devices['iPhone 13']:{viewport:{width:1250,height:850}});
 const outside=[];await c.route(/^https?:/u,r=>r.request().url().startsWith(base+'/')&&r.request().method()==='GET'?r.continue():(outside.push(r.request().method()),r.abort()));
 const p=await c.newPage();const errors=[];p.on('pageerror',e=>errors.push(String(e)));
 await p.goto(base+'/sop-browser/index.html');
 await p.locator('#folder-files').setInputFiles(mount);
 await p.locator('.card button.open').click();
 await p.locator('.pdf-viewer[data-rendered-page="1"]').waitFor();
 await p.getByRole('button',{name:'下一頁',exact:true}).click();
 await p.locator('.pdf-viewer[data-rendered-page="2"]').waitFor();
 const start=performance.now();
 await p.getByRole('button',{name:'翻成中文',exact:true}).click({timeout:10000});
 await p.locator('.pdf-viewer[data-translated-page="2"] img').waitFor({timeout:140000});
 const rendered=await p.locator('.pdf-viewer').evaluate(async el=>{
  const a=el.querySelector('canvas'),b=el.querySelector('img');
  await b.decode();const w=120,h=150, sample=src=>{const cv=document.createElement('canvas');cv.width=w;cv.height=h;cv.getContext('2d').drawImage(src,0,0,w,h);return cv.toDataURL();};
  return {sourceWidth:a.width,zhWidth:b.naturalWidth,page:el.dataset.renderedPage,translationPage:el.dataset.translatedPage,changedPixels:sample(a)!==sample(b)};
 });
 assert.equal(rendered.page,'2');assert.equal(rendered.translationPage,'2');assert.ok(rendered.sourceWidth>200&&rendered.zhWidth>200);assert.equal(rendered.changedPixels,true);
 await p.getByRole('button',{name:'看原文',exact:true}).click();
 await p.locator('.pdf-viewer[data-rendered-page="2"] canvas').waitFor();
 await p.getByRole('button',{name:'翻成中文',exact:true}).click();
 await p.locator('#minimize').click();
 await p.locator('.dock-tab .tab-open').click();
 await p.locator('.pdf-viewer[data-translated-page="2"] img').waitFor();
 if(shot)await p.screenshot({path:shot+'-sop.png'});
 await p.getByRole('button',{name:'翻譯翻譯',exact:true}).click();
 const app=p.frameLocator('iframe.translation-app');
 await app.getByRole('heading',{name:'離線翻譯整份設備文件'}).waitFor({timeout:50000});
 await app.locator('#file').waitFor({state:'attached'});
 if(shot)await p.screenshot({path:shot+'-translator.png'});
 await p.getByRole('button',{name:'SOP 檔案庫',exact:true}).click();
 await p.locator('.pdf-viewer[data-translated-page="2"] img').waitFor();
 assert.deepEqual(outside,[]);
 assert.deepEqual(errors,[]);
 console.log(JSON.stringify({profile,...rendered,translatedPageMs:Math.round(performance.now()-start),outsideRequests:outside.length}));
}finally{await browser?.close();server.closeAllConnections();await new Promise(r=>server.close(r));await rm(mount,{recursive:true,force:true});}
