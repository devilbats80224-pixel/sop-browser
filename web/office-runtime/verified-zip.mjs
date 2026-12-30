import {ZipReader} from './cupertino-files/dist/base/zip.js';
import {crc32} from './cupertino-files/dist/base/crc32.js';
const MAX=96*1024*1024,ENTRY=24*1024*1024;
export function verifiedZip(bytes,budget={total:0},depth=0){
 if(!(bytes instanceof Uint8Array)||bytes.length>64*1024*1024||depth>1)throw Error('package-limit');
 const dv=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);let end=-1;
 for(let p=bytes.length-22;p>=Math.max(0,bytes.length-65557);p--){if(dv.getUint32(p,true)===0x06054b50&&p+22+dv.getUint16(p+20,true)===bytes.length){end=p;break;}}
 if(end<0||dv.getUint16(end+4,true)||dv.getUint16(end+6,true)||dv.getUint16(end+8,true)!==dv.getUint16(end+10,true)||dv.getUint16(end+10,true)>5000)throw Error('package-index-limit');
 const zip=ZipReader.parse(bytes),names=new Set();
 if(zip.entries.length>5000)throw Error('package-limit');
 for(const e of zip.entries){
  const name=e.name;
  if(typeof name!=='string'||name.length>1024||name.startsWith('/')||/[\\\x00-\x1f]/u.test(name)||name.split('/').some(x=>x==='..'||x==='.')||names.has(name))throw Error('package-path');
  names.add(name);const p=e.localHeaderOffset;
  if(![0,8].includes(e.method)||!Number.isSafeInteger(e.uncompressedSize)||e.uncompressedSize<0||e.uncompressedSize>ENTRY||!Number.isSafeInteger(e.compressedSize)||e.compressedSize<0||p<0||p+30>bytes.length||dv.getUint32(p,true)!==0x04034b50||dv.getUint16(p+6,true)&1)throw Error('package-invalid');
  const start=p+30+dv.getUint16(p+26,true)+dv.getUint16(p+28,true);
  if(start+e.compressedSize>bytes.length)throw Error('package-bounds');
  budget.total+=e.uncompressedSize;if(budget.total>MAX)throw Error('package-limit');
 }
 const read=name=>{const e=zip.find(name);if(!e||e.isDirectory)throw Error('missing-part');const raw=zip.read(e);if(raw.length!==e.uncompressedSize||crc32(raw)!==(e.crc32>>>0))throw Error('bad-part');return raw;};
 return {entries:zip.entries,names,read,nested:name=>verifiedZip(read(name),budget,depth+1)};
}
// Apple IWA Snappy framing gives output length before allocation. Validate
// all real chunk sizes before the library can expand them; do not guess an
// unknown framing or bypass the same source package guard.
export function verifyIwaArchive(zip){
 let total=0,count=0;
 function check(z){
  for(const e of z.entries){
   if(e.name.endsWith('/Index.zip')||e.name==='Index.zip'){check(z.nested(e.name));continue;}
   if(!e.name.endsWith('.iwa'))continue;
   const data=z.read(e.name);let at=0;
   while(at<data.length){
    if(at+4>data.length||data[at]!==0)throw Error('unknown-iwa-framing');
    const len=data[at+1]|data[at+2]<<8|data[at+3]<<16;at+=4;
    if(len===0||at+len>data.length)throw Error('corrupt-iwa');
    let v=0,f=1,j=at,done=false;
    for(;j<at+len&&j<at+5;j++){const b=data[j];v+=(b&127)*f;if(!(b&128)){done=true;break;}f*=128;}
    if(!done||v>2*1024*1024)throw Error('iwa-chunk-limit');
    total+=v;if(total>64*1024*1024||++count>50000)throw Error('iwa-total-limit');
    at+=len;
   }
  }
 }
 check(zip);if(!count)throw Error('not-modern-iwork');
}
