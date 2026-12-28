import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const context={window:{}};vm.createContext(context);vm.runInContext(readFileSync(new URL('../web/local-reader.js',import.meta.url),'utf8'),context);
const local=context.window.SopLocal;
test('native picker only starts at an existing directory handle with unchanged read mode',()=>{
 const handle={kind:'directory',entries(){return [];}};
 assert.equal(local.directoryPickerOptions().mode,'read');
 assert.deepEqual(Object.keys(local.directoryPickerOptions()),['mode']);
 const options=local.directoryPickerOptions(handle);
 assert.equal(options.mode,'read');assert.equal(options.startIn,handle);
 assert.throws(()=>local.directoryPickerOptions({kind:'file'}));
});
test('fallback reports only identical browser relative root names, never an inferred absolute path',()=>{
 const files=(...paths)=>paths.map(webkitRelativePath=>({webkitRelativePath}));
 assert.equal(local.folderRootName(files('資料夾/機型/a.pdf','資料夾/b.txt')),'資料夾');
 for(const group of [[],files('a.pdf'),files('', 'root/a.pdf'),files('one/a','two/b'),files('/Users/me/a'),files('C:/data/a'),files('a\\b/c'),files('../a')])assert.equal(local.folderRootName(group),null);
});

test('actual remembered-folder click uses fresh read-only same-entry picker and retires stale choices',async()=>{
 const app=readFileSync(new URL('../web/app.js',import.meta.url),'utf8');
 const start=app.indexOf("$('restore-remembered-folder').onclick=");
 const end=app.indexOf("function fallbackFolderSnapshot",start);
 assert.ok(start>=0&&end>start);
 const run=async({selection='same',retire=false,mode='prompt'}={})=>{
  const read={kind:'directory',name:'Primary',entries(){},queryPermission:async opts=>{assert.equal(opts.mode,'read');return 'granted';}};
  const other={...read,name:'Replacement'};
  const remembered={...read,isSameEntry:async h=>h===read,requestPermission(){throw Error('persistent permission requested');}};
  const result=[],calls=[],notices=[];
  let release,resolve;
  const initial=new Promise(r=>{resolve=r;});
  const env={folderPermissionBusy:false,folderPreferenceMode:mode,rememberedFolder:{handle:remembered,revision:'old'},folderChoiceEpoch:0,
   scanAuthorizationEpoch:0,folderPreferenceNotice:'',directoryHandle:h=>h?.kind==='directory',
   presentRememberedFolder(){notices.push(env.folderPreferenceNotice);},
   SopLocal:local,window:{showDirectoryPicker:opts=>{calls.push(opts);resolve();return new Promise((ok,no)=>{release=()=>selection==='cancel'?no(new DOMException('cancel','AbortError')):ok(selection==='same'?read:other);});}},
   activateRememberedFolder:async(record,epoch,ticket,permission)=>{result.push([record,await permission,epoch,ticket]);},
   $:()=>env.button,button:{},DOMException,Promise};
  vm.createContext(env);vm.runInContext(app.slice(start,end),env);
  const pending=env.button.onclick();
  await Promise.race([initial,pending]);
  assert.equal(calls.length,1,'fresh picker must be called synchronously by the click');
  assert.equal(calls[0].mode,'read');assert.equal(calls[0].startIn,remembered);
  if(retire)env.scanAuthorizationEpoch++;
  release();await pending;
  assert.equal(env.rememberedFolder.revision,'old');assert.equal(env.rememberedFolder.handle,remembered);
  return {result,notices,read};
 };
 for(const mode of ['prompt','denied']){
  const {result,read}=await run({mode});assert.equal(result.length,1);assert.equal(result[0][0].handle,read);assert.equal(result[0][1],'granted');
 }
 for(const opts of [{selection:'cancel'},{selection:'other'},{retire:true}]){
  const {result}=await run(opts);assert.equal(result.length,0,'no activation or scan after cancelled/mismatched/stale picker');
 }
});

test('folder memory uses actual picker plus storage capability, never UA category',()=>{
 const picker=()=>{},idb={};for(const ua of ['Android Chrome 132','iPhone','desktop'])assert.equal(local.rememberDirectorySupported({showDirectoryPicker:picker,indexedDB:idb,navigator:{userAgent:ua}}),true);
 for(const env of [{indexedDB:idb},{showDirectoryPicker:picker},{}])assert.equal(local.rememberDirectorySupported(env),false);
});
test('fallback remembers only one exact root label, never a path or raw file list',()=>{
 for(const value of ['applied-materials','製程 腔體'])assert.equal(local.folderHintName(value),value);
 for(const value of [null,[],{},'', ' ','.','..','a/b','c\\b','x\nq','x'.repeat(256)])assert.equal(local.folderHintName(value),null);
});

test('manual local path is explicit absolute location only, never a guessed name or web URL',()=>{
 for(const path of ['/Volumes/Share/SOP','C:\\SOP\\Primary','\\\\server\\share\\SOP'])assert.equal(local.manualFolderPath(path),path);
 for(const path of ['Primary','../Primary','https://example.com/file','file:///tmp/a','/tmp/a\n','C:folder','\\\\server','/tmp/../a'])assert.equal(local.manualFolderPath(path),null);
});

test('Files app location is explicit logical provider and exact selected root, never inferred absolute path',()=>{
 const root='Downloads';
 assert.equal(local.mobileFolderLocation('icloud','Downloads',root),'iCloud Drive／Downloads');
 assert.equal(local.mobileFolderLocation('iphone','參考／Downloads',root),'我的 iPhone／參考／Downloads');
 assert.equal(local.mobileFolderLocation('ipad','Downloads',root),'我的 iPad／Downloads');
 assert.equal(local.mobileFolderLocation('other','外接磁碟／Downloads',root),'外接磁碟／Downloads');
 for(const [provider,path,name] of [['','Downloads',root],['icloud','Downloads','Other'],['other','Downloads',root],['icloud','/Downloads',root],['icloud','https://example.com/Downloads',root],['iphone','../Downloads',root],['iphone','C:\\Downloads',root],['ipad','Downloads',null],['icloud','Downloads\n',root],['unknown','Downloads',root]])assert.equal(local.mobileFolderLocation(provider,path,name),null);
});
