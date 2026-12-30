import {PagesDocument} from './cupertino-files/dist/pages/document.js';
import {NumbersDocument} from './cupertino-files/dist/numbers/document.js';
import {verifiedZip,verifyIwaArchive} from './verified-zip.mjs';
self.onmessage=e=>{
 try{
  const {kind,bytes}=e.data;if(!['pages','numbers'].includes(kind)||!(bytes instanceof ArrayBuffer))throw Error();
  const source=new Uint8Array(bytes);verifyIwaArchive(verifiedZip(source));
  const doc=(kind==='pages'?PagesDocument:NumbersDocument).load(source),images=[];let totalMedia=0,partial=false;
  // Reading-only export: no setters, save, formula evaluation, or unsafe HTML.
  // Actual original embedded raster images are returned by the library's
  // source-bound image sink, not fetched remotely.
  if(kind==='numbers'){
   let cells=0;for(const t of doc.tables()){cells+=t.rowCount*t.columnCount;if(!Number.isSafeInteger(cells)||cells>150000)throw Error('cell-limit');}
  }
  const imageSink=({fileName,data})=>{
   if(images.length>=200||data.length>12*1024*1024||(totalMedia+=data.length)>32*1024*1024)throw Error('media-limit');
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
  if(typeof text!=='string'||text.length>2000000||!text.trim())throw Error('empty-reading');
  self.postMessage({ok:true,text,images,partial});
 }catch{self.postMessage({ok:false});}
};
