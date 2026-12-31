import {makeScratch,useScratch,closeServer} from './test-scratch.mjs';
import assert from 'node:assert/strict';
import {readingLayout} from './layout-acceptance.mjs';
import {execFileSync} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {join,resolve} from 'node:path';
import {chromium,devices,webkit} from 'playwright';

const packageRoot=resolve(process.argv[2]||'pages-output');
const scratch=await makeScratch('sop-test-');
const dir=useScratch(scratch);
const fixtures=join(dir,'fixture'),prefix='/sop-browser/';
const browserErrors=[],outside=[],asset=new Set(['index.html','app.js','style.css','local-reader.js','manifest.webmanifest','icon-180.png','icon-192.png','icon-512.png']);
const server=createServer(async (req,res)=>{
 const u=new URL(req.url,'http://127.0.0.1');
 const name=u.pathname.startsWith(prefix)?u.pathname.slice(prefix.length)||'index.html':null;
 if(req.method!=='GET'||!asset.has(name)){outside.push([req.method,u.pathname]);return res.writeHead(404).end();}
 try{
  const bytes=await readFile(join(packageRoot,name));
  res.writeHead(200,{'content-type':name.endsWith('.html')?'text/html; charset=utf-8':
   name.endsWith('.css')?'text/css; charset=utf-8':name.endsWith('.png')?'image/png':name.endsWith('.webmanifest')?'application/manifest+json':'text/javascript; charset=utf-8'}).end(bytes);
 }catch{res.writeHead(404).end();}
});
let browser,phase='fixture';
scratch.prepare(()=>browser?.close(),()=>closeServer(server));
try{
 execFileSync(process.env.PYTHON||'python3',['tests/office_coverage_fixtures.py',fixtures]);
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 const origin='http://127.0.0.1:'+server.address().port;
 const ios=process.argv.includes('--webkit');
 phase='browser';
 browser=await (ios?webkit:chromium).launch(ios?{}:{executablePath:process.env.CHROME_PATH||undefined,
  args:['--disable-background-networking','--disable-component-update']});
 const profiles=ios?[['iPhone WebKit',devices['iPhone 13']]]:[['desktop', {viewport:{width:1180,height:700}}],['compact Chromium',devices['Pixel 7']]];
 for(const [name,view] of profiles){
  phase=name+' open';
  const context=await browser.newContext({...view,serviceWorkers:'block'});
  try{
   await context.route(/^https?:/u,r=>{
    const u=new URL(r.request().url()),base=u.pathname.startsWith(prefix)?u.pathname.slice(prefix.length)||'index.html':null;
    if(u.origin===origin&&r.request().method()==='GET'&&asset.has(base))return r.continue();
    outside.push([r.request().method(),u.origin,u.pathname]);return r.abort();
   });
   const page=await context.newPage();page.on('pageerror',err=>browserErrors.push(err.message));
   await page.goto(origin+prefix);
   const files=['word-complete.docx','word-limit.docx','slides-complete.pptx','slides-limit.pptx',
    'workbook-complete.xlsx','workbook-limit.xlsx','text-complete.txt','text-limit.txt'];
   await page.locator('#single-files').setInputFiles(files.map(x=>join(fixtures,x)));
   const current=()=>page.locator('.document-panel:not([hidden])');
   const open=async id=>{
    phase=name+' '+id;
    const button=page.getByRole('button',{name:'預覽 '+id,exact:true});await button.click();
    return current();
   };
   const oneRow=async ()=>{
    const geom=await page.locator('.preview-head').evaluate(h=>{
     const box=e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};},body=document.querySelector('.document-panel:not([hidden]) .document-reader'),root=document.documentElement;
     return {toolbar:box(h),body:box(body),controls:[...h.querySelectorAll('button,input,a,summary')].filter(x=>!x.closest('.office-overflow-actions')).map(box).filter(x=>x.width&&x.height),viewport:{x:0,y:0,width:root.clientWidth,height:root.clientHeight},scrollWidth:root.scrollWidth};
    });
    const result=readingLayout(geom);assert.ok(result.ok,JSON.stringify({geom,result}));
    return geom.toolbar.height;
   };
   const checked=[];
   async function complete(id,end,selector){
    const p=await open(id),found=selector?selector(p):p.getByText(end,{exact:true});
    await found.scrollIntoViewIfNeeded();
    assert.ok(await found.isVisible(),'Expected existing trailing content: '+end);
    const height=await oneRow();
    assert.equal(await p.locator('.office-coverage').count(),0,'No false partial warning');
    const reader=p.locator('.document-reader');
    await page.locator('#zoom-in').click();
    const zoom=await page.locator('#zoom-value').inputValue();
    const top=await reader.evaluate(e=>{e.scrollTop=e.scrollHeight;return e.scrollTop;});
    await page.locator('#minimize').click();
    await page.getByRole('button',{name:'切換到 '+id,exact:true}).click();
    assert.equal(await page.locator('#zoom-value').inputValue(),zoom);
    assert.equal(await reader.evaluate(e=>e.scrollTop),top);
    await page.locator('#minimize').click();checked.push({id,end,height,zoom,top});
   }
   async function capped(id,patterns,retained){
    const p=await open(id),notice=p.locator('.office-coverage').first();
    await notice.waitFor();
    for(const re of patterns)assert.match(await notice.textContent(),re);
    await p.getByText(retained,{exact:true}).scrollIntoViewIfNeeded();
    await oneRow();
    await page.locator('#minimize').click();
   }
   await complete('word-complete','W205-2');
   await capped('word-limit',[/部分預覽/u,/240 列/u,/32 欄/u],'W240-2');
   await complete('slides-complete','P85');
   await capped('slides-limit',[/100 段/u,/3,000 字元/u],'P99');
   // Check the workbook beyond the former first sheet/first 20 tabs, and retain selection.
   await complete('workbook-complete','X1-205');
   {
    const p=await open('workbook-complete');
    await p.getByRole('button',{name:'Sheet21',exact:true}).click();
    await p.getByText('X21-1',{exact:true}).waitFor();
    await page.locator('#minimize').click();
    await page.getByRole('button',{name:'切換到 workbook-complete',exact:true}).click();
    assert.equal(await p.getByRole('button',{name:'Sheet21',exact:true}).evaluate(el=>el.classList.contains('selected')),true);
    await p.getByText('X21-1',{exact:true}).waitFor();
    await page.locator('#minimize').click();
   }
   await capped('workbook-limit',[/24 個工作表/u,/240 列/u],'X1-240');
   await complete('text-complete','TEXT END',p=>p.locator('pre').filter({hasText:/TEXT END$/u}));
   {
    const p=await open('text-limit');
    const notice=await p.locator('.notice').textContent();
    assert.match(notice,/純文字預覽上限為 2 MiB/u);
    assert.equal(await p.locator('pre').count(),0,'Oversize TXT cannot silently show a partial text file');
   }
   assert.deepEqual(outside,[]);assert.deepEqual(browserErrors,[]);
   console.log(JSON.stringify({profile:name,complete:checked,partialNotices:true,workbookSelectionRetained:true,egress:outside.length}));
  }finally{await context.close();}
 }
}catch(e){console.error('Office reader coverage failed at '+phase+': '+e.message);throw e;}
finally{await scratch.close();}
