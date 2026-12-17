import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {mkdtemp,writeFile,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
const root=await mkdtemp(join(tmpdir(),'sop-office-selection-'));
let server,browser;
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
 for(const [name,bytes] of originals)assert.deepEqual(await readFile(join(root,name)),bytes,name);
 assert.deepEqual(external,[]);
 console.log('Office local selection: txt/docx/pptx/xlsx exact selection, undo, no detached view or network fallback.');
}finally{
 await browser?.close();if(server)server.kill();await rm(root,{recursive:true,force:true});
}
