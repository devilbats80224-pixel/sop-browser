import test from 'node:test';
import assert from 'node:assert/strict';
import {localPdfRange} from '../web/local-pdf-range.mjs';
class Transport {
 constructor(length,initial,done){this.length=length;this.initial=initial;this.done=done;this.reads=[];}
 onDataRange(begin,data){this.reads.push({begin,data});this.notify?.();}
}
test('actual local PDF Blob over old file ceiling supplies only requested source ranges and preserves exact last bytes',async()=>{
 const source=new Blob(['%PDF-1.7\n',...Array(129).fill(new Blob([new Uint8Array(1024*1024).fill(65)])),'\n%%EOF']);
 source.arrayBuffer=()=>{throw Error('whole PDF ArrayBuffer forbidden');};const selected=[],slice=source.slice.bind(source);source.slice=(a,b)=>{selected.push([a,b]);return slice(a,b);};
 const t=localPdfRange(source,Transport,assert.fail);assert.equal(t.length,source.size);assert.equal(t.initial.length,0);assert.equal(t.done,true);
 const request=async(a,b)=>{const done=new Promise(r=>t.notify=r);t.requestDataRange(a,b);await done;};
 await request(0,9);await request(source.size-6,source.size);assert.equal(Buffer.from(t.reads[0].data).toString(),'%PDF-1.7\n');assert.equal(Buffer.from(t.reads[1].data).toString(),'\n%%EOF');assert.deepEqual(selected,[[0,9],[source.size-6,source.size]]);
 t.abort();t.requestDataRange(9,20);assert.equal(selected.length,2);
});
test('invalid range or actual source read failure cannot masquerade as complete PDF data',async()=>{
 const blob=new Blob(['%PDF']);let reason;
 const t=localPdfRange(blob,Transport,e=>reason=e.message);t.requestDataRange(0,6);assert.match(reason,/範圍不符/);assert.equal(t.reads.length,0);
 const broken=new Blob(['%PDF']);broken.slice=()=>({arrayBuffer:async()=>{throw Error('source unavailable');}});
 const t2=localPdfRange(broken,Transport,e=>reason=e.message);const done=new Promise(resolve=>{reason='';t2.requestDataRange(0,4);setImmediate(resolve);});await done;assert.match(reason,/source unavailable/);assert.equal(t2.reads.length,0);
});
