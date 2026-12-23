import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {webcrypto} from 'node:crypto';
import vm from 'node:vm';
const context={window:{},crypto:webcrypto};vm.createContext(context);vm.runInContext(readFileSync(new URL('../web/local-reader.js',import.meta.url),'utf8'),context);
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
