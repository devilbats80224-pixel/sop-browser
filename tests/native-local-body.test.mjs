import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {webcrypto} from 'node:crypto';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../web/mobile-pdf.mjs',import.meta.url),'utf8');
const fn=vm.runInNewContext(source.slice(source.indexOf('async function extractLocalPdfTerms'),source.indexOf('function approvedLocalPdfNavigation'))+'\nextractLocalPdfTerms',{Blob,Uint8Array});
const file=new Blob(['%PDF-1.5 synthetic bytes']);
const stream=(items,calls)=>new ReadableStream({pull(controller){calls.push('read');controller.enqueue({items});controller.close();}});
const p=(pageNumber,items,calls)=>({pageNumber,streamTextContent:()=>stream(items,calls)});
test('reads native ordered same-document page text, emits exact digests and no empty-page claims',async()=>{
 const calls=[];
 const doc={numPages:3,getPage:async n=>p(n,n===2?[{str:'ALPHA  test',hasEOL:true},{str:'Tool42'}]:[],calls)};
 const v=await fn({file,keep:()=>true,subtle:webcrypto.subtle,documentNow:()=>doc});
 assert.deepEqual(JSON.parse(JSON.stringify(v.packet.pages)),[{page:2,terms:['alpha  test','tool42']}]);
 assert.match(v.packet.sourceDigest,/^[a-f0-9]{64}$/);assert.equal(v.packet.pageCount,3);
 assert.equal(v.visited,3);assert.equal(v.limited,false);assert.equal(calls.length,3);
});
test('cancel during a native page read and wrong page identity both fail without packet',async()=>{
 let allowed=true,reads=0;
 const doc={numPages:3,getPage:async n=>{reads++;return {pageNumber:n,streamTextContent:()=>new ReadableStream({pull(c){
  allowed=false;c.enqueue({items:[{str:'must never be indexed'}]});c.close();
 }})};}};
 assert.equal(await fn({file,documentNow:()=>doc,keep:()=>allowed,subtle:webcrypto.subtle}),null);assert.equal(reads,1);
 const wrong={numPages:1,getPage:async()=>p(2,[{str:'unbound'}],[])};
 assert.equal(await fn({file,documentNow:()=>wrong,keep:()=>true,subtle:webcrypto.subtle}),null);
});
