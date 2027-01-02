import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {webcrypto} from 'node:crypto';
import vm from 'node:vm';
import {fileURLToPath} from 'node:url';
const context={window:{},crypto:webcrypto,TextDecoder,Blob};vm.createContext(context);vm.runInContext(readFileSync(new URL('../web/local-reader.js',import.meta.url),'utf8'),context,{filename:fileURLToPath(new URL('../web/local-reader.js',import.meta.url)),importModuleDynamically:vm.constants.USE_MAIN_CONTEXT_DEFAULT_LOADER});
const local=context.window.SopLocal;
const file=text=>new File([text],'manual.txt',{lastModified:1730000000000,type:'text/plain'});
async function fixture(){
 const old=file('OLD text'),next=file('NEW text');
 const id='txt-'+await local.digest(old),entry={id,path:'equipment/manual.txt',kind:'txt',preview:'ready'};
 const calls=[];let current=next;
 const inner={kind:'directory',name:'equipment',async getFileHandle(name,opts){calls.push(['file',name,opts.create]);return {kind:'file',name,async getFile(){calls.push(['read']);return current;}};}};
 const root={kind:'directory',async getDirectoryHandle(name,opts){calls.push(['folder',name,opts.create]);return inner;}};
 return {old,next,entry,calls,root,change:f=>{current=f;}};
}
test('same path/name/size/mtime changed bytes must not reuse the old stamp ID',async()=>{
 const f=await fixture();assert.equal(f.old.size,f.next.size);assert.equal(f.old.lastModified,f.next.lastModified);
 // Run the actual index scanner's source with two exact same-stamp
 // snapshots. Its old provisional ID is deliberately still reused:
 // an on-demand proof must correct it, not hash every file every scan.
 const app=readFileSync(new URL('../web/app.js',import.meta.url),'utf8');
 const scanner=app.slice(app.indexOf('async function collectLocal('),app.indexOf('async function load()'));
 const scanContext={SopLocal:local,Blob,byName:(a,b)=>a.localeCompare(b)};vm.createContext(scanContext);
 vm.runInContext(scanner,scanContext);
 const from=(snap,stamps)=>({root:null,chosen:[{path:f.entry.path,file:snap}],stamps,localHints:new Map()});
 const first=await scanContext.collectLocal(from(f.old,new Map()),()=>{},()=>true);
 const stale=await scanContext.collectLocal(from(f.next,first.stamps),()=>{},()=>true);
 assert.equal(stale.docs[0].id,first.docs[0].id,'old scanner stamp actually aliases revised bytes');
 const result=await local.verifyPreviewSource(f.root,f.entry,()=>true);
 assert.equal(result.id,'txt-'+await local.digest(f.next));assert.notEqual(result.id,f.entry.id);
 assert.equal(result.file,f.next);assert.deepEqual(f.calls,[['folder','equipment',false],['file','manual.txt',false],['read']]);
 f.change(f.old);const unchanged=await local.verifyPreviewSource(f.root,f.entry,()=>true);assert.equal(unchanged.id,f.entry.id);
});
test('expired scope, unsafe path and source failure cannot create a fresh preview claim',async()=>{
 const f=await fixture();let keep=true;
 const original=f.root.getDirectoryHandle;f.root.getDirectoryHandle=async(...args)=>{const r=await original(...args);keep=false;return r;};
 assert.equal(await local.verifyPreviewSource(f.root,f.entry,()=>keep),null);assert.deepEqual(f.calls,[['folder','equipment',false]]);
 await assert.rejects(()=>local.verifyPreviewSource(f.root,{...f.entry,path:'../manual.txt'},()=>true));
 f.root.getDirectoryHandle=async()=>{throw new DOMException('revoked','NotAllowedError');};
 await assert.rejects(()=>local.verifyPreviewSource(f.root,f.entry,()=>true),/revoked/);
});

