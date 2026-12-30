import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve,basename,join} from 'node:path';
import {chromium,webkit,devices} from 'playwright';
import {makeScratch,useScratch} from './test-scratch.mjs';
const ios=process.argv.includes('--webkit'),root=resolve(process.argv.slice(2).find(x=>!x.startsWith('--'))||'pages-output');
const manifest=JSON.parse(await readFile(join(root,'build.json'))),pin=JSON.parse(await readFile(new URL('./legacy-office-public-fixtures.json',import.meta.url)));
const scratch=await makeScratch('sop-legacyoffice-'),temp=useScratch(scratch),fixtureRoot=process.env.SOP_LEGACY_FIXTURES||join(temp,'fixtures');await mkdir(fixtureRoot,{recursive:true});
const fixtures=[];
for(const p of pin.files){const f=join(fixtureRoot,basename(p.path));let b;
 try{b=await readFile(f);}catch{assert.ok(!process.env.SOP_LEGACY_FIXTURES,'Missing local pinned fixture');const r=await fetch('https://raw.githubusercontent.com/LibreOffice/core/'+pin.commit+'/'+p.path);assert.ok(r.ok,'Pinned public fixture HTTP '+r.status);b=Buffer.from(await r.arrayBuffer());await writeFile(f,b);}
 assert.equal(createHash('sha256').update(b).digest('hex'),p.sha256,basename(f));fixtures.push(f);
}
const prefix='/sop-browser/',asset=new Set(Object.keys(manifest.sha256)),requests=[],outward=[];
const server=createServer(async(req,res)=>{
 const u=new URL(req.url,'http://local'),n=u.pathname.startsWith(prefix)?u.pathname.slice(prefix.length)||'index.html':null;
 if(req.method!=='GET'||!asset.has(n)){outward.push([req.method,u.pathname]);return res.writeHead(404).end();}
 requests.push(n);
 try{const b=await readFile(join(root,n));const type=n.endsWith('.html')?'text/html':n.endsWith('.css')?'text/css':n.endsWith('.wasm')?'application/wasm':n.endsWith('.png')?'image/png':n.endsWith('.webmanifest')?'application/manifest+json':'text/javascript';res.writeHead(200,{'content-type':type}).end(b);}catch{res.writeHead(404).end();}
});
let browser,phase='server';scratch.prepare(()=>browser?.close(),()=>new Promise(ok=>server.close(ok)));
try{
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));const origin='http://127.0.0.1:'+server.address().port;
 browser=await (ios?webkit:chromium).launch(ios?{}:{executablePath:process.env.CHROME_PATH||undefined,args:['--disable-background-networking','--disable-component-update']});
 const context=await browser.newContext(ios?{...devices['iPhone 13'],serviceWorkers:'allow'}:{viewport:{width:1200,height:780},serviceWorkers:'allow'});
 await context.route(/^https?:/u,r=>{const u=new URL(r.request().url()),n=u.pathname.startsWith(prefix)?u.pathname.slice(prefix.length)||'index.html':null;if(u.origin===origin&&r.request().method()==='GET'&&asset.has(n))return r.continue();outward.push([r.request().method(),u.origin,u.pathname]);return r.abort();});
 let errors=[];const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
 await page.goto(origin+prefix);await page.locator('#single-files').setInputFiles(fixtures);
 assert.equal(requests.filter(n=>n.startsWith('office-runtime/')).length,0,'Cold modern shell must not load converter');
 const capture=process.env.SOP_LEGACY_CAPTURE_DIR;
 if(capture)await mkdir(capture,{recursive:true});
 const results=[];
 const close=async()=>{if(await page.locator('#close').isVisible())await page.locator('#close').click();else{await page.locator('#office-overflow summary').click();await page.locator('#office-overflow-actions').getByRole('button',{name:'關閉這份預覽',exact:true}).click();}assert.equal(await page.locator('.document-panel:not([hidden]) iframe.advanced-office-reader').count(),0);};
 for(const file of fixtures){
  const name=basename(file).replace(/\.[^.]+$/,'');phase=name;
  await page.getByRole('button',{name:'預覽 '+name,exact:true}).click();
  await page.locator('.document-panel:not([hidden]) iframe.advanced-office-reader').waitFor({timeout:5000});
  const frame=page.frameLocator('.document-panel:not([hidden]) iframe.advanced-office-reader');
  await frame.locator('body[data-ready],body[data-failed]').waitFor({timeout:45000});
  assert.equal(await frame.locator('body').getAttribute('data-ready'),'true','Expected actual native-format Canvas preview, got '+await frame.locator('#status').textContent());
  const canvas=frame.locator('canvas').first();
  const proof=await canvas.evaluate(c=>{const {width:w,height:h}=c;const d=c.getContext('2d').getImageData(0,0,w,h).data;let dark=0,ink=0;for(let i=0;i<d.length;i+=4){if(d[i+3]&&Math.min(d[i],d[i+1],d[i+2])<224)ink++;if(d[i+3]&&Math.max(d[i],d[i+1],d[i+2])<100)dark++;}return {w,h,ink,dark};});
  assert.ok(proof.w>100&&proof.h>100&&proof.ink>50,'Expected nonempty rendered original content');
  assert.match(await frame.locator('#status').textContent(),/唯讀.*未執行巨集/u);
  const n=Number(await frame.locator('body').getAttribute('data-count'));assert.ok(n>=1);
  if(name==='vba-user-function'){assert.equal(n,3);await frame.locator('#next').click();await frame.locator('body[data-page="2"]').waitFor();await frame.locator('#prev').click();await frame.locator('body[data-page="1"]').waitFor();}
  if(name==='macro'){const bb=await canvas.boundingBox();await (ios?page.touchscreen.tap(bb.x+bb.width/2,bb.y+bb.height*.72):page.mouse.click(bb.x+bb.width/2,bb.y+bb.height*.72));assert.equal(await page.locator('dialog').count(),0,'Do not execute macro button');}
  if(capture)await page.screenshot({path:join(capture,(ios?'webkit-':'desktop-')+name+'.png')});
  results.push({name,pages:n,ink:proof.ink,dark:proof.dark});
  await close();
 }
 // Invalid source must not produce a successful blank frame or generic download.
 phase='invalid file';await page.locator('#single-files').setInputFiles({name:'broken.doc',mimeType:'application/msword',buffer:Buffer.from('not an Office document')});
 await page.getByRole('button',{name:'預覽 broken',exact:true}).click();await page.frameLocator('.advanced-office-reader').locator('body[data-failed]').waitFor({timeout:45000});await close();
 if(!ios){
  phase='offline warm engine';await context.setOffline(true);await page.locator('#single-files').setInputFiles(fixtures[0]);await page.getByRole('button',{name:'預覽 changes-in-footnote',exact:true}).click();await page.frameLocator('.advanced-office-reader').locator('body[data-ready]').waitFor({timeout:45000});await context.setOffline(false);
 }
 assert.deepEqual(errors,[]);assert.deepEqual(outward,[]);
 console.log(JSON.stringify({device:ios?'iPhone WebKit':'Chromium',actual:results,documentRequests:outward.length,offlineWarm:!ios,invalidFails:true}));
} catch(e){console.error('Legacy Office actual packaged preview: '+phase+' failed: '+e.message);throw e;}
finally{await scratch.close();}
