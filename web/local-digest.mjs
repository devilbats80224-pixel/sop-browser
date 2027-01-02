// Exact same SHA-256 as WebCrypto, without copying whole user files into an
// ArrayBuffer. The audited pinned module is loaded only at first use.
import {sha256} from './local-digest-runtime/sha2.js';
import {bytesToHex} from './local-digest-runtime/utils.js';

export function createDigest(){
 const h=sha256.create();
 return {update:value=>h.update(value),finish:()=>bytesToHex(h.digest()),close:()=>h.destroy()};
}

export async function digestBlob(blob,active=()=>true){
 if(!(blob instanceof Blob)||typeof active!=='function')throw TypeError('Expected local Blob');
 if(!active())return null;
 const hash=createDigest(),reader=blob.stream().getReader();
 let count=0;
 try{
  for(;;){
   if(!active())return null;
   const {value,done}=await reader.read();
   if(!active())return null;
   if(done)break;
   if(!(value instanceof Uint8Array))throw Error('無法核對來源檔案');
   count+=value.byteLength;
   if(count>blob.size)throw Error('來源檔案大小不符');
   hash.update(value);
  }
  if(count!==blob.size)throw Error('來源檔案大小不符');
  return hash.finish();
 }finally{
  hash.close();
  try{await reader.cancel();}catch{}
  reader.releaseLock();
 }
}

export function digestBytes(bytes){
 if(!(bytes instanceof Uint8Array))throw TypeError('Expected bytes');
 return bytesToHex(sha256(bytes));
}
