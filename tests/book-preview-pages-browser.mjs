import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {buildZip} from '../web/office-runtime/cupertino-files/dist/base/zip.js';
import {openLocalZip} from '../web/local-zip.mjs';
import {resolve,basename,join} from 'node:path';
import {chromium,webkit,devices} from 'playwright';
import {makeScratch,useScratch} from './test-scratch.mjs';
const cacheOnly=process.argv.includes('--cache-only'),ios=process.argv.includes('--webkit'),mobile=ios||process.argv.includes('--mobile'),root=resolve(process.argv.slice(2).find(x=>!x.startsWith('--'))||'pages-output');
const manifest=JSON.parse(await readFile(join(root,'build.json'))),pin=JSON.parse(await readFile(new URL('./book-preview-public-fixtures.json',import.meta.url)));
const scratch=await makeScratch('sop-bookpreview-'),temp=useScratch(scratch),fixtureRoot=process.env.SOP_BOOK_FIXTURES||join(temp,'fixtures');await mkdir(fixtureRoot,{recursive:true});
const fixtures=[];
for(const p of pin.files){
 let f=p.local?resolve(p.local):join(fixtureRoot,basename(p.path)),b;
 try{b=await readFile(f);}catch{assert.ok(!p.local&&!process.env.SOP_BOOK_FIXTURES,'Missing pinned source fixture');const r=await fetch('https://raw.githubusercontent.com/'+p.repository+'/'+p.commit+'/'+p.path);assert.ok(r.ok,'Pinned public fixture HTTP '+r.status);b=Buffer.from(await r.arrayBuffer());await writeFile(f,b);}
 assert.equal(createHash('sha256').update(b).digest('hex'),p.sha256,basename(f));fixtures.push(f);
}
const prefix='/sop-browser/',asset=new Set(Object.keys(manifest.sha256)),requests=[],outward=[];
const server=createServer(async(req,res)=>{
 const u=new URL(req.url,'http://local'),n=u.pathname.startsWith(prefix)?u.pathname.slice(prefix.length)||'index.html':null;
 if(req.method!=='GET'||!asset.has(n)){outward.push([req.method,u.pathname]);return res.writeHead(404).end();}
 requests.push(n);try{const b=await readFile(join(root,n));const type=n.endsWith('.html')?'text/html':n.endsWith('.css')?'text/css':n.endsWith('.wasm')?'application/wasm':n.endsWith('.png')?'image/png':n.endsWith('.webmanifest')?'application/manifest+json':'text/javascript';res.writeHead(200,{'content-type':type}).end(b);}catch{res.writeHead(404).end();}
});
let browser,phase='server';scratch.prepare(()=>browser?.close(),()=>new Promise(ok=>server.close(ok)));
try{
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));const origin='http://127.0.0.1:'+server.address().port;
 browser=await (ios?webkit:chromium).launch(ios?{}:{executablePath:process.env.CHROME_PATH||undefined,args:['--disable-background-networking','--disable-component-update']});
 const context=await browser.newContext(mobile?{...devices['iPhone 13'],serviceWorkers:cacheOnly?'block':'allow'}:{viewport:{width:1200,height:780},serviceWorkers:cacheOnly?'block':'allow'});
 if(cacheOnly)await context.addInitScript(()=>{
  // Simulate browsers that expose ServiceWorker but never settle registration
  // when the user's privacy settings forbid storage. Actual valid document
  // bytes and invalid documents must still progress through the packaged UI.
  window.__cacheRegisterCalls=0;
  if(navigator.serviceWorker)Object.defineProperty(navigator.serviceWorker,'register',{configurable:true,value:()=>{window.__cacheRegisterCalls++;return new Promise(()=>{});}});
 });
 await context.route(/^https?:/u,r=>{const u=new URL(r.request().url()),n=u.pathname.startsWith(prefix)?u.pathname.slice(prefix.length)||'index.html':null;if(u.origin===origin&&r.request().method()==='GET'&&asset.has(n))return r.continue();outward.push([r.request().method(),u.origin,u.pathname]);return r.abort();});
 const page=await context.newPage();let errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>{outward.push(['active-dialog',d.type()]);d.dismiss();});
 await page.goto(origin+prefix);assert.equal(requests.filter(n=>n.startsWith('office-runtime/')).length,0);const capture=process.env.SOP_BOOK_CAPTURE_DIR;if(capture)await mkdir(capture,{recursive:true});
 const close=async()=>{if(await page.locator('#close').isVisible())await page.locator('#close').click();else{await page.locator('#office-overflow summary').click();await page.locator('#office-overflow-actions').getByRole('button',{name:'關閉這份預覽',exact:true}).click();}assert.equal(await page.locator('.document-panel:not([hidden]) iframe.advanced-office-reader').count(),0);};
 const open=async file=>{
  const name=basename(file).replace(/\.[^.]+$/,'');phase=basename(file);await page.locator('#single-files').setInputFiles(file);await page.getByRole('button',{name:'預覽 '+name,exact:true}).click();
  await page.locator('.advanced-office-reader').waitFor({timeout:5000});const f=page.frameLocator('.advanced-office-reader');await f.locator('body[data-ready],body[data-failed]').waitFor({timeout:cacheOnly?8000:45000});
  assert.equal(await f.locator('body').getAttribute('data-ready'),'true',await f.locator('#status').textContent());return f;
 };
 const next=async(f,n)=>{await f.locator('#next').click();await f.locator('body[data-page="'+n+'"]').waitFor();};
 const photo=async f=>{const im=f.locator('#surface img').first();await im.waitFor();assert.ok(await im.evaluate(e=>e.complete&&e.naturalWidth>10), 'Expected actual decodable embedded image');};
 const proof=[];
 for(const file of fixtures.filter(f=>!cacheOnly||basename(f)==='testRTF.rtf')){
  const name=basename(file),f=await open(file),body=f.locator('#surface'),status=await f.locator('#status').textContent();
  if(name==='testRTF.rtf'){if(cacheOnly)assert.equal(await f.locator('body').evaluate(()=>window.__cacheRegisterCalls),1,'Actual reader attempted the deliberately unsettled optional cache');assert.match(await body.textContent(),/Test d.indexation Word/u);assert.match(status,/唯讀/);}
  else if(name==='testEPUB.epub'){
   assert.equal(Number(await f.locator('body').getAttribute('data-count')),4);await photo(f);await next(f,2);await next(f,3);
   assert.match(await body.textContent(),/This is the text for chapter One/);assert.equal(await body.locator('li').count(),2);assert.doesNotMatch(await body.textContent(),/nothing to see here|nor here/);assert.equal(await body.locator('script,style,iframe,object,a[href]').count(),0);
   await next(f,4);assert.match(await body.textContent(),/This is the text for chapter Two/);assert.match(await body.locator('table').textContent(),/Table headerTable data/u);assert.equal(await body.locator('table').count(),1);
   if(capture)await page.screenshot({scale:'css',path:join(capture,(mobile?'mobile':'desktop')+'-epub.png')});
  }
  else if(name==='libetonyek-pages5-extra-dir.pages'){assert.match(await body.textContent(),/Project Proposal/);await photo(f);assert.ok(await body.locator('table').count()>0);assert.match(status,/並非 Apple 原樣版面/);}
  else if(name==='numbers-parser-v14.4-issue102.numbers'){assert.match(await body.textContent(),/Cheetah/);assert.ok(await body.locator('table').count()>0);assert.match(status,/並非 Apple 原樣版面/);}
  else if(name==='testPages.pages'){assert.match(status,/原文件內嵌的 QuickLook PDF/);assert.equal(Number(await f.locator('body').getAttribute('data-count')),2);await next(f,2);const canvas=body.locator('canvas');assert.ok(await canvas.evaluate(c=>{const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;return d.some((v,i)=>i%4===0&&v<150);}), 'Original second PDF page is not empty');}
  else if(name==='numbers2-file.numbers'){assert.match(status,/舊版 Numbers 原文工作表閱讀/);assert.equal(await body.locator('table').count(),1);let seen=0;for(;;){const rows=await body.locator('table tr').count();seen+=rows;assert.equal(await body.locator('table td').count(),rows*11);assert.equal(await body.locator('table td').allTextContents().then(a=>a.every(x=>x==='')),true,'actual active sheet empty; detached prototypes may not leak into it');if(seen===45)break;assert.ok(seen<45);await body.getByRole('spinbutton',{name:'列起點'}).fill(String(seen+1));await body.getByRole('spinbutton',{name:'列起點'}).press('Tab');}}
  else if(name==='testNumbers.numbers'){
   assert.match(status,/已儲存公式結果/);assert.match(status,/部分圖表/);assert.equal(Number(await f.locator('body').getAttribute('data-count')),2);
   assert.equal(await body.locator('table').count(),2);let rows=await body.locator('table').first().locator('tr').all();assert.deepEqual(await rows[2].locator('td').allTextContents(),['Food','-226']);assert.deepEqual(await rows[3].locator('td').allTextContents(),['Gas','-137.5']);
   rows=await body.locator('table').nth(1).locator('tr').all();assert.equal(rows.length,14);assert.deepEqual(await rows[5].locator('td').allTextContents().then(v=>v.slice(2,5)),['Groceries','Food','-101']);assert.deepEqual(await rows[13].locator('td').allTextContents().then(v=>v.slice(2,5)),['Night on the town','Entertainment','-210']);
   assert.match(await body.textContent(),/Checking Account: 300545668/);assert.match(await body.textContent(),/Try adding your own account transactions to this table/);assert.equal(await body.locator('input:not(.logical-grid-controls input),script,a[href]').count(),0);
   await next(f,2);rows=await body.locator('table tr').all();assert.equal(rows.length,10);assert.equal((await rows[1].locator('td').allTextContents())[1],'Test');assert.equal((await rows[2].locator('td').allTextContents())[2],'0.5');
  }
  else if(name==='tableHeaders.numbers'){assert.match(status,/舊版 Numbers 原文工作表閱讀/);assert.equal(await body.locator('table').count(),2);const rows=await body.locator('table').nth(1).locator('tr').all();assert.deepEqual(await rows[0].locator('td').allTextContents(),['header1','header2','header3','header4','header5']);assert.equal((await rows[1].locator('td').allTextContents())[0],'row1');assert.equal((await rows[3].locator('td').allTextContents())[0],'row3');}
  else if(name.startsWith('macos-textutil')){assert.match(await body.textContent(),/Legacy document title\s*繁體中文測試\s*LAST PAGE DOCUMENT/u);assert.match(status,/無法.*原始版面|無法.*原樣版面/u);assert.equal(await body.locator('canvas').count(),0,'True known fallback does not pretend native page');}
  proof.push({name,mode:status,count:Number(await f.locator('body').getAttribute('data-count'))});await close();
 }
 if(!cacheOnly){
 // A real standard EPUB with a large spine is read from the actual
 // current source one chapter at a time; last chapter is directly reachable.
 phase='complete large EPUB spine';const xhtml=n=>'<html xmlns="http://www.w3.org/1999/xhtml"><body><p>Chapter '+n+' original</p></body></html>',count=501;
 const buf=buildZip([{name:'mimetype',data:new TextEncoder().encode('application/epub+zip')},{name:'META-INF/container.xml',data:new TextEncoder().encode('<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OPS/book.opf"/></rootfiles></container>')},
  {name:'OPS/book.opf',data:new TextEncoder().encode('<package xmlns="http://www.idpf.org/2007/opf"><manifest>'+Array.from({length:count},(_,i)=>'<item id="ch'+i+'" href="ch'+i+'.xhtml" media-type="application/xhtml+xml"/>').join('')+'</manifest><spine>'+Array.from({length:count},(_,i)=>'<itemref idref="ch'+i+'"/>').join('')+'</spine></package>')},
  ...Array.from({length:count},(_,i)=>({name:'OPS/ch'+i+'.xhtml',data:new TextEncoder().encode(xhtml(i+1))}))]);
 await page.locator('#single-files').setInputFiles({name:'complete-501.epub',mimeType:'application/epub+zip',buffer:Buffer.from(buf)});await page.getByRole('button',{name:'預覽 complete-501',exact:true}).click();
 const largeBook=page.frameLocator('.advanced-office-reader');await largeBook.locator('body[data-ready]').waitFor({timeout:45000});assert.equal(await largeBook.locator('body').getAttribute('data-count'),String(count));assert.match(await largeBook.locator('#surface').textContent(),/Chapter 1 original/);
 await largeBook.locator('#jump').fill(String(count));await largeBook.locator('#jump').press('Tab');await largeBook.locator('body[data-page="501"]').waitFor();assert.match(await largeBook.locator('#surface').textContent(),/Chapter 501 original/);assert.equal(await largeBook.locator('#surface article').count(),1);await close();
 // A genuine sparse legacy Numbers sheet has an actual source value beyond
 // the former 10,000-row/30,000-cell policy ceilings. Navigate its real
 // logical row/column coordinates instead of materializing empty cells.
 phase='complete sparse legacy Numbers';
 const legacyXml='<ls:document xmlns:ls="http://developer.apple.com/namespaces/ls" xmlns:sf="http://developer.apple.com/namespaces/sf" xmlns:sfa="http://developer.apple.com/namespaces/sfa"><ls:workspace-array><ls:workspace ls:workspace-name="Sparse original"><sf:drawables><sf:tabular-info><sf:tabular-model sf:name="Actual source table"><sf:grid sf:numrows="10002" sf:numcols="4"><sf:rows/><sf:columns/><sf:datasource><sf:t sf:ct="0"><sf:ct sfa:s="First original"/></sf:t><sf:t sf:ct="'+(10001*256+3)+'"><sf:ct sfa:s="Last original row and cell"/></sf:t></sf:datasource></sf:grid></sf:tabular-model></sf:tabular-info></sf:drawables></ls:workspace></ls:workspace-array></ls:document>';
 const largeNumbers=buildZip([{name:'index.xml',data:new TextEncoder().encode(legacyXml)}]);
 await page.locator('#single-files').setInputFiles({name:'sparse-original.numbers',mimeType:'application/zip',buffer:Buffer.from(largeNumbers)});await page.getByRole('button',{name:'預覽 sparse-original',exact:true}).click();
 const sparse=page.frameLocator('.advanced-office-reader');await sparse.locator('body[data-ready]').waitFor({timeout:45000});
 assert.match(await sparse.locator('#status').textContent(),/舊版 Numbers 原文工作表閱讀/);assert.match(await sparse.locator('#surface').textContent(),/First original/);
 await sparse.getByRole('spinbutton',{name:'列起點'}).fill('10002');await sparse.getByRole('spinbutton',{name:'列起點'}).press('Tab');assert.match(await sparse.locator('#surface').textContent(),/Last original row and cell/);
 assert.equal(await sparse.locator('#surface table tr').count(),1);assert.equal(await sparse.locator('#surface table td').count(),4);assert.equal(await sparse.locator('#surface table td').last().textContent(),'Last original row and cell');await close();
 // Exercise the packaged fallback's real DOM over a standard ODF logical
 // repeated grid; ordinary native/fallback dispatch was already exercised
 // above on independently pinned documents. No forced native failure.
 phase='open ODF repeated source range';const odfXml='<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"><office:body><office:spreadsheet><table:table table:name="Actual source"><table:table-row><table:table-cell><text:p>FIRST ORIGINAL</text:p></table:table-cell></table:table-row><table:table-row table:number-rows-repeated="5001"><table:table-cell table:number-columns-repeated="257"/><table:table-cell><text:p>REPEATED ORIGINAL</text:p></table:table-cell></table:table-row><table:table-row><table:table-cell table:number-columns-repeated="257"/><table:table-cell><text:p>LAST ORIGINAL</text:p></table:table-cell></table:table-row></table:table></office:spreadsheet></office:body></office:document-content>';
 const odf=buildZip([{name:'mimetype',data:new TextEncoder().encode('application/vnd.oasis.opendocument.spreadsheet')},{name:'content.xml',data:new TextEncoder().encode(odfXml)}]);
 await page.evaluate(async bytes=>{const {readOdf}=await import('./office-runtime/book-reader.mjs');const book=await readOdf('ods',new Blob([new Uint8Array(bytes)]));const host=document.createElement('section');host.id='actual-odf-reader';host.className='book-page';host.append(book.pages[0]);document.body.append(host);},[...odf]);
 const odfHost=page.locator('#actual-odf-reader');assert.match(await odfHost.textContent(),/FIRST ORIGINAL/);await odfHost.getByRole('spinbutton',{name:'列起點'}).fill('5002');await odfHost.getByRole('spinbutton',{name:'列起點'}).press('Tab');await odfHost.getByRole('spinbutton',{name:'欄起點'}).fill('258');await odfHost.getByRole('spinbutton',{name:'欄起點'}).press('Tab');assert.deepEqual(await odfHost.locator('table td').allTextContents(),['REPEATED ORIGINAL','LAST ORIGINAL']);
 await odfHost.evaluate(e=>e.remove());
 // Derive two exact format variants only from the same public source bytes:
 // compressed original XML and a deliberately invalid sparse coordinate.
 const actual=await openLocalZip(new Blob([await readFile(fixtures.find(f=>basename(f)==='testNumbers.numbers'))]));
 const originalXml=await actual.readBytes('index.xml'),thumb=await actual.readBytes('QuickLook/Thumbnail.jpg');
 for(const [name,zip,expected] of [
  ['legacy-compressed.numbers',buildZip([{name:'index.xml.gz',data:gzipSync(originalXml)},{name:'QuickLook/Thumbnail.jpg',data:thumb}]),true],
  ['legacy-invalid-grid.numbers',buildZip([{name:'index.xml',data:new TextEncoder().encode(new TextDecoder().decode(originalXml).replace(/sf:ct="0"/u,'sf:ct="999999999"'))},{name:'QuickLook/Thumbnail.jpg',data:thumb}]),false]
 ]){
  phase=name;await page.locator('#single-files').setInputFiles({name,mimeType:'application/zip',buffer:Buffer.from(zip)});await page.getByRole('button',{name:'預覽 '+name.replace(/\.numbers$/u,''),exact:true}).click();
  const f=page.frameLocator('.advanced-office-reader');await f.locator('body[data-ready]').waitFor({timeout:45000});
  if(expected){assert.match(await f.locator('#status').textContent(),/舊版 Numbers 原文工作表閱讀/);assert.equal(await f.locator('#surface table').count(),2);}
  else{assert.match(await f.locator('#status').textContent(),/尚不能完整呈現正文或工作表/);assert.equal(await f.locator('#surface table').count(),0);await photo(f);}
  await close();
 }
 }
 phase='invalid EPUB';await page.locator('#single-files').setInputFiles({name:'broken.epub',mimeType:'application/epub+zip',buffer:Buffer.from('not a zip file')});await page.getByRole('button',{name:'預覽 broken',exact:true}).click();await page.frameLocator('.advanced-office-reader').locator('body[data-failed]').waitFor({timeout:cacheOnly?8000:45000});await close();
 phase='invalid RTF';await page.locator('#single-files').setInputFiles({name:'broken.rtf',mimeType:'application/rtf',buffer:Buffer.from('not valid RTF')});await page.getByRole('button',{name:'預覽 broken',exact:true}).click();await page.frameLocator('.advanced-office-reader').locator('body[data-failed]').waitFor({timeout:cacheOnly?8000:45000});await close();
 assert.deepEqual(errors,[]);assert.deepEqual(outward,[]);console.log(JSON.stringify({profile:ios?'iPhone WebKit':mobile?'mobile Chromium':'Chromium',proof,documentRequests:outward.length,activeHtml:false}));
}catch(e){console.error('Actual extended reader: '+phase+' failed: '+e.message);throw e;}finally{await scratch.close();}
