import test from 'node:test';import assert from 'node:assert/strict';
import {buildZip} from '../web/office-runtime/cupertino-files/dist/base/zip.js';
import {verifiedZip,verifyIwaArchive} from '../web/office-runtime/verified-zip.mjs';
const b=s=>new TextEncoder().encode(s);
test('read exact valid archive bytes; reject invalid CRC, duplicate names and outside paths',()=>{
 const raw=buildZip([{name:'OPS/chapter.xhtml',data:b('source document')}]);
 assert.deepEqual(verifiedZip(raw).read('OPS/chapter.xhtml'),b('source document'));
 const broken=raw.slice(),start=30+'OPS/chapter.xhtml'.length;broken[start]^=1;assert.throws(()=>verifiedZip(broken).read('OPS/chapter.xhtml'),/bad-part/);
 assert.throws(()=>verifiedZip(buildZip([{name:'../outside',data:b('x')}])),/package-path/);
 assert.throws(()=>verifiedZip(buildZip([{name:'same',data:b('a')},{name:'same',data:b('b')}])),/package-path/);
});
test('iWork reading validates true Snappy chunk framing and bounds before parser allocations',()=>{
 const actual=new Uint8Array([0,3,0,0,1,0,65]);
 assert.doesNotThrow(()=>verifyIwaArchive(verifiedZip(buildZip([{name:'Index/Document.iwa',data:actual}]))));
 for(const bad of [b('not-an-iwa'),new Uint8Array([0,20,0,0,1,0,65]),new Uint8Array([0,4,0,0,255,255,255,127])])assert.throws(()=>verifyIwaArchive(verifiedZip(buildZip([{name:'Index/Document.iwa',data:bad}]))));
});
