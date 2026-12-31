import assert from 'node:assert/strict';
import {readingLayout} from './layout-acceptance.mjs';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve,join,extname} from 'node:path';
import {makeScratch,useScratch,closeServer} from './test-scratch.mjs';
const require=createRequire(import.meta.url),{chromium,webkit}=require('playwright');
const root=resolve(process.argv[2]||'pages-output'),engine=process.argv.includes('--webkit')?webkit:chromium;
const names=new Set(['index.html','app.js','style.css','local-reader.js','manifest.webmanifest','icon-180.png','icon-192.png','icon-512.png']),types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.webmanifest':'application/manifest+json'},outside=[];
const server=createServer(async(req,res)=>{const name=new URL(req.url,'http://localhost').pathname.slice(1)||'index.html';if(!names.has(name))return res.writeHead(404).end();try{res.setHeader('Content-Type',types[extname(name)]);res.end(await readFile(join(root,name)));}catch{return res.writeHead(404).end();}});
const scratch=await makeScratch('sop-mobile-');useScratch(scratch);let browser;
scratch.prepare(()=>browser?.close(),()=>closeServer(server));
try{
 const directory=join(scratch.path,'PUBLIC-DEMO');await mkdir(directory);await writeFile(join(directory,'ALPHA-TRAINING.txt'),'PUBLIC SYNTHETIC TRAINING ONLY\nReadable preview text.');await writeFile(join(directory,'BETA-GUIDE.txt'),'PUBLIC SYNTHETIC GUIDE ONLY');
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port+'/';
 browser=await engine.launch(process.env.SOP_VISUAL_CHROME&&engine===chromium?{executablePath:process.env.SOP_VISUAL_CHROME}:{});const context=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:1,isMobile:true,hasTouch:true,serviceWorkers:'block'});await context.route(/^https?:/u,r=>r.request().url().startsWith(url)?r.continue():(outside.push(r.request().url()),r.abort()));const p=await context.newPage();await p.goto(url);
 const all=p.locator('#quick [data-mode="all"]'),favorites=p.locator('#quick [data-mode="favorites"]'),recent=p.locator('#quick [data-mode="recent"]');
 await p.locator('#folder-files').setInputFiles(directory);await p.waitForFunction(()=>document.querySelectorAll('.card').length===2);
 await p.getByRole('button',{name:'預覽 ALPHA-TRAINING'}).click();const text=p.locator('.literal-text');await text.waitFor({state:'visible'});assert.match(await text.innerText(),/Readable preview text/);
 const geometry=await p.locator('.preview-head').evaluate(h=>{const box=e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};},body=document.querySelector('.document-panel:not([hidden]) .document-reader'),root=document.documentElement;return {toolbar:box(h),body:box(body),controls:[...h.querySelectorAll('button,input,a,summary')].filter(x=>!x.closest('.office-overflow-actions')).map(box).filter(x=>x.width&&x.height),viewport:{x:0,y:0,width:root.clientWidth,height:root.clientHeight},scrollWidth:root.scrollWidth};});const layout=readingLayout(geometry);assert.ok(layout.ok,JSON.stringify({geometry,layout}));
 const contrast=await text.evaluate(e=>{const parse=v=>v.match(/[\d.]+/g).slice(0,3).map(Number),linear=v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;},lum=c=>c.map(linear).reduce((n,v,i)=>n+v*[.2126,.7152,.0722][i],0);let bg=getComputedStyle(e).backgroundColor;for(let p=e.parentElement;p&&(/rgba\([^)]*, 0\)|transparent/.test(bg));p=p.parentElement)bg=getComputedStyle(p).backgroundColor;const fg=getComputedStyle(e).color,a=lum(parse(fg)),b=lum(parse(bg));return {fg,bg,ratio:(Math.max(a,b)+.05)/(Math.min(a,b)+.05)};});assert.ok(contrast.ratio>=4.5,`Actual text foreground/background contrast must remain readable: ${JSON.stringify(contrast)}`);
 await p.locator('#minimize').click();
 assert.ok(await all.isVisible()&&await favorites.isVisible()&&await recent.isVisible(),'Mobile library shortcuts must be visible and actionable, not in a hidden sidebar');
 const star=p.getByRole('button',{name:'收藏 ALPHA-TRAINING'});await star.click();await favorites.click();await p.waitForFunction(()=>document.querySelectorAll('.card').length===1&&document.querySelector('#list-title').textContent==='我的收藏');assert.match(await p.locator('.card .open').innerText(),/ALPHA-TRAINING/);
 await recent.click();await p.waitForFunction(()=>document.querySelector('#list-title').textContent==='最近開啟'&&document.querySelectorAll('.card').length===1);assert.match(await p.locator('.card .open').innerText(),/ALPHA-TRAINING/);
 await all.click();await p.waitForFunction(()=>document.querySelectorAll('.card').length===2);assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),390);assert.deepEqual(outside,[]);console.log('PASS mobile real favorite, recent, return-all and literal text contrast',contrast);
 await context.close();
}finally{await scratch.close(()=>browser?.close(),()=>closeServer(server));}
