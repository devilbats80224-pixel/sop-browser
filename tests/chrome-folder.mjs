import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import { mkdir, readFile, rename} from 'node:fs/promises';
import {makeScratch,useScratch} from './test-scratch.mjs';
import {join} from 'node:path';
import {spawn, spawnSync} from 'node:child_process';
import {once} from 'node:events';

const scratch=await makeScratch('sop-picker-');
const tmp=useScratch(scratch);
const folder=join(tmp,'選取資料夾');
const legacy=join(folder,'amat','測試設備','腔室');
const types={docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
 pptx:'application/vnd.openxmlformats-officedocument.presentationml.presentation',
 xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',pdf:'application/pdf'};
let browser,server,phase='準備測試文件';
scratch.prepare(()=>browser?.close(),async()=>{
  if(server&&server.exitCode===null&&server.signalCode===null&&server.pid){const closed=once(server,'exit');server.kill();await closed;}
 });
try {
 const python=process.env.PYTHON||'python3';
 const gen=spawnSync(python,['tests/make_demo.py',legacy],{encoding:'utf8'});
 assert.equal(gen.status,0,gen.stderr);
 const files=await Promise.all(Object.entries(types).map(async ([ext,type])=>{
   const name='demo-sop.'+ext;
   return {ext,type,name,bytes:[...await readFile(join(legacy,name))]};
 }));
 const empty=join(tmp,'empty');await mkdir(empty);
 server=spawn(python,['-u','app.py','--library',empty,'--port','0'],{stdio:['ignore','pipe','inherit']});
 const address=await new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>reject(new Error('等待本機伺服器超時')),10000);
   server.once('error',reject);
   server.once('exit',status=>reject(new Error('本機伺服器退出 '+status)));
   server.stdout.on('data',bytes=>{const m=String(bytes).match(/http:\/\/127\.0\.0\.1:\d+/);if(m){clearTimeout(timer);resolve(m[0]);}});
 });
 browser=await chromium.launch(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{});
 async function check(useNative){
   const context=await browser.newContext();
   const outside=[],errors=[];
   if(useNative){
     await context.addInitScript(({files})=>{
       const getters={calls:[],moved:false};
       window.sopPickerTest=getters;
       const dir=(name,children)=>({kind:'directory',name,
        async *values(){yield* children;},
        async *entries(){for(const child of children)yield [child.name,child];},
        async *[Symbol.asyncIterator](){yield* this.entries();}
       });
       Object.defineProperty(window,'showDirectoryPicker',{configurable:true,value:async(options)=>{
         getters.calls.push(options?.mode??'read');
         const handles=files.map(({ext,name,bytes,type})=>{
           const filename=getters.moved&&ext==='pdf'?'移動後 保養檔.pdf':name;
           return {kind:'file',name:filename,async getFile(){
             return new File([new Uint8Array(bytes)],filename,{type,lastModified:1730000000000});
           }};
         });
         return dir('選取資料夾',[dir('amat',[dir('測試設備',[dir('腔室',handles.filter(x=>!x.name.startsWith('移動後')))])]),dir('空白資料夾',[]),
           ...(getters.moved?[dir('另一設備商',[dir('型號 Y',[dir('移動',handles.filter(x=>x.name.startsWith('移動後')))])])]:[])]);
       }});
     },{files});
   }else{
     await context.addInitScript(()=>Object.defineProperty(window,'showDirectoryPicker',{value:undefined,configurable:true}));
   }
   await context.route(/^https?:/u,route=>{
     const req=route.request();
     if(!req.url().startsWith(address+'/')||req.method()!=='GET'){outside.push([req.method(),req.url()]);return route.abort();}
     return route.continue();
   });
   const page=await context.newPage();page.on('pageerror',e=>errors.push(String(e)));
   page.setDefaultTimeout(7000);

   await page.goto(address);
   const select=async()=>{
     if(useNative)await page.locator('#pick-folder').click();
     else await page.locator('#folder-files').setInputFiles(folder);
   };
   const card=ext=>page.locator('.card').filter({has:page.locator('.badge.'+ext)});
   const view=ext=>card(ext).locator('button.open').click();
   phase=(useNative?'Chrome 選擇資料夾':'備用檔案欄位')+'：索引四個格式';
   await select();
   for(const ext of Object.keys(types))await card(ext).waitFor();
   assert.equal(await page.locator('.card').count(),4);
   phase+='、保留原資料夾名稱並依層級篩選';
   const side=page.getByRole('navigation',{name:'資料夾瀏覽'});
   await side.getByRole('button',{name:'amat',exact:true}).click();
   await side.getByRole('button',{name:'測試設備',exact:true}).click();
   await side.getByRole('button',{name:'腔室',exact:true}).click();
   assert.equal(await page.locator('.card').count(),4);
   if(useNative)await side.getByRole('button',{name:'空白資料夾',exact:true}).waitFor();
   await side.getByRole('button',{name:'全部資料夾',exact:true}).click();
   phase+='、單次開啟及最小化';
   for(const [ext,expected] of Object.entries({pdf:null,docx:'步驟一：確認腔室已冷卻。',pptx:'腔室保養：確認安全狀態',xlsx:'合格數量'})){
     await view(ext);
     if(expected)await page.getByText(expected,{exact:true}).waitFor();
     else await page.locator('.pdf-viewer[data-rendered-page="1"]').waitFor();
     await page.locator('#minimize').click();
   }
   assert.equal(await page.locator('.dock-tab').count(),4);
   phase+='、重新選取更名與搬移後的文件';
   await card('pdf').locator('button.star').click();
   const id=await card('pdf').getAttribute('data-card');assert.ok(id);
   if(useNative)await page.evaluate(()=>{window.sopPickerTest.moved=true;});
   else {
     const target=join(folder,'另一設備商','型號 Y','移動');await mkdir(target,{recursive:true});
     await rename(join(legacy,'demo-sop.pdf'),join(target,'移動後 保養檔.pdf'));
   }
   await select();
   await card('pdf').getByText('移動後 保養檔',{exact:true}).waitFor();
   await side.getByRole('button',{name:'另一設備商',exact:true}).click();
   await side.getByRole('button',{name:'型號 Y',exact:true}).click();
   await side.getByRole('button',{name:'移動',exact:true}).click();
   assert.equal(await page.locator('.card').count(),1,'selecting nested folder must exclude other branches');
   assert.equal(await card('pdf').getAttribute('data-card'),id,'搬移與更名後必須沿用原始 ID');
   assert.equal(await card('pdf').locator('button.star').getAttribute('aria-pressed'),'true','搬移後收藏應仍保留');
   if(useNative)assert.deepEqual(await page.evaluate(()=>window.sopPickerTest.calls),['read','read']);
   assert.deepEqual(errors,[]);assert.deepEqual(outside,[]);
   await context.close();
 }
 await check(true);
 await check(false);
 console.log('Verified mock Chrome directory handle + actual directory input: four formats, retained previews, rename/move, favorites, no outgoing traffic.');
} catch(error){
 console.error('Failed step / case: '+phase+'; expected the behavior in the assertion; actual: '+error.message);
 throw error;
} finally {
 await scratch.close();
}
