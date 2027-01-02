// Read ZIP/ZIP64 directory metadata and only selected members from the real
// Blob. No full-file arrayBuffer, fixed member count or decoded-byte ceiling.
import {crc32} from './office-runtime/cupertino-files/dist/base/crc32.js';
const U16=0xffff,U32=0xffffffff;
const view=b=>new DataView(b.buffer,b.byteOffset,b.byteLength);
const u16=(b,i)=>view(b).getUint16(i,true),u32=(b,i)=>view(b).getUint32(i,true);
const u64=(b,i)=>{const n=view(b).getBigUint64(i,true);if(n>BigInt(Number.MAX_SAFE_INTEGER))throw Error('ZIP64 大小無法由此瀏覽器精確表示');return Number(n);};
const fail=()=>{throw Error('Office 壓縮索引不完整或格式不符');};
const sane=(n)=>Number.isSafeInteger(n)&&n>=0;
const exactSum=(a,b)=>{if(!sane(a)||!sane(b)||!sane(a+b))fail();return a+b;};
async function range(file,offset,length){
 if(!sane(offset)||!sane(length)||exactSum(offset,length)>file.size)fail();
 const b=new Uint8Array(await file.slice(offset,offset+length).arrayBuffer());
 if(b.length!==length)fail();return b;
}
function safeName(name){
 const p=name.split('/');if(p.at(-1)==='')p.pop();
 return name&&!name.startsWith('/')&&!/^[A-Za-z]:/u.test(name)&&!/[\\\x00-\x1f\x7f]/u.test(name)&&p.length&&p.every(x=>x&&x!=='.'&&x!=='..');
}
const decodeName=b=>{const name=new TextDecoder('utf-8',{fatal:true}).decode(b);if(!safeName(name))throw Error('壓縮檔案路徑無效');return name;};
const sameBytes=(a,b)=>a.length===b.length&&a.every((v,i)=>b[i]===v);
function zip64(extra,base,fields){
 let found=false;
 for(let at=0;at<extra.length;){if(at+4>extra.length)fail();const id=u16(extra,at),n=u16(extra,at+2);at+=4;if(at+n>extra.length)fail();
  if(id===1){if(found)fail();found=true;let k=at;for(const [name,sentinel,width] of fields){if(base[name]!==sentinel)continue;if(k+width>at+n)fail();base[name]=width===8?u64(extra,k):u32(extra,k);k+=width;}}
  at+=n;
 }
 if(fields.some(([name,sentinel])=>base[name]===sentinel)&&!found)fail();
 return base;
}
function cursor(stream,length){
 const reader=stream.getReader();let chunk=new Uint8Array(0),at=0,consumed=0;
 return {position:()=>consumed,async take(n){
   if(!sane(n)||exactSum(consumed,n)>length)fail();
   const result=new Uint8Array(n);let write=0;
   while(write<n){if(at===chunk.length){const r=await reader.read();if(r.done)fail();chunk=r.value;at=0;if(!(chunk instanceof Uint8Array))fail();if(!chunk.length)continue;}
    const count=Math.min(n-write,chunk.length-at);result.set(chunk.subarray(at,at+count),write);write+=count;at+=count;
   }
   consumed+=n;return result;
  },async close(){try{await reader.cancel();}catch{}reader.releaseLock();}
 };
}
export async function openLocalZip(file){
 if(!(file instanceof Blob)||!sane(file.size)||file.size<22)fail();
 const tailStart=Math.max(0,file.size-65557),tail=await range(file,tailStart,file.size-tailStart);
 let at=-1;
 for(let p=tail.length-22;p>=0;p--)if(u32(tail,p)===0x06054b50&&p+22+u16(tail,p+20)===tail.length){at=p;break;}
 if(at<0||u16(tail,at+4)!==0||u16(tail,at+6)!==0||u16(tail,at+8)!==u16(tail,at+10))fail();
 const end=tailStart+at;let directoryEnd=end,total=u16(tail,at+10),length=u32(tail,at+12),start=u32(tail,at+16);
 // ZIP32 can legitimately have exactly 65,535 entries (e.g. native
 // Python zipfile uses ZIP64 only above that count). The real directory
 // boundary distinguishes this exact count from a ZIP64 locator.
 if(length===U32||start===U32||exactSum(start,length)!==end){
  const locator=await range(file,end-20,20);if(u32(locator,0)!==0x07064b50||u32(locator,4)!==0||u32(locator,16)!==1)fail();
  directoryEnd=u64(locator,8);const z=await range(file,directoryEnd,56);if(u32(z,0)!==0x06064b50||u64(z,4)<44||exactSum(directoryEnd,exactSum(12,u64(z,4)))!==end-20||u32(z,16)!==0||u32(z,20)!==0||u64(z,24)!==u64(z,32))fail();
  const n=u64(z,32),l=u64(z,40),s=u64(z,48);
  if(total!==U16&&total!==n||length!==U32&&length!==l||start!==U32&&start!==s)fail();total=n;length=l;start=s;
 }
 if(exactSum(start,length)!==directoryEnd||total>Math.floor(length/46))fail();
 const tbl=new Map(),stream=cursor(file.slice(start,start+length).stream(),length);
 try {
  for(let i=0;i<total;i++){
   const h=await stream.take(46);if(u32(h,0)!==0x02014b50)fail();
   const nameBytes=await stream.take(u16(h,28)),name=decodeName(nameBytes),extra=await stream.take(u16(h,30));await stream.take(u16(h,32));
   if(tbl.has(name))throw Error('壓縮檔中有重複文件');
   const entry=zip64(extra,{flags:u16(h,8),method:u16(h,10),crc:u32(h,16),packed:u32(h,20),size:u32(h,24),disk:u16(h,34),off:u32(h,42),nameBytes},[['size',U32,8],['packed',U32,8],['off',U32,8],['disk',U16,4]]);
   if(entry.disk!==0||!sane(entry.off)||entry.off+30>start)fail();
   tbl.set(name,entry);
  }
  // ZIP digital-signature record is optional, but no unexplained trailing
  // directory bytes or duplicate offsets are admitted.
  if(stream.position()<length){const sig=await stream.take(6);if(u32(sig,0)!==0x05054b50)fail();await stream.take(u16(sig,4));}
  if(stream.position()!==length)fail();
 }finally{await stream.close();}
 const offsets=[...tbl.values()].map(x=>x.off).sort((a,b)=>a-b);
 if(offsets.some((x,i)=>i>0&&x===offsets[i-1]))fail();
 const next=new Map(offsets.map((off,i)=>[off,offsets[i+1]??start]));
 async function readMember(name,consumePayload){
  const x=tbl.get(name);if(!x||name.endsWith('/')||x.flags&1||![0,8].includes(x.method))throw Error('檔案不完整、已加密或不支援其壓縮格式');
  const h=await range(file,x.off,30),limit=next.get(x.off);
  if(u32(h,0)!==0x04034b50||u16(h,6)!==x.flags||u16(h,8)!==x.method)fail();
  const n=u16(h,26),extraLength=u16(h,28),meta=await range(file,x.off+30,n+extraLength);
  if(!sameBytes(meta.subarray(0,n),x.nameBytes))fail();
  const local=zip64(meta.subarray(n),{size:u32(h,22),packed:u32(h,18)},[['size',U32,8],['packed',U32,8]]);
  const descriptor=!!(x.flags&8),zipDescriptor64=u32(h,22)===U32||u32(h,18)===U32||x.size>U32||x.packed>U32;
  if(!descriptor&&(u32(h,14)!==x.crc||local.packed!==x.packed||local.size!==x.size))fail();
  if(descriptor&&(u32(h,14)!==0&&u32(h,14)!==x.crc||local.size!==0&&local.size!==x.size||local.packed!==0&&local.packed!==x.packed))fail();
  const begin=exactSum(x.off+30,n+extraLength),end=exactSum(begin,x.packed);if(end>limit)fail();
  if(descriptor){
   const width=zipDescriptor64?8:4,body=4+2*width;
   if(end+body>limit)fail();
   const max=Math.min(body+4,limit-end),b=await range(file,end,max);
   const agrees=p=>p+body<=b.length&&u32(b,p)===x.crc&&(width===8?u64(b,p+4):u32(b,p+4))===x.packed&&(width===8?u64(b,p+4+width):u32(b,p+4+width))===x.size;
   if(!agrees(0)&&!(max>=body+4&&u32(b,0)===0x08074b50&&agrees(4)))fail();
  }
  if(x.method===0&&x.packed!==x.size)fail();
  const reader=file.slice(begin,end).stream().getReader();let count=0,crc=0,packed=0;
  const consume=value=>{count=exactSum(count,value.length);if(count>x.size)throw Error('XML 解壓長度不符');crc=crc32(value,crc);consumePayload(value);};
  let inflater;
  try {
   if(x.method===8){const {Inflate}=await import('./local-inflate-runtime/pako_inflate.esm.min.mjs');inflater=new Inflate({raw:true});inflater.onData=consume;}
   for(;;){
    const {done,value}=await reader.read();if(done)break;packed=exactSum(packed,value.length);if(packed>x.packed)fail();
    if(!inflater){consume(value);continue;}
    // Consume actual raw DEFLATE input once. Native DecompressionStream
    // does not consistently reject excess trailing bytes; pinned Pako
    // exposes exact zlib available input and a true terminal marker.
    if(inflater.ended||!inflater.push(value,packed===x.packed)||inflater.strm.avail_in!==0||inflater.ended&&packed!==x.packed)throw Error('壓縮資料尾端不符');
   }
   if(packed!==x.packed||inflater&&(!inflater.ended||inflater.err!==0))throw Error('壓縮資料尾端不符');
   if(count!==x.size||crc!==x.crc)throw Error('壓縮內容長度或 CRC 不符');
  }finally{try{await reader.cancel();}catch{}reader.releaseLock();}

 }
 async function readText(name){
  const parts=[];let decoder,prefix=new Uint8Array(4),prefixSize=0;
  const startDecoder=()=>{const b=prefix;const enc=b[0]===0xff&&b[1]===0xfe||b[0]===0x3c&&b[1]===0&&b[2]===0x3f&&b[3]===0?'utf-16le':b[0]===0xfe&&b[1]===0xff||b[0]===0&&b[1]===0x3c&&b[2]===0&&b[3]===0x3f?'utf-16be':'utf-8';decoder=new TextDecoder(enc,{fatal:true});parts.push(decoder.decode(prefix.subarray(0,prefixSize),{stream:true}));};
  await readMember(name,value=>{if(!decoder){const n=Math.min(4-prefixSize,value.length);prefix.set(value.subarray(0,n),prefixSize);prefixSize+=n;value=value.subarray(n);if(prefixSize===4)startDecoder();}if(decoder&&value.length)parts.push(decoder.decode(value,{stream:true}));});
  if(!decoder)startDecoder();parts.push(decoder.decode());return parts.join('');
 }
 async function readBlob(name,type=''){
  const pieces=[];await readMember(name,value=>pieces.push(value));
  return new Blob(pieces,{type});
 }
 async function readBytes(name){
  const pieces=[];let length=0;await readMember(name,value=>{pieces.push(value);length=exactSum(length,value.length);});
  const bytes=new Uint8Array(length);let at=0;for(const part of pieces){bytes.set(part,at);at+=part.length;}return bytes;
 }
 return {names:[...tbl.keys()],readText,readBlob,readBytes};
}

export async function gzipText(blob){
 const {Inflate}=await import('./local-inflate-runtime/pako_inflate.esm.min.mjs');
 const prefix=new Uint8Array(await blob.slice(0,2).arrayBuffer());
 if(prefix[0]!==31||prefix[1]!==139)throw Error('numbers-compressed-index');
 const decoder=new TextDecoder('utf-8',{fatal:true}),parts=[],inflater=new Inflate({windowBits:31});
 inflater.onData=value=>parts.push(decoder.decode(value,{stream:true}));
 const reader=blob.stream().getReader();let count=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;count+=value.length;
  if(inflater.ended||!inflater.push(value,count===blob.size)||inflater.err||inflater.strm.avail_in!==0)throw Error('numbers-compressed-index');
 }}finally{await reader.cancel().catch(()=>{});}
 if(count!==blob.size||!inflater.ended||inflater.err)throw Error('numbers-compressed-index');
 parts.push(decoder.decode());return parts.join('');
}
