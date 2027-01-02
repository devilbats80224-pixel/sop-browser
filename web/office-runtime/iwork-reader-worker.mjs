import {verifiedIworkDocument} from './verified-iwork-source.mjs';
self.onmessage=async e=>{
 try{
  const {kind,source}=e.data;if(!['pages','numbers'].includes(kind)||!(source instanceof Blob))throw Error();
  const result=await verifiedIworkDocument(kind,source),doc=result.doc,images=[];let partial=result.partial;
  // Reading-only export: no setters, save, formula evaluation, or unsafe HTML.
  // Actual original embedded raster images are returned by the library's
  // source-bound image sink, not fetched remotely.
  if(kind==='numbers'){
   let cells=0;for(const t of doc.tables()){cells+=t.rowCount*t.columnCount;if(!Number.isSafeInteger(cells)||cells<0)throw Error('invalid-cell-count');}
  }
  const imageSink=({fileName,data})=>{
   if(!(data instanceof Uint8Array))throw Error('invalid-native-media');
   const id='local-image-'+images.length;images.push({id,fileName,data});return id;
  };
  let text=doc.toMarkdown({images:imageSink});
  // Pages' source export covers inline/floating images. Numbers exports
  // tables/charts but not image media, so append independently materialized
  // images grouped by actual sheet. A missing backing image is explicit.
  if(kind==='numbers'){
   const byId=new Map(doc.images().map(im=>[im.id,im]));
   for(const sheet of doc.sheets()){
    let photos='';
    for(const item of doc.sheetContainer(sheet.id).drawables()){
     const im=byId.get(item.id);if(!im)continue;
     const data=im.data();if(!data){partial=true;continue;}
     photos+='\n\n![原文件圖片]('+imageSink({fileName:im.fileName??'',data})+')';
    }
    if(photos)text+='\n\n## '+sheet.name+' 內嵌圖片'+photos;
   }
  }else if(doc.images().some(im=>!im.isMaterialized))partial=true;
  if(typeof text!=='string'||!text.trim())throw Error('empty-reading');
  self.postMessage({ok:true,text,images,partial});
 }catch{self.postMessage({ok:false});}
};
