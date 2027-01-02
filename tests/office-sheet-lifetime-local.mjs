import {sourceReaderAssets} from './local-reader-assets.mjs';
import {revealOfficeItem} from './office-reader-scroll.mjs';
import {makeScratch,useScratch,closeServer,closeChild} from './test-scratch.mjs';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {spawn,spawnSync} from 'node:child_process';
import {chromium} from 'playwright';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
const scratch=await makeScratch('sop-test-');
const root=useScratch(scratch);
let app,browser,pages;
const staticPages=process.argv.includes('--pages');
scratch.prepare(()=>browser?.close(),()=>closeChild(app),()=>closeServer(pages));
try{
 assert.equal(spawnSync('python3',['tests/make_demo.py',root],{encoding:'utf8'}).status,0);
 const file=join(root,'demo-sop.xlsx'),before=await readFile(file);
 let origin,entry='/';
 if(staticPages){
  const dst=join(root,'pages');
  assert.equal(spawnSync('python3',['scripts/build-pages.py',dst],{encoding:'utf8'}).status,0);
  const paths={'':'index.html','app.js':'app.js','local-reader.js':'local-reader.js','style.css':'style.css','manifest.webmanifest':'manifest.webmanifest','icon-180.png':'icon-180.png','icon-192.png':'icon-192.png','icon-512.png':'icon-512.png'};
  for(const name of sourceReaderAssets)paths[name]=name;
  pages=createServer(async(req,res)=>{
   const name=paths[new URL(req.url,'http://127.0.0.1').pathname.replace(/^\/sop-browser\//u,'')];
   if(!name)return res.writeHead(404).end();
   res.setHeader('Content-Type',/\.m?js$/u.test(name)?'text/javascript':name.endsWith('.css')?'text/css':name.endsWith('.png')?'image/png':name.endsWith('.webmanifest')?'application/manifest+json':'text/html');
   res.end(await readFile(join(dst,name)));
  });
  pages.listen(0,'127.0.0.1');await once(pages,'listening');
  origin='http://127.0.0.1:'+pages.address().port;entry='/sop-browser/';
 }else{
 app=spawn('python3',['-u','app.py','--library',root,'--port','0'],{stdio:['ignore','pipe','inherit']});
 origin=await new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>reject(Error('loopback startup expired')),10000);
  app.stdout.on('data',b=>{const m=String(b).match(/http:\/\/127\.0\.0\.1:\d+/);if(m){clearTimeout(timer);resolve(m[0]);}});
 });
 }
 browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
 const p=await browser.newPage({viewport:{width:1250,height:850}});p.setDefaultTimeout(5500);
 const outside=[];
 await p.route(/^https?:/u,r=>r.request().url().startsWith(origin+'/')?r.continue():(outside.push(1),r.abort()));
 await p.addInitScript(()=>Object.defineProperty(window,'Translator',{configurable:true,value:{
  availability:async()=> 'available',
  create:async()=>({translate:()=>new Promise(r=>{window.modelRequests??=[];window.modelRequests.push(r);window.releaseDetachedModel=r;}),destroy(){window.modelClosed=(window.modelClosed??0)+1;}})
 }}));
 await p.goto(origin+entry);
 if(staticPages)await p.locator('#single-files').setInputFiles([file,join(root,'demo-sop.docx')]);
 await p.locator('.card').filter({has:p.locator('.badge.xlsx')}).locator('button.open').click();
 const from=p.locator('.document-panel:visible').getByText('Text Recovery Time remains.',{exact:true});
 await from.evaluate(el=>{
  const range=document.createRange();range.selectNodeContents(el.firstChild);
  getSelection().removeAllRanges();getSelection().addRange(range);
 });
 const translate=p.getByRole('button',{name:'翻譯選取文字',exact:true});
 await translate.click();await p.waitForFunction(()=>typeof window.releaseDetachedModel==='function');
 await p.getByRole('button',{name:'換件記錄',exact:true}).click();
 const panel=p.locator('.document-panel:visible'),table=panel.locator('.sheet-data');
 // Read the complete new worksheet before snapshotting it. Its normal lazy
 // source rows are not stale model mutations; every actual source cell must
 // still be unchanged after the detached old-sheet request completes.
 await revealOfficeItem(p,panel,panel.locator('.document-reader'),table.getByText('換件記錄第 36 筆',{exact:true}));
 await table.getByRole('button',{name:'載入後續內容',exact:true}).waitFor({state:'detached'});
 const originalText=await table.innerText();
 assert.equal(await table.locator('tr').count(),36);
 await p.evaluate(()=>window.releaseDetachedModel('文字：恢復時間仍有保留。'));
 await p.waitForFunction(()=>window.modelClosed===1);
 await p.waitForFunction(()=>!document.querySelector('.office-selection-action').disabled);
 assert.equal(await table.innerText(),originalText,'No updates in newly selected worksheet');
 assert.deepEqual(await readFile(file),before);assert.deepEqual(outside,[]);
 const result=await p.locator('.office-selection-status').textContent();
 assert.ok(!result.includes('已在預覽原位'), 'Detached old-sheet range must not be reported as successful; status='+result);
 const sheetA=p.getByRole('button',{name:'點檢表',exact:true}),sheetB=p.getByRole('button',{name:'換件記錄',exact:true});
 const begin=async n=>{
  await from.evaluate(el=>{const range=document.createRange();range.selectNodeContents(el.firstChild);getSelection().removeAllRanges();getSelection().addRange(range);});
  await translate.click();await p.waitForFunction(value=>window.modelRequests.length===value,n);
 };
 const finish=(i,text)=>p.evaluate(([n,value])=>window.modelRequests[n](value),[i,text]);
 await sheetA.click();await begin(2);
 await sheetB.click();await sheetA.click();await begin(3);
 await finish(1,'舊視圖結果。');
 await p.waitForFunction(()=>window.modelClosed===2);
 assert.equal(await translate.isDisabled(),true,'Old request cannot change the valid current request state');
 await from.waitFor();
 await finish(2,'目前儲存格結果。');
 const translated=p.locator('.document-panel:visible .office-inline-translation');
 await translated.getByText('目前儲存格結果。',{exact:true}).or(translated.filter({hasText:'目前儲存格結果。'})).waitFor();
 assert.equal(await translated.count(),1);
 await sheetB.click();assert.equal(await p.getByRole('button',{name:'復原翻譯'}).isVisible(),false);
 await sheetA.click();await translated.waitFor();assert.equal(await p.evaluate(()=>window.modelRequests.length),3,'Returning to sheet reuses translated same cell without another model call');
 await p.getByRole('button',{name:'復原翻譯'}).click();await from.waitFor();
 await begin(4);
 await p.locator('#minimize').click();
 await p.locator('.card').filter({has:p.locator('.badge.docx')}).locator('button.open').click();
 await p.locator('#minimize').click();
 await p.locator('.dock-tab .tab-open').filter({has:p.locator('.tab-kind',{hasText:'XLS'})}).click();
 await finish(3,'離開原檔期間的舊結果。');
 await p.waitForFunction(()=>window.modelClosed===4);
 await from.waitFor();assert.equal(await translated.count(),0);
 assert.deepEqual(await readFile(file),before);assert.deepEqual(outside,[]);
 console.log('PASS '+(staticPages?'packaged Pages':'LAN')+' office live sheet epoch; stale A→B and A→B→A, overlapping valid request, same-cell reuse, current-sheet undo, dock/tab hide and reopen, untouched source, no egress.');
}finally{await scratch.close();}
