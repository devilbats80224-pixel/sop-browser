import test from 'node:test';import assert from 'node:assert/strict';
import {buildZip} from '../web/office-runtime/cupertino-files/dist/base/zip.js';
import {openLocalZip} from '../web/local-zip.mjs';
import {verifyIwaSource,verifySnappyBlock} from '../web/office-runtime/iwork-source.mjs';
import {logicalRuns,gridWindow} from '../web/office-runtime/logical-grid.mjs';
const b=s=>new TextEncoder().encode(s),open=raw=>openLocalZip(new Blob([raw]));
test('read exact valid archive bytes; reject invalid CRC, duplicate names and outside paths',async()=>{
 const raw=buildZip([{name:'OPS/chapter.xhtml',data:b('source document')}]);
 assert.deepEqual(await (await open(raw)).readBytes('OPS/chapter.xhtml'),b('source document'));
 const broken=raw.slice(),start=30+'OPS/chapter.xhtml'.length;broken[start]^=1;await assert.rejects(async()=>await (await open(broken)).readBytes('OPS/chapter.xhtml'));
 await assert.rejects(()=>open(buildZip([{name:'../outside',data:b('x')}])));
 await assert.rejects(()=>open(buildZip([{name:'same',data:b('a')},{name:'same',data:b('b')}])));
});
test('iWork reading validates true Snappy source framing with no old decoded size cap',()=>{
 const actual=new Uint8Array([0,3,0,0,1,0,65]);assert.equal(verifyIwaSource(actual),1);
 for(const bad of [b('not-an-iwa'),new Uint8Array([0,20,0,0,1,0,65]),new Uint8Array([0,4,0,0,255,255,255,127]),new Uint8Array([0,3,0,0,1,1,0])])assert.throws(()=>verifyIwaSource(bad));
 const length=2*1024*1024+1,decoded=new Uint8Array(length+8);let x=length,p=0;
 while(x>=128){decoded[p++]=(x&127)|128;x>>>=7;}decoded[p++]=x;
 decoded[p++]=62<<2;let l=length-1;for(let n=0;n<3;n++)decoded[p++]=(l>>>(n*8))&255;decoded.fill(65,p,p+length);
 assert.doesNotThrow(()=>verifySnappyBlock(decoded.subarray(0,p+length)));
 assert.throws(()=>verifySnappyBlock(decoded.subarray(0,p+length-1)));
});
test('logical repeated sheet positions stay complete, exact and directly addressable',()=>{
 const rows=logicalRuns([{text:'first',n:1},{text:'repeat',n:1_000_000},{text:'last',n:1}],x=>x.n);
 assert.equal(rows.total,1_000_002);assert.equal(rows.runs.length,3);assert.equal(rows.at(1_000_000).text,'repeat');assert.equal(rows.at(1_000_001).text,'last');assert.equal(rows.at(rows.total),undefined);
 assert.deepEqual(gridWindow(rows.total,1_000_000,45),{start:1_000_000,end:1_000_002});
 assert.throws(()=>logicalRuns([{n:Number.MAX_SAFE_INTEGER},{n:1}],x=>x.n));assert.throws(()=>logicalRuns([{n:0}],x=>x.n));assert.throws(()=>gridWindow(rows.total,rows.total,45));
});
test('legacy Numbers genuine GZip XML reads beyond former size, verifies checksum and exact end',async()=>{
 const {gzipText}=await import('../web/local-zip.mjs'),{gzipSync}=await import('node:zlib');
 const xml='<index>'+('a'.repeat(24*1024*1024))+'last</index>',raw=new Uint8Array(gzipSync(xml));
 assert.equal(await gzipText(new Blob([raw])),xml);
 const invalid=raw.slice();invalid[invalid.length-8]^=1;await assert.rejects(()=>gzipText(new Blob([invalid])));
 await assert.rejects(()=>gzipText(new Blob([raw.subarray(0,raw.length-1)])));
 await assert.rejects(()=>gzipText(new Blob([raw,new Uint8Array([1,2,3])])));
});
