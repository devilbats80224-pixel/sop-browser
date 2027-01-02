import test from 'node:test';
import assert from 'node:assert/strict';
import {deflateRawSync} from 'node:zlib';
import {crc32} from '../web/office-runtime/cupertino-files/dist/base/crc32.js';
import {openLocalZip} from '../web/local-zip.mjs';
const b=s=>Buffer.from(s),write=(buf,o,v,w=4)=>w===2?buf.writeUInt16LE(v,o):w===8?buf.writeBigUInt64LE(BigInt(v),o):buf.writeUInt32LE(v>>>0,o);
function archive(specs,{zip64=false,comment=''}={}){
 const local=[],central=[];let offset=0;
 for(const s of specs){
  const text=typeof s.data==='string'?b(s.data):Buffer.from(s.data),name=b(s.name),localName=b(s.localName??s.name),method=s.method??8,raw=s.raw??(method===8?deflateRawSync(text):text),crc=s.crc??crc32(text),size=s.size??text.length,packed=s.packed??raw.length,flags=s.flags??(s.descriptor?8:0),lx=zip64?Buffer.alloc(20):Buffer.alloc(0),cx=zip64?Buffer.alloc(28):Buffer.alloc(0);
  if(zip64){write(lx,0,1,2);write(lx,2,16,2);write(lx,4,s.descriptor?0:size,8);write(lx,12,s.descriptor?0:packed,8);write(cx,0,1,2);write(cx,2,24,2);write(cx,4,size,8);write(cx,12,packed,8);write(cx,20,offset,8);}
  const h=Buffer.alloc(30);write(h,0,0x04034b50);write(h,4,zip64?45:20,2);write(h,6,flags,2);write(h,8,method,2);write(h,14,s.descriptor?0:crc);write(h,18,zip64?0xffffffff:s.descriptor?0:packed);write(h,22,zip64?0xffffffff:s.descriptor?0:size);write(h,26,localName.length,2);write(h,28,lx.length,2);
  const d=s.descriptor?Buffer.alloc(zip64?24:16):Buffer.alloc(0);if(s.descriptor){write(d,0,0x08074b50);write(d,4,s.descriptorCRC??crc);write(d,8,packed,zip64?8:4);write(d,zip64?16:12,size,zip64?8:4);}
  const c=Buffer.alloc(46);write(c,0,0x02014b50);write(c,4,zip64?45:20,2);write(c,6,zip64?45:20,2);write(c,8,flags,2);write(c,10,method,2);write(c,16,crc);write(c,20,zip64?0xffffffff:packed);write(c,24,zip64?0xffffffff:size);write(c,28,name.length,2);write(c,30,cx.length,2);write(c,42,zip64?0xffffffff:offset);
  local.push(h,localName,lx,raw,d);central.push(c,name,cx);offset+=h.length+localName.length+lx.length+raw.length+d.length;
 }
 const len=central.reduce((n,v)=>n+v.length,0),z=Buffer.alloc(56),locator=Buffer.alloc(20),end=Buffer.alloc(22),cb=b(comment);
 if(zip64){write(z,0,0x06064b50);write(z,4,44,8);write(z,12,45,2);write(z,14,45,2);write(z,24,specs.length,8);write(z,32,specs.length,8);write(z,40,len,8);write(z,48,offset,8);write(locator,0,0x07064b50);write(locator,8,offset+len,8);write(locator,16,1);}
 write(end,0,0x06054b50);write(end,8,zip64?0xffff:specs.length,2);write(end,10,zip64?0xffff:specs.length,2);write(end,12,zip64?0xffffffff:len);write(end,16,zip64?0xffffffff:offset);write(end,20,cb.length,2);
 return new Blob([...local,...central,...(zip64?[z,locator]:[]),end,cb]);
}
test('valid native stored and deflated XML beyond former 24MiB remains complete without whole archive allocation',async()=>{
 const text='<document><t>'+('A'.repeat(25*1024*1024))+'最後一段</t></document>';
 for(const method of [8,0]){
  const file=archive([{name:'word/document.xml',data:text,method}]);file.arrayBuffer=()=>{throw Error('whole ZIP ArrayBuffer forbidden');};
  const reader=await openLocalZip(file);assert.deepEqual(reader.names,['word/document.xml']);assert.equal(await reader.readText('word/document.xml'),text);
 }
});
test('ZIP32 and genuine ZIP64 directory/descriptor metadata read exact native content with maximal legal EOCD comment',async()=>{
 for(const zip64 of [false,true]){
  const file=archive([{name:'word/document.xml',data:'<t>晶圓</t>',descriptor:true}],{zip64,comment:'A'.repeat(65535)});
  const reader=await openLocalZip(file);assert.equal(await reader.readText('word/document.xml'),'<t>晶圓</t>');
 }
});
test('standard ZIP32 directory can contain the exact legal 65,535 count without ZIP64',async()=>{
 const specs=Array.from({length:65535},(_,i)=>({name:'parts/'+i+'.xml',data:'<t>'+i+'</t>',method:0}));
 const reader=await openLocalZip(archive(specs));assert.equal(reader.names.length,specs.length);assert.equal(await reader.readText('parts/65534.xml'),'<t>65534</t>');
});
test('actual integrity refusals remain: duplicate/path, local name, forged CRC, wrong actual compressed/decompressed lengths, descriptor mismatch, encryption',async()=>{
 for(const specs of [[{name:'../outside',data:'x'}],[{name:'C:/outside',data:'x'}],[{name:'same',data:'x'},{name:'same',data:'y'}]])await assert.rejects(()=>openLocalZip(archive(specs)));
 for(const spec of [
 {name:'word/document.xml',localName:'word/foreign.xml',data:'<t>ok</t>'},
 {name:'word/document.xml',data:'<t>ok</t>',crc:0},
 {name:'word/document.xml',data:'<t>ok</t>',size:1},
 {name:'word/document.xml',data:'<t>ok</t>',size:100},
 {name:'word/document.xml',data:'<t>ok</t>',packed:1000},
 {name:'word/document.xml',data:'<t>ok</t>',raw:Buffer.concat([deflateRawSync(b('<t>ok</t>')),b('trailing junk')])},
 {name:'word/document.xml',data:'<t>ok</t>',descriptor:true,descriptorCRC:0},
 {name:'word/document.xml',data:'<t>ok</t>',flags:1}
 ]){const reader=await openLocalZip(archive([spec]));await assert.rejects(()=>reader.readText(spec.name),undefined,JSON.stringify(spec));}
});

test('native Office UTF-16 XML BOM is decoded without replacement and still verifies raw CRC',async()=>{
 const raw=Buffer.concat([Buffer.from([0xff,0xfe]),Buffer.from('<?xml version="1.0" encoding="UTF-16"?><t>晶圓</t>','utf16le')]);
 const z=await openLocalZip(archive([{name:'word/document.xml',data:raw}]));assert.equal(await z.readText('word/document.xml'),'<?xml version="1.0" encoding="UTF-16"?><t>晶圓</t>');
});
