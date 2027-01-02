import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../web/mobile-pdf.mjs',import.meta.url),'utf8');
const functionSource=source.slice(source.indexOf('async function extractLocalPdfTerms'),source.indexOf('function approvedLocalPdfNavigation'))+'\nextractLocalPdfTerms';
const makeFn=(timers={})=>vm.runInNewContext(functionSource,{Blob,setInterval,clearInterval,Promise,...timers});
const fn=makeFn();
const file=new Blob(['%PDF-1.5 synthetic bytes']),sourceDigest=createHash('sha256').update('%PDF-1.5 synthetic bytes').digest('hex');
file.arrayBuffer=()=>{throw Error('already-mounted PDF must not read again');};file.stream=()=>{throw Error('already-mounted verified source must not digest again');};
const stream=(items,calls)=>new ReadableStream({pull(controller){calls.push('read');controller.enqueue({items});controller.close();}});
const p=(pageNumber,items,calls)=>({pageNumber,streamTextContent:()=>stream(items,calls)});
const args=doc=>({file,sourceDigest,expectedPages:doc.numPages,documentNow:()=>doc,keep:()=>true});
test('reads native mounted document in page order, exact proven source identity and no empty-page or re-read claim',async()=>{
 const calls=[];
 const doc={numPages:3,getPage:async n=>p(n,n===2?[{str:'ALPHA  test',hasEOL:true},{str:'Tool42'}]:[],calls)};
 const v=await fn(args(doc));assert.deepEqual(JSON.parse(JSON.stringify(v.packet.pages)),[{page:2,terms:['alpha  test','tool42']}]);assert.equal(v.packet.sourceDigest,sourceDigest);
 assert.equal(v.packet.pageCount,3);assert.equal(v.visited,3);assert.equal(v.limited,false);assert.equal(calls.length,3);
});
test('source document owner and page identity remain exact; scope cancellation does not destroy mounted PDF',async()=>{
 let allowed=true,reads=0;
 const doc={numPages:3,getPage:async n=>{reads++;return {pageNumber:n,streamTextContent:()=>new ReadableStream({pull(c){allowed=false;c.enqueue({items:[{str:'must never be indexed'}]});c.close();}})};}};
 assert.equal(await fn({...args(doc),keep:()=>allowed}),null);assert.equal(reads,1);
 const wrong={numPages:1,getPage:async()=>p(2,[{str:'unbound'}],[])};
 assert.equal(await fn(args(wrong)),null);assert.equal(await fn({...args(wrong),sourceDigest:'invalid'}),null);
});
test('no arbitrary page, line, term-count or document-character gate; last actual native page still searchable',async()=>{
 const calls=[],last='last source '+('A'.repeat(9000)),doc={numPages:161,getPage:async n=>p(n,n===161?[...Array.from({length:81},(_,i)=>({str:'line '+i,hasEOL:true})),{str:last}]:[{str:'page '+n+' '+('B'.repeat(200))}],calls)};
 const progress=[];const v=await fn({...args(doc),progress:(n,total)=>progress.push([n,total])});
 assert.equal(v.visited,161);assert.equal(v.packet.pages.length,161);assert.equal(v.packet.pages.at(-1).terms.length,82);assert.equal(v.packet.pages.at(-1).terms.at(-1),last.toLowerCase());assert.deepEqual(progress.at(-1),[161,161]);
});
test('scope change while native getPage stalls cancels without terminating shared document or publishing late result',async()=>{
 let tick,clears=0,entered,release,keep=true,destroys=0;
 const started=new Promise(r=>entered=r),doc={numPages:1,destroy(){destroys++;},getPage(){entered();return new Promise(r=>release=r);}};
 const extract=makeFn({setInterval(fn){tick=fn;return 1;},clearInterval(){clears++;}});
 const pending=extract({...args(doc),keep:()=>keep});await started;keep=false;tick();assert.equal(await pending,null);assert.equal(destroys,0);assert.equal(clears,1);release(p(1,[{str:'late source'}],[]));
});
test('explicit abort cancels the actual pending native text stream only, never the existing mounted document',async()=>{
 let destroys=0,cancelled=0,begin;
 const starting=new Promise(r=>begin=r),controller=new AbortController(),doc={numPages:1,destroy(){destroys++;},getPage:async()=>({pageNumber:1,streamTextContent:()=>new ReadableStream({pull(){begin();return new Promise(()=>{});},cancel(){cancelled++;}})})};
 const result=fn({...args(doc),signal:controller.signal});await starting;controller.abort();assert.equal(await result,null);assert.equal(destroys,0);assert.equal(cancelled,1);
});
