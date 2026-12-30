// Same-origin isolated read-only Canvas renderer. It accepts one transferable
// ArrayBuffer from its parent, never a File URL or remote document URL.
const $=id=>document.getElementById(id),surface=$('surface'),status=$('status');
const mapping={
 doc:['docx','legacy-office','doc','legacyDoc'],ppt:['pptx','legacy-office','ppt','legacyPpt'],xls:['xlsx','legacy-office','xls','legacyXls'],
 odt:['docx','opendocument','odt','odt'],odp:['pptx','opendocument','odp','odp'],ods:['xlsx','opendocument','ods','ods'],
 docm:['docx'],pptm:['pptx'],xlsm:['xlsx']
};
let viewer,accepted=false,kind,loading=false,index=0;
// Cache only exact static runtime resources, never the transferred document.
// A fresh device needs the one-time code download; ordinary modern previews
// do not initialize this runtime or its service worker.
const cacheReady=(async()=>{try{
 if(!navigator.serviceWorker)return;
 await navigator.serviceWorker.register(new URL('./sw.js',location.href),{scope:'./'});
 await navigator.serviceWorker.ready;
 if(!navigator.serviceWorker.controller)await new Promise(resolve=>{let timer=setTimeout(resolve,2500);navigator.serviceWorker.addEventListener('controllerchange',()=>{clearTimeout(timer);resolve();},{once:true});});
 if(navigator.serviceWorker.controller)await Promise.all([location.href,new URL('engine.css',location.href),new URL('engine.mjs',location.href)].map(url=>fetch(url,{credentials:'same-origin'})));
}catch{/* In private browsing or unsupported environments continue locally. */}})();
const send=(data)=>parent.postMessage(data,location.origin);
function count(){return kind==='docx'?viewer.pageCount:kind==='pptx'?viewer.slideCount:viewer.sheetCount;}
function sync(){const n=count();$('count').textContent=(index+1)+' / '+n+(kind==='xlsx'?' 工作表':'');$('prev').disabled=loading||index<=0;$('next').disabled=loading||index>=n-1;$('fit').disabled=loading;document.body.dataset.page=String(index+1);document.body.dataset.count=String(n);}
async function visit(i){if(loading||!viewer||i<0||i>=count())return;loading=true;sync();try{await (kind==='docx'?viewer.goToPage(i):kind==='pptx'?viewer.goToSlide(i):viewer.goToSheet(i));index=i;}finally{loading=false;sync();}}
$('prev').onclick=()=>visit(index-1);$('next').onclick=()=>visit(index+1);$('fit').onclick=()=>viewer?.fitPage();
addEventListener('pagehide',()=>viewer?.destroy());
addEventListener('message',async e=>{
 if(e.origin!==location.origin||e.source!==parent||!e.data)return;
 if(e.data.type==='sop-office-zoom'&&viewer&&Number.isFinite(e.data.zoom)){if(e.data.fit)await viewer.fitPage();else await viewer.setScale(Math.min(4,Math.max(.25,e.data.zoom/100)));return;}
 if(accepted||e.data.type!=='sop-office-open'||!Object.hasOwn(mapping,e.data.kind)||!(e.data.bytes instanceof ArrayBuffer)||e.data.bytes.byteLength<=0||e.data.bytes.byteLength>128*1024*1024)return;
 accepted=true;await cacheReady;const [format,addon,sub,option]=mapping[e.data.kind];kind=format;
 try{
  // No optional font downloader, external hyperlink or active document actions.
  const opts={fonts:[],onHyperlinkClick:()=>{},width:Math.max(260,surface.clientWidth-12)};
  if(addon){const mod=await import('./office-'+addon+'/'+sub+'.mjs');opts[option]=mod[option];}
  const mod=await import('./office/'+format+'.mjs');
  if(format==='xlsx'){viewer=new mod.XlsxViewer(surface,opts);}
  else{const canvas=document.createElement('canvas');surface.append(canvas);viewer=format==='docx'?new mod.DocxViewer(canvas,opts):new mod.PptxViewer(canvas,opts);}
  await viewer.load(e.data.bytes);await viewer.waitUntilLayoutComplete?.();
  if(!count())throw Error('empty');
  await viewer.fitPage();
  status.textContent='本機版面預覽 · 唯讀，未執行巨集或外部連結；舊格式部分特殊版面可能與原程式不同。'+(viewer.partFailures?.length?' 部分內容無法讀取。':'');
  sync();document.body.dataset.ready='true';send({type:'sop-office-result',ok:true});
 }catch{viewer?.destroy();surface.replaceChildren();status.textContent='此檔案無法完成本機版面預覽（可能已加密、損毀或使用不支援的格式功能）。原檔未變更。';document.body.dataset.failed='true';send({type:'sop-office-result',ok:false});}
});
send({type:'sop-office-ready'});