test('deep real folder hierarchy remains discoverable and exact current source still opens',async()=>{
 const f=file('Deep current content'),names=Array.from({length:31},(_,i)=>'level'+i);
 const leaf={name:f.name,kind:'file',async getFile(){return f;}};
 function folder(name,next){return {name,kind:'directory',async *entries(){yield [next.name,next];},async getDirectoryHandle(label,opts){assert.equal(label,next.name);assert.equal(opts.create,false);return next;},async getFileHandle(label,opts){assert.equal(label,next.name);assert.equal(opts.create,false);return next;}};}
 let root=leaf;for(const n of names.slice().reverse())root=folder(n,root);root=folder('root',root);
 const rows=[];for await(const row of local.walk(root))rows.push(row);
 const path=[...names,f.name].join('/');assert.equal(rows.filter(x=>!x.directory).length,1);assert.equal(rows.at(-1).path,path);assert.equal(rows.at(-1).file,f);
 const result=await local.verifyPreviewSource(root,{path,kind:'txt',preview:'ready'},()=>true);assert.equal(result.id,'txt-'+await local.digest(f));assert.equal(result.file,f);
 await assert.rejects(()=>local.verifyPreviewSource(root,{path:'../'+path,kind:'txt',preview:'ready'},()=>true));
});

test('ordinary Office progressive reader uses current viewport, retains every source item and stops on actual renderer failure',()=>{
 const app=readFileSync(new URL('../web/app.js',import.meta.url),'utf8');
 const start=app.indexOf('function appendReadingItems('),end=app.indexOf('function createReadingTable(',start);assert.ok(start>=0&&end>start);
 function run(view){
  const queued=[],rendered=[],disconnected=[];let offset=0,height=0,button,fail=true;
  const scroller={isConnected:true,getBoundingClientRect:()=>({height:view,bottom:view})};
  const host={append(n){button=n;}};
  const env={make(){return {isConnected:true,dataset:{},setAttribute(){},getBoundingClientRect(){return {top:height-offset};},remove(){this.isConnected=false;}};},requestAnimationFrame(fn){queued.push(fn);},IntersectionObserver:class{constructor(cb){this.cb=cb;}observe(){}disconnect(){disconnected.push(true);}}};
  vm.createContext(env);vm.runInContext(app.slice(start,end),env);
  const items=Array.from({length:41},(_,i)=>({i,height:13+(i%4)*7}));
  const flush=()=>{while(queued.length)queued.shift()();};
  env.appendReadingItems(host,items,item=>{if(item.i===12&&fail)throw Error('actual renderer failure');rendered.push(item.i);height+=item.height;},scroller);flush();
  const first=rendered.length;assert.ok(first>0&&first<items.length);
  while(rendered.length<12){offset=height;button.onclick();flush();}
  assert.equal(button.dataset.readingFailed,'true');assert.match(button.textContent,/無法載入後續內容/);assert.equal(rendered.length,12);
  assert.equal(queued.length,0);fail=false;offset=height;button.onclick();flush();
  while(button.isConnected){offset=height;button.onclick();flush();}
  assert.deepEqual(rendered,items.map(x=>x.i));assert.equal(scroller.readingDisposers.size,0);assert.ok(disconnected.length>=2);
  return first;
 }
 assert.ok(run(110)>run(60),'larger actual viewport must display more natural items, not a fixed batch');
});

test('new current text preview hashes and decodes the same File in a single stream, without weakening a stale source or malformed content',async()=>{
 const f=await fixture();let reads=0;const stream=f.next.stream.bind(f.next);f.next.stream=()=>{reads++;return stream();};f.next.arrayBuffer=()=>{throw Error('whole source forbidden');};
 const proof=await local.verifyPreviewSource(f.root,f.entry,()=>true,{prepareText:true});
 assert.equal(reads,1);assert.equal(proof.textPreview.file,f.next);assert.equal(proof.textPreview.value.text,'NEW text');assert.notEqual(proof.id,f.entry.id);
 const malformed=file('NEW\0text');f.change(malformed);const broken=await local.verifyPreviewSource(f.root,f.entry,()=>true,{prepareText:true});assert.ok(broken.textPreview.error);assert.match(broken.textPreview.error.message,/控制字元/);assert.equal(broken.textPreview.value,undefined);assert.notEqual(broken.id,proof.id);
 let active=true;const canceled=file('new pending content'),real=canceled.stream.bind(canceled);canceled.stream=()=>{const source=real().getReader();return new ReadableStream({async pull(c){const r=await source.read();active=false;if(r.done)c.close();else c.enqueue(r.value);},cancel(){return source.cancel();}});};f.change(canceled);
 assert.equal(await local.verifyPreviewSource(f.root,f.entry,()=>active,{prepareText:true}),null);
});
