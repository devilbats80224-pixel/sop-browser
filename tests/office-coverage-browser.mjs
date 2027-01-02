import {makeScratch,useScratch,closeServer} from './test-scratch.mjs';
import assert from 'node:assert/strict';
import {readingLayout} from './layout-acceptance.mjs';
import {execFileSync} from 'node:child_process';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {join,resolve} from 'node:path';
import {chromium,devices,webkit} from 'playwright';

const packageRoot=resolve(process.argv[2]||'pages-output');
// Default CI always executes every case on every configured device. A local
// diagnostic may isolate a named uncompleted case/profile after an actual
// browser-host termination, without repeating completed source assertions.
const cases=['word-complete','word-limit','slides-complete','slides-limit','workbook-complete','workbook-limit','text-complete','text-limit','workbook-invalid-cell','deep-folder'];
const caseArg=process.argv.find(x=>x.startsWith('--case='))?.slice(7),profileArg=process.argv.find(x=>x.startsWith('--profile='))?.slice(10);
assert.ok(process.env.GITHUB_ACTIONS!=='true'||(!caseArg&&!profileArg),'Required CI must execute the complete device/case inventory');
const selected=new Set(caseArg?caseArg.split(','):cases);
assert.ok(selected.size&&[...selected].every(x=>cases.includes(x)),'Unknown Office diagnostic case');
assert.ok(!profileArg||['desktop','compact Chromium','iPhone WebKit'].includes(profileArg),'Unknown diagnostic profile');
const includes=id=>selected.has(id);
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
let browser,phase='fixture',primary;
scratch.prepare(()=>browser?.close(),()=>closeServer(server));
try{
 execFileSync(process.env.PYTHON||'python3',['tests/office_coverage_fixtures.py',fixtures]);
 const deep=join(dir,'DeepSource'),nested=join(deep,...Array.from({length:31},(_,i)=>'level'+i));
 await mkdir(nested,{recursive:true});await writeFile(join(nested,'deep-manual.txt'),'DEEP CURRENT SOURCE');
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 const origin='http://127.0.0.1:'+server.address().port;
 const ios=process.argv.includes('--webkit');
 phase='browser';
 browser=await (ios?webkit:chromium).launch(ios?{}:{executablePath:process.env.CHROME_PATH||undefined,
  args:['--disable-background-networking','--disable-component-update']});
 const profiles=ios?[['iPhone WebKit',devices['iPhone 13']]]:[['desktop', {viewport:{width:1180,height:700}}],['compact Chromium',devices['Pixel 7']]];
 const targetProfiles=profiles.filter(([name])=>!profileArg||profileArg===name);assert.ok(targetProfiles.length,'Diagnostic profile does not match browser engine');
 for(const [name,view] of targetProfiles){
  phase=name+' open';
  const context=await browser.newContext({...view,serviceWorkers:'block'});
  let contextFailure;
  try{
   await context.route(/^https?:/u,r=>{
    const u=new URL(r.request().url()),base=u.pathname.startsWith(prefix)?u.pathname.slice(prefix.length)||'index.html':null;
    if(u.origin===origin&&r.request().method()==='GET'&&asset.has(base))return r.continue();
    outside.push([r.request().method(),u.origin,u.pathname]);return r.abort();
   });
   const page=await context.newPage();page.on('pageerror',err=>browserErrors.push(err.message));
   await page.goto(origin+prefix);
   const files=['word-complete.docx','word-limit.docx','slides-complete.pptx','slides-limit.pptx',
    'workbook-complete.xlsx','workbook-limit.xlsx','workbook-invalid-cell.xlsx','text-complete.txt','text-limit.txt'];
   const admitted=files.filter(x=>includes(x.replace(/\.[^.]+$/u,'')));
   if(admitted.length)await page.locator('#single-files').setInputFiles(admitted.map(x=>join(fixtures,x)));
   const current=()=>page.locator('.document-panel:not([hidden])');
   const open=async id=>{
    phase=name+' '+id;
    const button=page.getByRole('button',{name:'預覽 '+id,exact:true});await button.click();
    console.log(JSON.stringify({phase,event:'open-clicked'}));return current();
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
   async function reveal(p,found){
    // Actual viewport laziness: load only until the requested source text
    // exists. No fixed number of presses or arbitrary row boundary.
    await p.locator('.office-content').waitFor();
    console.log(JSON.stringify({phase,event:'reader-mounted'}));
    while(!await found.count()){
     const more=p.getByRole('button',{name:'載入後續內容',exact:true});
     await Promise.race([found.waitFor({state:'attached'}),more.waitFor()]);
     if(await found.count())break;
     const before=await more.evaluateAll(nodes=>nodes[0]?.textContent??null);
     if(before===null){await found.waitFor({state:'attached'});break;}
     // Scroll the actual reader, not the moving sentinel. Playwright's
     // element-stability scroll can otherwise chase a legitimately moving
     // sentinel whenever IntersectionObserver adds another viewport.
     await p.locator('.document-reader').evaluate(e=>{e.scrollTop=e.scrollHeight;});
     if(!await page.evaluate(()=>typeof IntersectionObserver==='function')&&await more.count()&&await more.textContent()===before)await more.click();
     await page.waitForFunction(({before})=>{const n=document.querySelector('.document-panel:not([hidden]) .reading-more');return !n||n.textContent!==before;},{before});
    }
    await found.scrollIntoViewIfNeeded();
    console.log(JSON.stringify({phase,event:'requested-source-visible'}));
   }
   async function complete(id,end,selector){
    const p=await open(id),found=selector?selector(p):p.getByText(end,{exact:true});
    await reveal(p,found);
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
    await page.locator('#minimize').click();checked.push({id,end,height,zoom,top});console.log(JSON.stringify({phase,event:'case-pass',id,height,zoom,top}));
   }
   if(includes('word-complete'))await complete('word-complete','W205-2');
   if(includes('word-limit')){await complete('word-limit','Word end');const p=await open('word-limit');assert.equal(await p.getByText('W241-2',{exact:true}).count(),1);assert.equal(await p.getByText('W1-33',{exact:true}).count(),1);assert.equal(await p.getByText('Word block 301',{exact:true}).count(),1);assert.equal(await p.getByText('R101;',{exact:true}).count(),1);await page.locator('#minimize').click();}
   if(includes('slides-complete'))await complete('slides-complete','P85');
   if(includes('slides-limit')){await complete('slides-limit','Slide 81 END');const p=await open('slides-limit');assert.equal(await p.getByText('P101',{exact:true}).count(),1);assert.equal(await p.getByText('X'.repeat(3001),{exact:true}).count(),1);assert.equal(await p.locator('.slide').count(),81);await page.locator('#minimize').click();}
   // Check the workbook beyond the former first sheet/first 20 tabs, and retain selection.
   if(includes('workbook-complete')){await complete('workbook-complete','X1-205');
    const p=await open('workbook-complete');
    await p.getByRole('button',{name:'Sheet21',exact:true}).click();
    await p.getByText('X21-1',{exact:true}).waitFor();
    await page.locator('#minimize').click();
    await page.getByRole('button',{name:'切換到 workbook-complete',exact:true}).click();
    assert.equal(await p.getByRole('button',{name:'Sheet21',exact:true}).evaluate(el=>el.classList.contains('selected')),true);
    await p.getByText('X21-1',{exact:true}).waitFor();
    await page.locator('#minimize').click();
   }
   if(includes('workbook-limit')){await complete('workbook-limit','X1-241');
    const p=await open('workbook-limit');
    await p.getByRole('button',{name:'Sheet25',exact:true}).click();
    const nativeLast=p.getByText('Native last column',{exact:true});await reveal(p,nativeLast);
    assert.equal(await nativeLast.getAttribute('aria-colindex'),'16384');
    assert.equal(await nativeLast.evaluate(td=>[...td.parentElement.cells].reduce((n,c)=>n+c.colSpan,0)),16384);
    assert.equal(await p.getByText('Shared 25000',{exact:true}).count(),1);
    assert.equal(await p.locator('.office-coverage').count(),0);await oneRow();
    await page.locator('#minimize').click();console.log(JSON.stringify({phase,event:'actual-terminal-sheet-column-pass'}));
   }
   if(includes('text-complete'))await complete('text-complete','TEXT END',p=>p.locator('pre').filter({hasText:/TEXT END$/u}));
   if(includes('text-limit')){
    const p=await open('text-limit');
    const notice=await p.locator('.notice').textContent();
    assert.match(notice,/純文字預覽上限為 2 MiB/u);
    assert.equal(await p.locator('pre').count(),0,'Oversize TXT cannot silently show a partial text file');
    await page.locator('#minimize').click();console.log(JSON.stringify({phase,event:'explicit-existing-text-limit-pass'}));
   }
   if(includes('workbook-invalid-cell')){
    const p=await open('workbook-invalid-cell');
    await reveal(p,p.getByText('valid following',{exact:true}));
    const warning=await p.locator('.office-coverage').first().textContent();
    assert.match(warning,/儲存格位置不符合原始文件格式/u);assert.match(warning,/索引文字未載入/u);
    await page.locator('#minimize').click();console.log(JSON.stringify({phase,event:'actual-malformed-source-pass'}));
   }
   if(includes('deep-folder')){phase=name+' actual deep folder input';
   const folderInput=await page.locator('#folder-files').evaluate(e=>'webkitdirectory' in e);
   if(folderInput)await page.locator('#folder-files').setInputFiles(deep);
   else await page.locator('#single-files').setInputFiles(join(nested,'deep-manual.txt'));
   await page.getByRole('button',{name:'預覽 deep-manual',exact:true}).click();
   await current().getByText('DEEP CURRENT SOURCE',{exact:true}).waitFor();
   await page.locator('#minimize').click();console.log(JSON.stringify({phase,event:'deep-current-source-pass',folderInput}));}
   assert.deepEqual(outside,[]);assert.deepEqual(browserErrors,[]);
   console.log(JSON.stringify({profile:name,selectedCases:[...selected],complete:checked,fullLogicalContent:!caseArg,workbookSelectionRetained:includes('workbook-complete'),egress:outside.length}));
  }catch(e){contextFailure=e;throw e;}
  finally{try{await context.close();}catch(e){if(!contextFailure)throw e;console.error('Secondary context cleanup failure (primary retained): '+e.name);}}
 }
}catch(e){primary=e;console.error('Office reader coverage failed at '+phase+': '+e.message);throw e;}
finally{try{await scratch.close();}catch(e){if(!primary)throw e;console.error('Secondary scratch cleanup failure (primary retained): '+e.name);}}
