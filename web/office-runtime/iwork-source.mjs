// Apple IWA chunks have one 24-bit encoded length and a native unsigned
// 32-bit Snappy decoded length. Validate actual encoded structure before
// the source library expands it; no decoded-byte/count policy ceilings.
export function verifySnappyBlock(data){
 let at=0,size=0,done=false;
 for(let i=0;i<5&&at<data.length;i++){
  const v=data[at++];size+=(v&127)*(2**(7*i));
  if(!(v&128)){done=true;break;}
 }
 if(!done||size>0xffffffff)throw Error('invalid-snappy-length');
 let produced=0;
 function nbytes(n){if(at+n>data.length)throw Error('invalid-snappy-input');let v=0;for(let i=0;i<n;i++)v+=data[at++]*(2**(8*i));return v;}
 while(at<data.length){
  const tag=data[at++],type=tag&3;let length,offset;
  if(!type){
   const code=tag>>2;length=code<60?code+1:nbytes(code-59)+1;
   if(at+length>data.length)throw Error('invalid-snappy-literal');at+=length;
  }else{
   if(type===1){length=4+((tag>>2)&7);offset=((tag&0xe0)<<3)|nbytes(1);}
   else{length=(tag>>2)+1;offset=nbytes(type===2?2:4);}
   if(!offset||offset>produced)throw Error('invalid-snappy-copy');
  }
  produced+=length;if(produced>size)throw Error('invalid-snappy-output');
 }
 if(produced!==size)throw Error('invalid-snappy-output');
}
export function verifyIwaSource(data){
 let at=0,chunks=0;
 while(at<data.length){
  if(at+4>data.length||data[at]!==0)throw Error('unknown-iwa-framing');
  const len=data[at+1]|data[at+2]<<8|data[at+3]<<16;at+=4;
  if(!len||at+len>data.length)throw Error('corrupt-iwa');verifySnappyBlock(data.subarray(at,at+len));at+=len;chunks++;
 }
 if(!chunks)throw Error('not-modern-iwork');return chunks;
}
