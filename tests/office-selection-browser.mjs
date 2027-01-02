import {sourceReaderAssets} from './local-reader-assets.mjs';
import {revealOfficeItem} from './office-reader-scroll.mjs';
import {makeScratch,useScratch,closeServer,closeChild} from './test-scratch.mjs';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {chromium} from 'playwright';
import {writeFile, readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
const scratch=await makeScratch('sop-test-');
const root=useScratch(scratch);
let server,browser,staticServer;
async function checkBold(page,body){
   const mixed=body.locator('.paragraph').filter({hasText:/^Before /});
   await revealOfficeItem(page,body,page.locator('.document-panel:visible .document-reader'),mixed);
   await mixed.evaluate(el=>{
    const w=document.createTreeWalker(el,NodeFilter.SHOW_TEXT), ns=[];
    while(w.nextNode())ns.push(w.currentNode);
    const start=ns.find(n=>n.data==='Cotton'),end=ns.find(n=>n.data.includes('swab'));
    const range=document.createRange();range.setStart(start,0);range.setEnd(end,end.data.indexOf('swab')+4);
    getSelection().removeAllRanges();getSelection().addRange(range);
   });
   await page.getByRole('button',{name:'翻譯選取文字',exact:true}).click();
   assert.equal(await mixed.textContent(),'Before 棉花棒 after.');
   const runs=await mixed.locator('.office-inline-translation').evaluateAll(es=>es.map(e=>[e.textContent,Number(getComputedStyle(e).fontWeight)>=600]));
   assert.deepEqual(runs,[['棉花',true],['棒',false]]);
   await page.getByRole('button',{name:'復原翻譯',exact:true}).click();
   assert.equal(await mixed.textContent(),'Before Cotton swab after.');
   assert.equal(await mixed.locator('strong').textContent(),'Cotton');
   await mixed.evaluate(el=>{
    const r=document.createRange();r.setStart(el.previousElementSibling.firstChild,0);r.setEnd(el.querySelector('strong').firstChild,3);
    getSelection().removeAllRanges();getSelection().addRange(r);
   });
   await page.getByRole('button',{name:'翻譯選取文字',exact:true}).click();
   await page.getByRole('status').filter({hasText:'請一次選同一段文字'}).waitFor();
   assert.equal(await mixed.textContent(),'Before Cotton swab after.');
   assert.equal(await mixed.locator('.office-inline-translation').count(),0);
}
scratch.prepare(()=>browser?.close(),()=>closeServer(staticServer),()=>closeChild(server));
try{
 const gen=spawnSync('python3',['tests/make_demo.py',root],{encoding:'utf8'});
 assert.equal(gen.status,0,gen.stderr);
 const file=join(root,'selection.txt');
 await writeFile(file,'Text Recovery Time remains.\n');
 const originals=new Map(await Promise.all(['selection.txt','demo-sop.docx','demo-sop.pptx','demo-sop.xlsx'].map(async n=>[n,await readFile(join(root,n))])));
 server=spawn('python3',['-u','app.py','--library',root,'--port','0'],{stdio:['ignore','pipe','inherit']});
 const address=await new Promise((resolve,reject)=>{
  const t=setTimeout(()=>reject(Error('loopback start timeout')),10000);
  server.stdout.on('data',b=>{const a=String(b).match(/http:\/\/127\.0\.0\.1:\d+/);if(a){clearTimeout(t);resolve(a[0]);}});
 });
 browser=await chromium.launch(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{});
 const page=await browser.newPage({viewport:{width:1440,height:900}});
 page.setDefaultTimeout(6000);
 const external=[];await page.route(/^https?:/u,r=>r.request().url().startsWith(address+'/')?r.continue():(external.push(r.request().url()),r.abort()));
 await page.addInitScript(()=>Object.defineProperty(window,'Translator',{value:undefined,configurable:true}));
 await page.goto(address);
 for(const kind of ['txt','docx','pptx','xlsx']){
  await page.locator('.card').filter({has:page.locator('.badge.'+kind)}).locator('button.open').click();
  const body=page.locator('.document-panel:visible .office-content');
  const box=body.getByText('Text Recovery Time remains.',{exact:true}).first();
  await box.waitFor();
  await box.evaluate(el=>{const n=el.firstChild,r=document.createRange();r.setStart(n,5);r.setEnd(n,18);const s=getSelection();s.removeAllRanges();s.addRange(r);});
  const pane=page.locator('.document-panel:visible .office-sheet');
  const top=await pane.evaluate(el=>el.scrollTop);
  await page.getByRole('button',{name:'翻譯選取文字',exact:true}).click();
  await body.getByText('恢復時間',{exact:true}).waitFor();
  assert.match(await body.innerText(),/Text 恢復時間 remains\./);
  assert.equal(await pane.evaluate(el=>el.scrollTop),top,kind);
  assert.ok(page.url().startsWith(address),kind);
  await page.getByRole('button',{name:'復原翻譯',exact:true}).click();
  await box.waitFor();
  await box.evaluate(el=>{const n=el.firstChild,r=document.createRange();r.setStart(n,0);r.setEnd(n,4);const s=getSelection();s.removeAllRanges();s.addRange(r);});
  await page.getByRole('button',{name:'翻譯選取文字',exact:true}).click();
  await page.getByRole('status').filter({hasText:'已保留原文'}).waitFor();
  await box.waitFor();
  if(kind==='docx')await checkBold(page,body);
  await page.locator('#minimize').click();
 }
 const mobile=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 mobile.setDefaultTimeout(6000);
 await mobile.route(/^https?:/u,r=>r.request().url().startsWith(address+'/')?r.continue():(external.push(r.request().url()),r.abort()));
 await mobile.goto(address);
 await mobile.locator('.card').filter({has:mobile.locator('.badge.txt')}).locator('button.open').tap();
 const mobileText=mobile.locator('.document-panel:visible .literal-text');
 await mobileText.evaluate(el=>{const r=document.createRange();r.setStart(el.firstChild,5);r.setEnd(el.firstChild,18);const s=getSelection();s.removeAllRanges();s.addRange(r);});
 await mobile.locator('#office-overflow summary').tap();
 await mobile.locator('#office-overflow').getByRole('button',{name:'翻譯選取文字',exact:true}).tap();
 await mobile.getByText('恢復時間',{exact:true}).waitFor();
 // Synthetic on-device model responses exercise the real packaged app branch.
 const model=await browser.newPage({viewport:{width:1440,height:900}});
 model.setDefaultTimeout(6000);
 await model.route(/^https?:/u,r=>r.request().url().startsWith(address+'/')?r.continue():(external.push(r.request().url()),r.abort()));
 await model.addInitScript(()=>Object.defineProperty(window,'Translator',{configurable:true,value:{
  availability:async()=>{window.localModelChecks=(window.localModelChecks||0)+1;return 'available';},
  create:async()=>({translate:async()=>window.localModelOutput,destroy(){}})
 }}));
 await model.goto(address);
 await model.locator('.card').filter({has:model.locator('.badge.txt')}).locator('button.open').click();
 const literal=model.locator('.document-panel:visible .literal-text');
 await literal.waitFor();
 const cases=[
  ['Rinse for 15 s.','沖洗 15 min。',false],
  ['Tighten to 2 N·m.','鎖緊到 2 N。',false],
  ['Keep ≤40 °C.','保持 >40 °F。',false],
  ['Gap: 30 nm.','間距 30 mm。',false],
  ['Preserve 5 cubic feet per minute.','維持 5 cubic feet。',false],
  ['Check 15 s then 15 s.','檢查 15 s。',false],
  ['Keep ≤40 °C.','保持 >40 °C。',false],
  ['Check ≤40 °C, then 15 s and 15 s, at 2 N·m.','確認 ≤40 °C，再等待 15 s 和 15 s，扭力 2 N·m。',true],
 ];
 for(const [source,output,ok] of cases){
  await literal.evaluate((el,[src,val])=>{
   window.localModelOutput=val;el.textContent=src;
   const range=document.createRange();range.selectNodeContents(el.firstChild);
   const s=getSelection();s.removeAllRanges();s.addRange(range);
  },[source,output]);
  await model.getByRole('button',{name:'翻譯選取文字',exact:true}).click();
  const expected=ok?'已在預覽原位':'已保留原文';
  try{await model.getByRole('status').filter({hasText:expected}).waitFor();}
  catch(e){throw Error(`Model literal case ${JSON.stringify(source)}: expected ${expected}; actual ${await literal.textContent()}`,{cause:e});}
  assert.equal(await literal.textContent(),ok?output:source,source);
 }
 assert.equal(await model.evaluate(()=>window.localModelChecks),cases.length);
 const build=join(root,'pages');
 const packageResult=spawnSync('python3',['scripts/build-pages.py',build],{encoding:'utf8'});
 assert.equal(packageResult.status,0,packageResult.stderr);
 const staticAssets={'':'index.html','app.js':'app.js','local-reader.js':'local-reader.js','style.css':'style.css'};
 for(const name of sourceReaderAssets)staticAssets[name]=name;
 const unexpected=[];
 staticServer=createServer(async(req,res)=>{
  const pathname=new URL(req.url,'http://localhost').pathname,prefix='/sop-browser/';
  const key=req.method==='GET'&&pathname.startsWith(prefix)?pathname.slice(prefix.length):null;
  if(!Object.hasOwn(staticAssets,key)){if(req.url!=='/favicon.ico')unexpected.push(req.url);res.writeHead(404).end();return;}
  const type=/\.m?js$/u.test(key)?'text/javascript':key.endsWith('.css')?'text/css':'text/html';
  res.writeHead(200,{'Content-Type':type});res.end(await readFile(join(build,staticAssets[key])));
 });
 staticServer.listen(0,'127.0.0.1');await once(staticServer,'listening');
 const staticOrigin='http://127.0.0.1:'+staticServer.address().port;
 const staticPage=await browser.newPage({viewport:{width:1440,height:900}});
 await staticPage.route(/^https?:/u,r=>r.request().url().startsWith(staticOrigin+'/')?r.continue():(external.push(r.request().url()),r.abort()));
 await staticPage.addInitScript(()=>Object.defineProperty(window,'Translator',{value:undefined}));
 await staticPage.goto(staticOrigin+'/sop-browser/');
 await staticPage.locator('#single-files').setInputFiles(join(root,'demo-sop.docx'));
 await staticPage.locator('.card').filter({has:staticPage.locator('.badge.docx')}).locator('button.open').click();
 await checkBold(staticPage,staticPage.locator('.document-panel:visible .office-content'));
 assert.deepEqual(unexpected,[]);
 for(const [name,bytes] of originals)assert.deepEqual(await readFile(join(root,name)),bytes,name);
 assert.deepEqual(external,[]);
 console.log('Office local selection: LAN and packaged Pages; cross-bold known term, cross-block hold, undo, technical literals, zero external requests.');
}finally{await scratch.close();}
