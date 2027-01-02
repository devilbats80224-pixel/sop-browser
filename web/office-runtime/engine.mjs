// Same-origin isolated read-only Canvas renderer. It accepts one immutable
// local Blob from its parent, never a File URL or remote document URL.
const $=id=>document.getElementById(id),surface=$('surface'),status=$('status');
const mapping={
 doc:['docx','legacy-office','doc','legacyDoc'],ppt:['pptx','legacy-office','ppt','legacyPpt'],xls:['xlsx','legacy-office','xls','legacyXls'],
 odt:['docx','opendocument','odt','odt'],odp:['pptx','opendocument','odp','odp'],ods:['xlsx','opendocument','ods','ods'],
 docm:['docx'],pptm:['pptx'],xlsm:['xlsx'],rtf:['book'],epub:['book'],pages:['book'],numbers:['book']
};
let viewer,accepted=false,kind,loading=false,index=0,disposed=false,readerWorker;
// Cache only exact static runtime resources, never the transferred document.
// A fresh device needs the one-time code download; ordinary modern previews
// do not initialize this runtime or its service worker.
const ENGINE_VERSION='6e4cf64ecf8421f9';
// Privacy mode can expose ServiceWorker but leave .ready unresolved forever.
// Keep the one-time cache warm-up opportunistic; actual document reading
// must proceed independently after the same existing 2.5-second budget.
const cacheReady=new Promise(resolve=>{
 let settled=false;
 const finish=()=>{if(settled)return;settled=true;clearTimeout(budget);resolve();};
 const budget=setTimeout(finish,2500);
 (async()=>{try{
 if(!navigator.serviceWorker)return;
 const script=new URL('./sw.js?v='+ENGINE_VERSION,location.href);
 await navigator.serviceWorker.register(script,{scope:'./'});
 await navigator.serviceWorker.ready;
 if(navigator.serviceWorker.controller?.scriptURL!==script.href)await new Promise(resolve=>{let timer=setTimeout(resolve,2500);const done=()=>{if(navigator.serviceWorker.controller?.scriptURL===script.href){clearTimeout(timer);resolve();}};navigator.serviceWorker.addEventListener('controllerchange',done,{once:true});});
 if(navigator.serviceWorker.controller?.scriptURL===script.href)await Promise.all([location.href,new URL('engine.css?v='+ENGINE_VERSION,location.href),new URL('engine.mjs?v='+ENGINE_VERSION,location.href)].map(url=>fetch(url,{credentials:'same-origin'})));
}catch{/* In private browsing or unsupported environments continue locally. */}finally{finish();}})();
});
const send=(data)=>parent.postMessage(data,location.origin);
function count(){return (kind==='docx'||kind==='book')?viewer.pageCount:kind==='pptx'?viewer.slideCount:viewer.sheetCount;}
function sync(){const n=count();$('count').textContent=(index+1)+' / '+n+(kind==='xlsx'?' 工作表':'');$('jump').max=String(n);$('jump').value=String(index+1);$('jump').disabled=loading;$('prev').disabled=loading||index<=0;$('next').disabled=loading||index>=n-1;$('fit').disabled=loading;document.body.dataset.page=String(index+1);document.body.dataset.count=String(n);}
async function visit(i){if(loading||!viewer||i<0||i>=count())return;loading=true;sync();try{await ((kind==='docx'||kind==='book')?viewer.goToPage(i):kind==='pptx'?viewer.goToSlide(i):viewer.goToSheet(i));index=i;}finally{loading=false;sync();}}
$('prev').onclick=()=>visit(index-1);$('next').onclick=()=>visit(index+1);$('jump').onchange=()=>{const n=Number($('jump').value);if(Number.isSafeInteger(n)&&n>=1&&n<=count())visit(n-1);else sync();};$('fit').onclick=()=>viewer?.fitPage();
addEventListener('pagehide',()=>{disposed=true;readerWorker?.terminate();readerWorker=null;viewer?.destroy();});
addEventListener('message',async e=>{
 if(e.origin!==location.origin||e.source!==parent||!e.data)return;
 if(e.data.type==='sop-office-zoom'&&viewer&&Number.isFinite(e.data.zoom)){if(e.data.fit)await viewer.fitPage();else await viewer.setScale(Math.min(4,Math.max(.25,e.data.zoom/100)));return;}
 if(accepted||e.data.type!=='sop-office-open'||!Object.hasOwn(mapping,e.data.kind)||!(e.data.source instanceof Blob)||e.data.source.size<=0)return;
 accepted=true;const source=e.data.source,docFallback=e.data.kind==='doc',odfFallback=['odt','ods','odp'].includes(e.data.kind);await cacheReady;if(disposed)return;const [format,addon,sub,option]=mapping[e.data.kind];kind=format;
 try{
  if(format==='book'){
   const {readBook}=await import('./book-reader.mjs?v=6e4cf64ecf8421f9'),book=await readBook(e.data.kind,source);
   let current=0,scale=1,canvas;
   async function draw(i){
    current=i;surface.replaceChildren();
    if(book.pdf){
     const page=await book.pdf.getPage(i+1),v=page.getViewport({scale:1}),width=Math.max(260,surface.clientWidth-12),viewport=page.getViewport({scale:Math.min(3,width/v.width)*scale});
     canvas=document.createElement('canvas');canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);surface.append(canvas);
     await page.render({canvasContext:canvas.getContext('2d'),viewport}).promise;
    }else{const node=book.getPage?await book.getPage(i):book.pages[i];if(disposed)return;node.classList.add('book-page');node.style.fontSize=(16*scale)+'px';surface.append(node);}
    surface.scrollTop=0;if(typeof book.label==='function')status.textContent=book.label();
   }
   viewer={pageCount:book.count??book.pages.length,goToPage:draw,fitPage:async()=>{scale=1;await draw(current);},setScale:async n=>{scale=n;await draw(current);},destroy:()=>{book.pdf?.destroy();book.destroy?.();surface.replaceChildren();}};
   await draw(0);status.textContent=typeof book.label==='function'?book.label():book.label;sync();document.body.dataset.ready='true';send({type:'sop-office-result',ok:true});return;
  }
  // No optional font downloader, external hyperlink or active document actions.
  const opts={fonts:[],onHyperlinkClick:()=>{},width:Math.max(260,surface.clientWidth-12)};
  if(addon){const mod=await import('./office-'+addon+'/'+sub+'.mjs');opts[option]=mod[option];}
  const mod=await import('./office/'+format+'.mjs');
  if(format==='xlsx'){viewer=new mod.XlsxViewer(surface,opts);}
  else{const canvas=document.createElement('canvas');surface.append(canvas);viewer=format==='docx'?new mod.DocxViewer(canvas,opts):new mod.PptxViewer(canvas,opts);}
  await viewer.load(await source.arrayBuffer());if(disposed)return;await viewer.waitUntilLayoutComplete?.();
  if(!count())throw Error('empty');
  await viewer.fitPage();
  status.textContent='本機版面預覽 · 唯讀，未執行巨集或外部連結；舊格式部分特殊版面可能與原程式不同。'+(viewer.partFailures?.length?' 部分內容無法讀取。':'');
  sync();document.body.dataset.ready='true';send({type:'sop-office-result',ok:true});
 }catch{
  viewer?.destroy();viewer=null;surface.replaceChildren();if(disposed)return;
  if(odfFallback){try{
   const {readOdf}=await import('./book-reader.mjs?v='+ENGINE_VERSION),book=await readOdf(e.data.kind,source);let current=0,scale=1;
   const draw=async i=>{current=i;const node=book.pages[i];node.classList.add('book-page');node.style.fontSize=(16*scale)+'px';surface.replaceChildren(node);surface.scrollTop=0;await Promise.resolve();};
   kind='book';viewer={pageCount:book.pages.length,goToPage:draw,fitPage:async()=>{scale=1;await draw(current);},setScale:async n=>{scale=n;await draw(current);},destroy:()=>{book.destroy?.();surface.replaceChildren();}};
   await draw(0);status.textContent=book.label;sync();document.body.dataset.ready='true';send({type:'sop-office-result',ok:true});return;
  }catch{/* Invalid or excessive underlying data stays held. */}}
  if(docFallback){
   try{
    const bytes=await source.arrayBuffer();if(disposed)return;
    const result=await new Promise((resolve,reject)=>{const worker=new Worker(new URL('./word-ole/word-ole-worker.js',import.meta.url));readerWorker=worker;
     const close=()=>{worker.terminate();if(readerWorker===worker)readerWorker=null;};worker.onmessage=e=>{close();e.data?.ok?resolve(e.data.result):reject(Error('unreadable-doc'));};worker.onerror=()=>{close();reject(Error('unreadable-doc'));};worker.postMessage({bytes},[bytes]);});
    const article=document.createElement('article');article.className='book-page';
    for(const row of result){if(typeof row.text!=='string')throw Error('bad-reader-result');const h=document.createElement('h3'),p=document.createElement('pre');h.textContent=row.label;p.textContent=row.text;article.append(h,p);}
    surface.append(article);kind='book';viewer={pageCount:1,setScale:n=>article.style.fontSize=(16*n)+'px',fitPage:()=>article.style.fontSize='16px',destroy:()=>article.remove()};
    status.textContent='舊版 DOC 原文閱讀預覽 · 此版本無法重現原始版面，已讀取可辨識正文、頁首／頁尾及註釋；圖片與特殊版面未呈現。';
    sync();document.body.dataset.ready='true';send({type:'sop-office-result',ok:true});return;
   }catch{/* Corrupt/unsupported document stays explicitly held. */}
  }
  if(disposed)return;status.textContent='此檔案無法完成本機版面預覽（可能已加密、損毀或使用不支援的格式功能）。原檔未變更。';document.body.dataset.failed='true';send({type:'sop-office-result',ok:false});}
});
send({type:'sop-office-ready'});
