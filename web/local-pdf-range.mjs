// Read the exact immutable local Blob through PDF.js native data-range
// transport. No Blob URL fetch, whole-file allocation, cache, or upload.
export function localPdfRange(file,Transport,onFailure=()=>{}){
 if(!(file instanceof Blob)||!Number.isSafeInteger(file.size)||file.size<1||typeof Transport!=='function')throw TypeError('Expected local PDF source');
 let failed=false,stopped=false;
 const source=new Transport(file.size,new Uint8Array(0),true);
 source.requestDataRange=(begin,end)=>{
  if(stopped||failed)return;
  if(!Number.isSafeInteger(begin)||!Number.isSafeInteger(end)||begin<0||end<=begin||end>file.size){failed=true;onFailure(Error('PDF 原檔範圍不符'));return;}
  (async()=>{
   const data=new Uint8Array(await file.slice(begin,end).arrayBuffer());
   if(stopped||failed)return;
   if(data.length!==end-begin)throw Error('PDF 原檔範圍不符');
   source.onDataRange(begin,data);
  })().catch(error=>{if(!stopped&&!failed){failed=true;onFailure(error);}});
 };
 source.abort=()=>{stopped=true;};
 return source;
}
