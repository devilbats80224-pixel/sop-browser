import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {webcrypto} from 'node:crypto';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../web/mobile-pdf.mjs',import.meta.url),'utf8');
const functionSource=source.slice(source.indexOf('async function extractLocalPdfTerms'),source.indexOf('function approvedLocalPdfNavigation'))+'\nextractLocalPdfTerms';
const makeFn=(timers={})=>vm.runInNewContext(functionSource,{Blob,Uint8Array,setTimeout,clearTimeout,setInterval,clearInterval,Promise,...timers});
const fn=makeFn();
// A deliberately controlled watchdog proves its actual callback/cancellation
// without letting host scheduler/real digest latency choose which phase stalls.
function controlledWatchdog(){
 let fire,timeoutCleared=0,pulseCleared=0;
 const extract=makeFn({
  setTimeout(callback,delay){assert.equal(delay,45);assert.equal(fire,undefined);fire=callback;return 'watchdog';},
  clearTimeout(id){assert.equal(id,'watchdog');timeoutCleared++;},
  setInterval(callback,delay){assert.equal(delay,75);return 'pulse';},
  clearInterval(id){assert.equal(id,'pulse');pulseCleared++;},
 });
 return {extract,expire(){assert.equal(typeof fire,'function');fire();},assertClean(){assert.deepEqual([timeoutCleared,pulseCleared],[1,1]);}};
}
const task=doc=>({promise:Promise.resolve(doc),destroy:async()=>{}});
const file=new Blob(['%PDF-1.5 synthetic bytes']);
const stream=(items,calls)=>new ReadableStream({pull(controller){calls.push('read');controller.enqueue({items});controller.close();}});
const p=(pageNumber,items,calls)=>({pageNumber,streamTextContent:()=>stream(items,calls)});
test('reads native ordered same-document page text, emits exact digests and no empty-page claims',async()=>{
 const calls=[];
 const doc={numPages:3,getPage:async n=>p(n,n===2?[{str:'ALPHA  test',hasEOL:true},{str:'Tool42'}]:[],calls)};
 const v=await fn({file,keep:()=>true,subtle:webcrypto.subtle,expectedPages:doc.numPages,load:()=>task(doc)});
 assert.deepEqual(JSON.parse(JSON.stringify(v.packet.pages)),[{page:2,terms:['alpha  test','tool42']}]);
 assert.match(v.packet.sourceDigest,/^[a-f0-9]{64}$/);assert.equal(v.packet.pageCount,3);
 assert.equal(v.visited,3);assert.equal(v.limited,false);assert.equal(calls.length,3);
});
test('cancel during a native page read and wrong page identity both fail without packet',async()=>{
 let allowed=true,reads=0;
 const doc={numPages:3,getPage:async n=>{reads++;return {pageNumber:n,streamTextContent:()=>new ReadableStream({pull(c){
  allowed=false;c.enqueue({items:[{str:'must never be indexed'}]});c.close();
 }})};}};
 assert.equal(await fn({file,expectedPages:doc.numPages,load:()=>task(doc),keep:()=>allowed,subtle:webcrypto.subtle}),null);assert.equal(reads,1);
 const wrong={numPages:1,getPage:async()=>p(2,[{str:'unbound'}],[])};
 assert.equal(await fn({file,expectedPages:wrong.numPages,load:()=>task(wrong),keep:()=>true,subtle:webcrypto.subtle}),null);
});


test('watchdog destroys only the dedicated stalled PDF task and reuses the original byte digest',{timeout:10000},async()=>{
 const clock=controlledWatchdog();
 let loads=0,destroys=0,digests=0,entered,digestHex;
 const started=new Promise(resolve=>{entered=resolve;});
 const stalled={numPages:1,getPage:()=>{entered();return new Promise(()=>{});}};
 const mockSubtle={digest:async(type,bytes)=>{digests++;assert.equal(type,'SHA-256');assert.deepEqual(Buffer.from(bytes),Buffer.from(await file.arrayBuffer()));const digest=await webcrypto.subtle.digest(type,bytes);digestHex=Buffer.from(digest).toString('hex');return digest;}};
 const pending=clock.extract({file,expectedPages:1,keep:()=>true,subtle:mockSubtle,deadline:45,
  load:bytes=>{loads++;assert.deepEqual(Buffer.from(bytes),Buffer.from('%PDF-1.5 synthetic bytes'));return {promise:Promise.resolve(stalled),destroy:async()=>{destroys++;}};}});
 await started;
 assert.match(digestHex,/^[a-f0-9]{64}$/);
 assert.deepEqual([loads,digests,destroys],[1,1,0]);
 clock.expire();
 const v=await pending;
 assert.equal(v.timeout,true);
 assert.deepEqual([loads,digests,destroys],[1,1,1]);
 clock.assertClean();
});

test('watchdog during real digest before PDF task creation never starts or destroys a phantom task',{timeout:10000},async()=>{
 const clock=controlledWatchdog();let entered,release,digestCompleted,loads=0,digests=0,destroys=0;
 const started=new Promise(resolve=>{entered=resolve;});const finished=new Promise(resolve=>{digestCompleted=resolve;});
 const pending=clock.extract({file,expectedPages:1,keep:()=>true,deadline:45,
  subtle:{digest:async(type,bytes)=>{digests++;entered();await new Promise(resolve=>{release=resolve;});const actual=await webcrypto.subtle.digest(type,bytes);digestCompleted();return actual;}},
  load:()=>{loads++;return {promise:Promise.resolve({numPages:1}),destroy:async()=>{destroys++;}};}});
 await started;clock.expire();
 const v=await pending;assert.equal(v.timeout,true);
 assert.deepEqual([loads,digests,destroys],[0,1,0]);clock.assertClean();
 release();await finished;await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual([loads,digests,destroys],[0,1,0]);
});

test('explicit abort cancels pending text stream and destroys dedicated task without a result',async()=>{
 let destroys=0,cancelled=0,begin;
 const starting=new Promise(r=>{begin=r;});
 const controller=new AbortController();
 const result=fn({file,expectedPages:1,keep:()=>true,subtle:webcrypto.subtle,signal:controller.signal,
  load:()=>({destroy:async()=>{destroys++;},promise:Promise.resolve({numPages:1,getPage:async()=>({
   pageNumber:1,streamTextContent:()=>new ReadableStream({pull(){begin();return new Promise(()=>{});},cancel(){cancelled++;}})
  })})})});
 await starting;controller.abort();
 assert.equal(await result,null);
 assert.equal(destroys,1);
 assert.equal(cancelled,1);
});
