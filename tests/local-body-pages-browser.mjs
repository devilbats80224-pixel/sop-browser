import {makeScratch,useScratch,closeServer} from './test-scratch.mjs';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile, writeFile, mkdir} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {chromium,devices} from 'playwright';
import {pdfTool} from './pdf-toolbar-control.mjs';
const mobile=process.argv.includes('--android-profile');

function pdf(second,raster=false){
 const page=n=>'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents '+n+' 0 R >>';
 const text=s=>{const data=raster?'q 80 0 0 80 45 700 cm BI /W 1 /H 1 /CS /RGB /BPC 8 /F /AHx ID ff0000> EI Q\n':'BT /F1 20 Tf 42 780 Td ('+s+') Tj ET\n';return '<< /Length '+data.length+' >>\nstream\n'+data+'endstream';};
 const objs=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R 6 0 R] /Count 2 >>',page(5),
  '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',text('First page generic'),page(7),text(second)];
 let bytes='%PDF-1.4\n';const offsets=[];
 for(const [i,o] of objs.entries()){offsets.push(bytes.length);bytes+=(i+1)+' 0 obj\n'+o+'\nendobj\n';}
 const xref=bytes.length;
 bytes+='xref\n0 8\n0000000000 65535 f \n'+offsets.map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('');
 return Buffer.from(bytes+'trailer\n<< /Size 8 /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n');
}
const output=resolve(process.argv[2]??'pages-output');
const scratch=await makeScratch('sop-test-');
const root=useScratch(scratch);
let server,browser,ctx,phase='stage';
scratch.prepare(()=>ctx?.close(),()=>browser?.close(),()=>closeServer(server));
try{
 const a=join(root,'A'),b=join(root,'B'),raster=join(root,'Raster'),bad=join(root,'Malformed');
 for(const f of [a,b,raster,bad])await mkdir(f);
 await writeFile(join(a,'manual.pdf'),pdf('Qsyntheticchamber part code'));
 await writeFile(join(b,'manual.pdf'),pdf('Zdifferentreplace part code'));
 await writeFile(join(raster,'manual.pdf'),pdf('',true));
 await writeFile(join(bad,'manual.pdf'),Buffer.from('%PDF-1.4\nnot a usable document'));
 const types={html:'text/html',js:'text/javascript',mjs:'text/javascript',css:'text/css'};
 const allowed=new Set(['index.html','local-reader.js','app.js','style.css','mobile-pdf.mjs','local-pdf-range.mjs','local-digest.mjs','local-digest-runtime/sha2.js','local-digest-runtime/utils.js','local-digest-runtime/_md.js','local-digest-runtime/_u64.js','pdf.min.mjs','pdf.worker.min.mjs']);
 server=createServer(async(req,res)=>{
  const path=new URL(req.url,'http://127.0.0.1').pathname.replace(/^\/sop-browser\//u,'')||'index.html';
  if(req.method!=='GET'||!allowed.has(path)){res.writeHead(404).end();return;}
  res.writeHead(200,{'content-type':types[path.split('.').at(-1)],'Cache-Control':'no-store'}).end(await readFile(join(output,path)));
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const origin='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{});ctx=await browser.newContext(mobile?devices['Pixel 5']:{});
 await ctx.addInitScript(()=>Object.defineProperty(window,"showDirectoryPicker",{value:undefined,configurable:true}));

 const ext=[],unknown=[],errors=[];
 await ctx.route(/^https?:/u,r=>{
  const u=new URL(r.request().url());
  if(u.origin!==origin){ext.push(u.protocol);return r.abort();}
  if(r.request().method()!=='GET'||!allowed.has(u.pathname.replace(/^\/sop-browser\//u,'')||'index.html'))unknown.push(u.pathname);
  return r.continue();
 });
 const page=await ctx.newPage();page.setDefaultTimeout(5200);page.on('pageerror',()=>errors.push(1));
 const pick=async folder=>{
  const [chooser]=await Promise.all([page.waitForEvent('filechooser'),page.locator('#pick-folder').click()]);
  await chooser.setFiles(folder);await page.getByText(/已讀取 1 份本機文件/u).waitFor();
 };
 const search=page.locator('#query'),select=()=>page.locator('.card button').first(),toggle=()=>page.locator('#minimize').click();
 const add=()=>pdfTool(page,'button','加入本機內文搜尋');
 const remove=()=>pdfTool(page,'button','取消／移除本機內文搜尋');
 phase='native selection';await page.goto(origin+'/sop-browser/');await pick(a);
 await search.fill('Qsyntheticchamber');await page.getByText('找不到符合的手冊').waitFor();await search.clear();
 await select().click();
 phase='pending explicit cancel and late native result refusal';
 await (await add()).waitFor();
 await page.evaluate(()=>{
  const panel=document.querySelector('.document-panel'),original=panel.pdfLocalSearchTerms;
  panel.pdfLocalSearchTerms=async(...args)=>{const actual=await original(...args);return new Promise(resolve=>{window.releaseFixtureNativeResult=()=>{panel.pdfLocalSearchTerms=original;resolve(actual);};});};
 });
 await (await add()).click();await page.waitForFunction(()=>typeof window.releaseFixtureNativeResult==='function');
 await (await remove()).click();await page.evaluate(()=>window.releaseFixtureNativeResult());
 await toggle();await search.fill('Qsyntheticchamber');await page.getByText('找不到符合的手冊').waitFor();
 await search.clear();await select().click();
 phase='normal button extracts only the open PDF';
 await page.evaluate(()=>{
  window.fixtureDigests=0;const original=SopLocal.digest;
  SopLocal.digest=(...args)=>{window.fixtureDigests++;return original(...args);};
 });
 await (await add()).click();
 await page.getByText(/已加入可讀原文/u).waitFor();
 assert.equal(await page.evaluate(()=>window.fixtureDigests),0,'mounted verified PDF source must not be rehashed');
 await toggle();await search.fill('Qsyntheticchamber');
 phase='result opens physical second page';
 const result=page.getByRole('button',{name:/manual 第 2 頁（已核對內文）/u});await result.click();
 await page.locator('.pdf-viewer[data-rendered-page="2"]').waitFor();
 phase='revoked result cannot reappear';await (await remove()).click();
 await page.getByText(/搜尋不再包含這份內文/u).waitFor();await toggle();
 await page.getByText('找不到符合的手冊').waitFor();
 phase='same-name replacement does not inherit the digest';await search.clear();await select().click();await (await add()).click();
 await page.getByText(/已加入可讀原文/u).waitFor();await toggle();await pick(b);await search.fill('Qsyntheticchamber');
 await page.getByText('找不到符合的手冊').waitFor();await search.clear();await select().click();await (await add()).click();
 await page.getByText(/已加入可讀原文/u).waitFor();await toggle();await search.fill('Zdifferentreplace');await result.waitFor();
 phase='raster-only PDF remains viewable but no guessed searchable text';
 await search.clear();await pick(raster);await select().click();await (await add()).click();
 await page.getByText('沒有可加入的原生 PDF 文字；未執行 OCR。',{exact:true}).waitFor();
 await page.locator('.pdf-viewer[data-rendered-page="1"]').waitFor();await toggle();
 phase='malformed PDF cannot register any native search input';
 await pick(bad);await select().click();
 await page.getByText(/無法在網頁內顯示這份 PDF/u).waitFor();
 assert.equal(await page.getByRole('button',{name:'加入本機內文搜尋',exact:true}).count(),0);await toggle();await search.fill('Zdifferentreplace');
 await page.getByText('找不到符合的手冊').waitFor();
 assert.deepEqual(ext,[]);assert.deepEqual(unknown,[]);assert.deepEqual(errors,[]);
 console.log('PASS exact Pages picker opt-in, no pre-search, actual page 2, revoke, same-name byte replacement, raster/malformed refused, zero redundant digest of mounted source, no file/API/network traffic');
}catch(e){console.error('SOP local native search first failing phase:',phase);throw e;}
finally{await scratch.close();}
