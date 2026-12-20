import {getDocument, GlobalWorkerOptions} from './pdf.min.mjs';

GlobalWorkerOptions.workerSrc=new URL('./pdf.worker.min.mjs',import.meta.url).href;

// Already-open, byte-bound native document only. No OCR, provider, storage,
// network requests, source names, or use of a different File object.
async function extractLocalPdfTerms({file,expectedPages,keep,signal,load,subtle=globalThis.crypto?.subtle,deadline=8000}){
 if(!(file instanceof Blob)||file.size<1||file.size>64*1024*1024||!subtle||
   !Number.isSafeInteger(expectedPages)||expectedPages<1||expectedPages>8000||!keep())return null;
 let task,reader,stopped=false,destroyed=false,cancelled=false,timer,pulse,expire;
 const ended=new Promise(resolve=>{expire=resolve;});
 const stop=()=>{stopped=true;expire(null);cleanup();};
 const timedOut=()=>{stopped=true;expire({timeout:true});cleanup();};
 function cleanup(){
  if(reader&&!cancelled){cancelled=true;try{Promise.resolve(reader.cancel()).catch(()=>{});}catch{}}
  if(task&&!destroyed){destroyed=true;try{Promise.resolve(task.destroy()).catch(()=>{});}catch{}}
 }
 const alive=()=>{if(stopped||signal?.aborted||!keep())throw Error('aborted');};
 const run=async()=>{
  let bytes=await file.arrayBuffer();alive();
  const raw=await subtle.digest('SHA-256',bytes);alive();
  const sourceDigest=[...new Uint8Array(raw)].map(n=>n.toString(16).padStart(2,'0')).join('');
  task=load(new Uint8Array(bytes));bytes=null;
  const doc=await task.promise;alive();
  const pageCount=doc?.numPages;
  if(pageCount!==expectedPages)return null;
  const pages=[];let budget=24000,visited=0,limited=pageCount>160;
  for(let page=1;page<=Math.min(pageCount,160);page++){
   alive();const p=await doc.getPage(page);alive();
   if(p.pageNumber!==page||typeof p.streamTextContent!=='function')return null;
   reader=p.streamTextContent({includeMarkedContent:false,disableNormalization:false}).getReader();cancelled=false;
   const terms=[];let text='',complete=false,units=0;const perPage=()=>{
    const normalized=text.normalize('NFKC').toLowerCase().trim();text='';
    if(normalized.length<2)return true;
    // Keep bounded native segments without treating arbitrary model output
    // or very long fragments as a single verified term.
    const chunks=normalized.match(/.{1,96}(?:\s|$)|.{1,96}/gu)??[];
    for(const chunk of chunks){
     const term=chunk.trim();if(term.length<2)continue;
     if(term.length>96||terms.length>=80||budget<term.length)return false;
     terms.push(term);budget-=term.length;
    }
    return true;
   };
   try{
    while(true){
     alive();const {done,value}=await reader.read();alive();
     if(done){complete=perPage();break;}
     let exhausted=false;
     for(const item of value?.items??[]){
      if(typeof item.str!=='string')continue;
      if(item.str.length>6000||(units+=item.str.length)>6000){exhausted=true;break;}
      text+=(text?' ':'')+item.str;
      if(item.hasEOL&&!perPage()){exhausted=true;break;}
     }
     if(exhausted){limited=true;break;}
    }
   }finally{
    if(!cancelled){cancelled=true;try{Promise.resolve(reader.cancel()).catch(()=>{});}catch{}}
    try{reader.releaseLock();}catch{}
    reader=null;
   }
   visited++;
   if(!complete)limited=true;
   if(terms.length)pages.push({page,terms});
   if(budget<96){if(page<pageCount)limited=true;break;}
  }
  alive();
  return {packet:{sourceDigest,pageCount,pages},visited,limited};
 };
 if(signal?.aborted)return null;
 signal?.addEventListener('abort',stop,{once:true});
 // Scope changes are monitored even if the PDF worker stalls on getPage/read.
 timer=setTimeout(timedOut,deadline);pulse=setInterval(()=>{if(!keep())stop();},75);
 try{return await Promise.race([run().catch(()=>null),ended]);}
 finally{
  stopped=true;cleanup();clearTimeout(timer);clearInterval(pulse);
  signal?.removeEventListener('abort',stop);
 }
}

function approvedLocalPdfNavigation(sourceFile, documentNow, ready, go){
 const count=file=>sourceFile&&file===sourceFile&&ready()?documentNow()?.numPages??null:null;
 return {
  pdfApprovedSourceCount:count,
  async pdfVisitApprovedPage(file,page,expectedCount){
   const actualCount=count(file);
   if(!Number.isSafeInteger(actualCount)||actualCount!==expectedCount||!Number.isSafeInteger(page)||page<1||page>actualCount)return false;
   await go(page);return true;
  },
 };
}
export async function mountPdf(panel,{file,url,translate,minimize,tools}){
 const root=document.createElement('section');root.className='pdf-viewer';panel.append(root);
 const bar=document.createElement('div');bar.className='pdf-page-bar';(tools||root).prepend(bar);
 const button=(label)=>{const el=document.createElement('button');el.type='button';el.textContent=label;el.disabled=true;bar.append(el);return el;};
 const navButton=(label,icon)=>{const b=button(label);b.className='reader-page-step';b.setAttribute('aria-label',label);b.title=label;b.textContent=icon;return b;};
 const prev=navButton('上一頁','‹');
 const number=document.createElement('input');number.type='number';number.min='1';number.step='1';
 number.setAttribute('aria-label','PDF 頁碼');number.disabled=true;bar.append(number);
 const total=document.createElement('span');bar.append(total);
 const next=navButton('下一頁','›');
 const status=document.createElement('p');status.role='status';status.textContent='正在讀取 PDF…';root.append(status);
 const stage=document.createElement('div');stage.className='pdf-stage';stage.tabIndex=0;stage.setAttribute('role','region');stage.setAttribute('aria-label','PDF 頁面');root.append(stage);
 const rail=document.createElement('div');rail.className='pdf-rail';stage.append(rail);
 stage.addEventListener('click',event=>{if(event.target===stage||event.target===rail)minimize?.();});
 let zoom=panel.previewZoom??100, fit=panel.previewFit??false;
 let resetReaderSize=()=>{};
 function sizePage(){
  root.dataset.zoom=String(zoom);
  root.classList.toggle('pdf-custom-zoom',zoom!==100);
  resetReaderSize();
 }
 const observer=new ResizeObserver(sizePage);observer.observe(stage);
 panel.pdfSetZoom=(value,fitPage)=>{if(value!==zoom||!!fitPage!==fit)stopRegion();zoom=value;fit=!!fitPage;sizePage();};
 sizePage();
 let activeZh=false,focusViewOnly=false,port,frame,connectTimer,resultTimer,pendingPage=0,alive=false,problem='',startPage=1;
 const pagesZh=new Map();
 const chooser=translate?button('翻成中文'):null;
 const retry=translate?button('重試翻譯'):null;
 for(const x of [chooser,retry])if(x)x.className='reader-page-translation';
 if(retry)retry.hidden=true;
 const compare=document.createElement('label');
 compare.className='pdf-compare';compare.hidden=true;
 const range=document.createElement('input');
 range.type='range';range.min='0';range.max='100';range.step='1';range.value='100';range.disabled=true;
 range.setAttribute('aria-label','原文與中文草稿對照');
 const left=document.createElement('span');left.textContent='原文';
 const right=document.createElement('span');right.textContent='中文草稿';
 compare.append(left,range,right);
 if(translate)root.insertBefore(compare,stage);
 range.addEventListener('input',()=>{
  const value=Number(range.value);
  stage.dataset.compare=String(value<100);
  stage.style.setProperty('--pdf-compare-cut',100-value+'%');
  range.setAttribute('aria-valuetext',value===0?'全原文':value===100?'全中文草稿':'中文草稿 '+value+'%，其餘顯示原文');
 });
 range.dispatchEvent(new Event('input'));
 function markComparable(page){
  const paper=slots[page-1],source=frames.get(page),draft=pagesZh.get(page)?.img;
  // A decodable raster alone is not proof it aligns with the source viewport.
  // Permit integer rounding already allowed when mounting the same-page ROI raster.
  const aligned=!!(source?.ready&&draft?.parentNode===paper&&draft.complete&&draft.naturalWidth>0&&draft.naturalHeight>0
   &&Math.abs(draft.naturalWidth-draft.naturalHeight*source.base.width/source.base.height)<=2.5);
  if(paper)paper.toggleAttribute('data-compare-ready',aligned);
  return aligned;
 }
 const clearResultWait=()=>{clearTimeout(resultTimer);resultTimer=null;pendingPage=0;};
 const reset=()=>{clearTimeout(connectTimer);clearResultWait();port?.close();port=null;frame?.remove();frame=null;alive=false;};
 const updateSide=()=>{
  const showing=activeZh&&pagesZh.has(current);
  stage.dataset.translation=String(activeZh);
  root.classList.toggle('pdf-translated-reader',activeZh);
  if(showing)root.dataset.translatedPage=String(current);
  else delete root.dataset.translatedPage;
  if(!chooser){status.hidden=true;return;}
  compare.hidden=!activeZh;
  range.disabled=!markComparable(current);
  right.textContent=range.disabled?'暫不可對照':'中文草稿';
  compare.title=range.disabled?'此頁需同時取得尺寸相符的原頁與中文草稿，才能對照。':'';
  chooser.textContent=activeZh?'看原文':pagesZh.get(current)?.fromFocus?'顯示本頁中文':'翻成中文';chooser.setAttribute('aria-pressed',String(activeZh));
  retry.textContent=focusViewOnly?'翻整份':'重試翻譯';
  retry.hidden=!(activeZh&&(focusViewOnly||problem));retry.disabled=retry.hidden;
  status.hidden=!activeZh;
  if(!activeZh)return;
  if(focusViewOnly){status.textContent=showing?'顯示本頁既有中文草稿，沒有啟動全冊翻譯。':'這頁尚無中文草稿，顯示原文。';return;}
  const count=pagesZh.size,total=doc?.numPages??0;
  const warnings=[...pagesZh.entries()].filter(([,page])=>page.unfinished>0).sort(([a],[b])=>a-b);
  const warnedPages=warnings.map(([number,data])=>'第 '+number+' 頁（至少 '+data.unfinished+' 段）').join('、');
  const reported=warnedPages?' 翻譯引擎回報仍有英文：'+warnedPages+'。未列出的頁面不代表已驗證譯文。':'';
  status.textContent=problem
   ? problem+' 已收到 '+count+' / '+total+' 頁；未取得的頁面顯示原文。'+reported
   : count===total
    ? '中文草稿：已取得全冊 '+count+' 頁。'+(reported||' 沒有收到逐頁殘留英文標記，不能據此判定沒有漏翻。')+' 這次使用離線快捷翻譯，未連網查詞。'
    : '正在這台裝置準備全冊中文草稿：'+count+' / '+total+' 頁；未取得的頁面顯示原文。'+reported;
 };
 const failure=message=>{reset();problem=message;updateSide();};
 function requestNext(){
  if(!alive||pendingPage)return;
  for(let offset=0;offset<doc.numPages;offset++){
   const page=(startPage-1+offset)%doc.numPages+1;
   if(pagesZh.has(page))continue;
   const ownedPort=port;pendingPage=page;
   ownedPort.postMessage({type:'sop:page:v1',page});
   resultTimer=setTimeout(()=>{
    if(port!==ownedPort||pendingPage!==page)return;
    // Keep the same worker alive for a late response; retry is user-initiated.
    problem='還沒收到第 '+page+' 頁的翻譯預覽。';updateSide();
   },90000);
   return;
  }
 }
 function startBridge(){
  if(!translate||port||pagesZh.size===doc.numPages)return;
  if(translate.origin!==location.origin){failure('翻譯工具無法載入。');return;}
  problem='';startPage=current;updateSide();
  frame=document.createElement('iframe');
  frame.hidden=true;frame.title='離線 PDF 翻譯引擎';frame.referrerPolicy='no-referrer';
  const token=Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('');
  const channel=new MessageChannel(),ownedPort=channel.port1;port=ownedPort;
  let decoding=false;
  ownedPort.onmessage=async({data})=>{
   if(port!==ownedPort)return;
   if(!alive&&data?.type==='sop:ready:v1'&&data.nonce===token){alive=true;clearTimeout(connectTimer);requestNext();return;}
   if(!alive)return;
   if(data?.type==='sop:error:v1'){failure('翻譯工具無法產生預覽。');return;}
   if(data?.type!=='sop:preview:v1'||data.page!==pendingPage||!(data.blob instanceof Blob)||data.blob.type!=='image/png'||!data.blob.size)return;
   const page=pendingPage,paper=slots[page-1];
   if(!paper||pagesZh.has(page)||decoding)return;
   decoding=true;
   const img=document.createElement('img'),previewUrl=URL.createObjectURL(data.blob);
   img.className='pdf-page-translation-image';img.decoding='async';img.alt='第 '+page+' 頁繁體中文草稿';
   const unfinished=Number(String(data.note??'').match(/至少\s*(\d+)\s*段保留英文/u)?.[1]??0);
   img.src=previewUrl;
   try{await img.decode();}catch{
    URL.revokeObjectURL(previewUrl);
    if(port===ownedPort&&pendingPage===page)failure('第 '+page+' 頁的預覽圖無法顯示。');
    return;
   }finally{decoding=false;}
   if(port!==ownedPort||pendingPage!==page||disposed){URL.revokeObjectURL(previewUrl);return;}
   // Publish and count a page only after its actual pixels can be displayed.
   pagesZh.set(page,{img,previewUrl,unfinished});
   paper.append(img);paper.dataset.translationAvailable='true';markComparable(page);
   clearResultWait();problem='';updateSide();requestNext();
  };
  const ownedFrame=frame;
  frame.addEventListener('load',()=>{if(frame!==ownedFrame)return;ownedFrame.contentWindow.postMessage({type:'sop:open-pdf:v1',nonce:token,file:file.slice(0,file.size,'application/pdf'),page:startPage},translate.origin,[channel.port2]);},{once:true});
  // Only the fixed same-origin Pages bridge receives browser-local bytes.
  frame.src=translate.href;panel.append(frame);connectTimer=setTimeout(()=>failure('翻譯工具無法載入。'),45000);
 }
 if(chooser)chooser.onclick=()=>{stopRegion();activeZh=!activeZh;focusViewOnly=activeZh&&pagesZh.get(current)?.fromFocus===true;updateSide();if(activeZh&&!focusViewOnly)startBridge();};
 if(retry)retry.onclick=()=>{if(disposed||!activeZh||!(problem||focusViewOnly))return;focusViewOnly=false;reset();startBridge();};
 panel.pdfReleaseBridge=()=>{
  const paused=port&&pagesZh.size<doc.numPages;reset();
  if(paused){problem='全冊預覽已暫停，可從未收到的頁面繼續。';updateSide();}
 };
 let documentTask,doc,disposed=false,current=1,pendingFrame=null,jump=null,qualityTimer;
 panel.pdfCurrentPage=()=>!disposed&&doc?current:null;
 const slots=[],frames=new Map();
 Object.assign(panel,approvedLocalPdfNavigation(file,()=>doc,()=>!disposed&&!!doc&&slots.length===doc.numPages,go));
 const nativeProofs=new WeakSet();
 panel.pdfLocalSearchTerms=async(claimed,keep,signal)=>{
  const expectedPages=panel.pdfApprovedSourceCount?.(claimed);
  if(!file||claimed!==file||!expectedPages)return null;
  const result=await extractLocalPdfTerms({file,expectedPages,keep:()=>!disposed&&keep()&&
   panel.pdfApprovedSourceCount?.(claimed)===expectedPages,signal,
   load:data=>getDocument({data,isEvalSupported:false,useWasm:false})});
  if(result?.packet&&keep()&&!signal?.aborted)nativeProofs.add(result.packet);
  return result;
 };
 panel.pdfVerifyNativeSearchPacket=(claimed,packet)=>claimed===file&&nativeProofs.has(packet);
 let region=null;
 function stopRegion(){region?.abort();}
 panel.pdfEnterRegion=({page,selectPage,request,announce,changed,abort})=>{
  let paper=slots[page-1];
  if(region||page!==current||!paper||!frames.get(page)?.ready)return null;
  reset();activeZh=false;focusViewOnly=false;updateSide();
  stage.dataset.regionPicking='true';
  const token={abort};region=token;
  let drag=null,busy=false,tile=null;
  const sameGeometry=d=>{
   if(region!==token||current!==d.current||!d.paper.isConnected||!d.frame.ready||
      frames.get(d.page)!==d.frame||stage.scrollTop!==d.top||stage.scrollLeft!==d.left)return false;
   const r=d.paper.getBoundingClientRect();
   return r.x===d.rect.x&&r.y===d.rect.y&&r.width===d.rect.width&&r.height===d.rect.height;
  };
  const clear=()=>{drag?.box.remove();drag=null;};
  const undo=()=>{
   if(!tile)return;
   if(tile.existing){tile.image.classList.remove('pdf-existing-translation-mask');tile.image.style.removeProperty('clip-path');}
   else{tile.image.remove();URL.revokeObjectURL(tile.url);}
   tile=null;changed(false);
  };
  function positionBox(node,r){
   Object.assign(node.style,{left:r.x*100+'%',top:r.y*100+'%',width:r.w*100+'%',height:r.h*100+'%'});
  }
  function selection(d,e){
   const {x,y,width,height}=d.rect;
   const l=Math.min(d.x,e.clientX)-x,t=Math.min(d.y,e.clientY)-y;
   const w=Math.abs(d.x-e.clientX),h=Math.abs(d.y-e.clientY);
   if(l<0||t<0||l+w>width||t+h>height)return null;
   return {x:l/width,y:t/height,w:w/width,h:h/height};
  }
  function down(e){
   if(!e.isTrusted||!e.isPrimary||e.button!==0||busy)return;
   const hit=e.target.closest?.('.pdf-paper'),targetPage=Number(hit?.dataset.page),frame=frames.get(targetPage);
   if(!hit||!hit.isConnected||slots[targetPage-1]!==hit||!frame?.ready||frame.canvas!==e.target||frame.canvas.hidden)return;
   const rect=hit.getBoundingClientRect();if(rect.width<=0||rect.height<=0)return;
   clear();e.preventDefault();hit.setPointerCapture(e.pointerId);
   const box=document.createElement('div');box.className='sop-region-rubberband';box.setAttribute('aria-hidden','true');hit.append(box);
   drag={id:e.pointerId,rect,box,paper:hit,frame,page:targetPage,current,x:e.clientX,y:e.clientY,top:stage.scrollTop,left:stage.scrollLeft};
  }
  function move(e){
   if(!drag||e.pointerId!==drag.id)return;
   if(!sameGeometry(drag)){clear();return;}
   const r=selection(drag,e);if(r)positionBox(drag.box,r);
  }
  async function up(e){
   const d=drag;if(!d||e.pointerId!==d.id)return;clear();
   if(!sameGeometry(d))return;
   const r=selection(d,e);if(!r||r.w*d.rect.width<4||r.h*d.rect.height<4)return;
   if(!selectPage(d.page))return;
   page=d.page;paper=d.paper;
   if(current!==page){setCurrent(page);d.current=page;}
   const mask=(image,reused)=>{
    undo();
    const inset=[r.y,Math.max(0,1-r.x-r.w),Math.max(0,1-r.y-r.h),r.x].map(n=>100*n+'%').join(' ');
    image.style.clipPath='inset('+inset+')';
    image.classList.add('pdf-existing-translation-mask');
    tile={image,existing:true};changed(true);
    announce(reused?'框內顯示本頁既有中文草稿，未重新翻譯。草稿保留的原文也會照原樣顯示。':
     '已將本頁中文草稿原位套在框內，可撤銷；原檔未改動。'+(pagesZh.get(page).unfinished?'本頁仍有未完成片段。':''));
   };
   const existing=pagesZh.get(page);
   if(existing?.img.parentNode===paper&&existing.img.complete&&existing.img.naturalWidth>0){
    mask(existing.img,true);return;
   }
   busy=true;announce('正在本機準備所選整頁，原頁不變。');
   try{
    const result=await request();if(!sameGeometry(d))return;
    if(!result){announce('沒有取得所選整頁的譯圖，保留原頁。');return;}
    const img=document.createElement('img'),previewUrl=URL.createObjectURL(result.blob);
    img.className='pdf-page-translation-image';img.decoding='async';img.alt='第 '+page+' 頁繁體中文草稿';img.src=previewUrl;
    try{await img.decode();}catch{URL.revokeObjectURL(previewUrl);if(sameGeometry(d))announce('整頁譯圖無法顯示，保留原頁。');return;}
    if(!sameGeometry(d)){URL.revokeObjectURL(previewUrl);return;}
    const base=frames.get(page)?.base;
    if(!base||!img.naturalWidth||!img.naturalHeight||Math.abs(img.naturalWidth-img.naturalHeight*base.width/base.height)>2.5){
     URL.revokeObjectURL(previewUrl);announce('譯圖尺寸與所選原頁不符，保留原頁。');return;
    }
    pagesZh.set(page,{img,previewUrl,unfinished:result.incomplete?1:0,fromFocus:true});
    paper.append(img);paper.dataset.translationAvailable='true';updateSide();mask(img,false);
   }finally{busy=false;}
  }

  const cancel=e=>{if(drag?.id===e.pointerId)clear();};
  stage.addEventListener('pointerdown',down);stage.addEventListener('pointermove',move);stage.addEventListener('pointerup',up);
  stage.addEventListener('pointercancel',cancel);stage.addEventListener('lostpointercapture',cancel);
  return {undo(){undo();announce('已撤銷框選譯圖，現在顯示原頁。');},dispose(){
   region=null;delete stage.dataset.regionPicking;clear();undo();
   stage.removeEventListener('pointerdown',down);stage.removeEventListener('pointermove',move);stage.removeEventListener('pointerup',up);
   stage.removeEventListener('pointercancel',cancel);stage.removeEventListener('lostpointercapture',cancel);
  }};
 };

 function discard(frame){
   frame.canvas?.parentNode?.removeAttribute('data-compare-ready');
  frame.cancelled=true;frame.task?.cancel();frame.qualityTask?.cancel();frame.canvas?.remove();
 }
 panel.pdfCleanup=()=>{
  stopRegion();observer.disconnect();delete panel.pdfEnterRegion;delete panel.pdfSetZoom;delete panel.pdfCurrentPage;delete panel.pdfApprovedSourceCount;delete panel.pdfLocalSearchTerms;delete panel.pdfVerifyNativeSearchPacket;delete panel.pdfVisitApprovedPage;disposed=true;clearTimeout(qualityTimer);reset();
  if(pendingFrame!==null)cancelAnimationFrame(pendingFrame);
  for(const {previewUrl} of pagesZh.values())URL.revokeObjectURL(previewUrl);pagesZh.clear();
  for(const frame of frames.values())discard(frame);frames.clear();
  const quit=documentTask?.destroy();quit?.catch(()=>{});
 };
 function position(index,offset=0){
  const paper=slots[index-1];
  if(paper&&!rail.hidden&&stage.clientHeight){stage.scrollTop=paper.offsetTop+offset;}
 }
 function setCurrent(page){
  if(current!==page){current=page;delete root.dataset.renderedPage;}
  number.value=String(current);prev.disabled=current===1;next.disabled=current===doc.numPages;
  if(frames.get(current)?.ready)root.dataset.renderedPage=String(current);
  queueSharp();
 }
 function targetViewport(index,frame){
  const paper=slots[index-1],dpr=Math.min(2,devicePixelRatio||1);
  const width=dpr*Math.max(280,paper.clientWidth||720);
  return frame.page.getViewport({scale:Math.min(width/frame.base.width,3072/Math.max(frame.base.width,frame.base.height))});
 }
 function queueSharp(){
  clearTimeout(qualityTimer);
  if(disposed||rail.hidden||!stage.clientWidth)return;
  qualityTimer=setTimeout(async()=>{
   const index=current,frame=frames.get(index);
   if(disposed||rail.hidden||!frame?.ready||frame.qualityTask)return;
   const viewport=targetViewport(index,frame);
   if(Math.ceil(viewport.width)<=frame.canvas.width*1.16)return;
   const canvas=document.createElement('canvas');
   canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
   try {
    frame.qualityTask=frame.page.render({canvas,viewport});
    await frame.qualityTask.promise;
    if(disposed||frame.cancelled||frames.get(index)!==frame)return;
    frame.canvas.replaceWith(canvas);frame.canvas=canvas;
   }catch{
    // Keep the prior bitmap until a replacement completes successfully.
   }finally{
    frame.qualityTask=null;
    if(!disposed&&index===current&&targetViewport(index,frame).width>canvas.width*1.16)queueSharp();
   }
  },130);
 }
 function paint(index){
  if(frames.has(index))return frames.get(index).done;
  const paper=slots[index-1],frame={};frames.set(index,frame);
  frame.done=(async()=>{
   try {
    const p=await doc.getPage(index);
    if(disposed||frame.cancelled)return;
    const base=p.getViewport({scale:1});frame.base=base;frame.page=p;
    const visible=slots[current-1],oldTop=visible?.offsetTop;
    paper.style.aspectRatio=String(base.width/base.height);
    paper.style.setProperty('--sheet-ratio',String(base.width/base.height));
    if(!rail.hidden&&index<current&&Number.isFinite(oldTop)){
     stage.scrollTop+=visible.offsetTop-oldTop;jump=stage.scrollTop;
    }
    const v=targetViewport(index,frame);
    const canvas=document.createElement('canvas');frame.canvas=canvas;canvas.hidden=true;
    canvas.width=Math.ceil(v.width);canvas.height=Math.ceil(v.height);paper.append(canvas);
    frame.task=p.render({canvas,viewport:v});await frame.task.promise;
    if(disposed||frame.cancelled)return;
    frame.ready=true;canvas.hidden=false;markComparable(index);
    if(index===current){root.dataset.renderedPage=String(index);updateSide();queueSharp();}
   }catch(error){
    if(!disposed&&!frame.cancelled&&error.name!=='RenderingCancelledException'&&index===current){
     status.hidden=false;status.textContent='無法顯示這一頁。請嘗試其他頁。';
    }
   }
  })();
  return frame.done;
 }
 function paintNear(){
  const radius=zoom<=50?3:1;
  for(const [index,frame] of frames)if(Math.abs(index-current)>radius+1){discard(frame);frames.delete(index);}
  const selected=paint(current);
  for(let delta=1;delta<=radius;delta++)for(const index of [current+delta,current-delta])if(slots[index-1])paint(index);
  return selected;
 }
 function syncScroll(){
  if(!doc||disposed||rail.hidden||!stage.clientHeight)return;
  if(jump!==null&&Math.abs(stage.scrollTop-jump)<2){jump=null;return;}
  jump=null;
  const y=stage.scrollTop+Math.min(80,stage.clientHeight/4);
  let lo=0,hi=slots.length-1;
  if(stage.scrollTop>0&&stage.scrollHeight-stage.clientHeight-stage.scrollTop<2)lo=hi;
  while(lo<hi){
   const mid=Math.floor((lo+hi+1)/2);
   if(slots[mid].offsetTop<=y)lo=mid;else hi=mid-1;
  }
  if(current!==lo+1){setCurrent(lo+1);paintNear();if(activeZh)updateSide();}
 }
 stage.addEventListener('scroll',()=>{
  stopRegion();
  if(pendingFrame!==null||disposed)return;
  pendingFrame=requestAnimationFrame(()=>{pendingFrame=null;syncScroll();});
 },{passive:true});
 async function go(wanted){
  if(disposed||!doc)return;
  const page=Math.max(1,Math.min(doc.numPages,Math.trunc(Number(wanted)||current)));
  if(page!==current)stopRegion();
  setCurrent(page);updateSide();
  position(page);jump=stage.scrollTop;
  await paintNear();
 }
 try{
  const input=file?{data:new Uint8Array(await file.arrayBuffer())}:{url};
  if(disposed)return;
  documentTask=getDocument({...input,isEvalSupported:false,useWasm:false});
  doc=await documentTask.promise;
  if(disposed)return;
  const first=(await doc.getPage(1)).getViewport({scale:1});
  if(disposed)return;
  for(let i=1;i<=doc.numPages;i++){
   const paper=document.createElement('div');paper.className='pdf-paper';paper.dataset.page=String(i);
   paper.setAttribute('aria-label','第 '+i+' 頁');paper.style.aspectRatio=String(first.width/first.height);
   paper.style.setProperty('--sheet-ratio',String(first.width/first.height));
   rail.append(paper);slots.push(paper);
  }
  resetReaderSize=()=>{
   if(!stage.clientWidth||!stage.clientHeight||rail.hidden)return;
   const paper=slots[current-1],oldWidth=paper.clientWidth;
   const offset=stage.scrollTop-paper.offsetTop;
   const max=Math.max(100,stage.clientWidth-32);
   const width=Math.floor((fit?max:Math.min(max,960))*zoom/100);
   rail.style.setProperty('--paper-width',width+'px');
   rail.style.setProperty('--fit-height',Math.floor(Math.max(30,stage.clientHeight-28)*zoom/100)+'px');
   rail.classList.toggle('pdf-fit-sheets',fit);
   const newWidth=paper.clientWidth;
   if(oldWidth&&newWidth!==oldWidth){position(current,Math.max(0,offset)*newWidth/oldWidth);jump=stage.scrollTop;}
   queueSharp();
  };
  sizePage();
  number.max=String(doc.numPages);total.textContent=' / '+doc.numPages;number.disabled=false;if(chooser)chooser.disabled=false;
  prev.onclick=()=>go(current-1);next.onclick=()=>go(current+1);
  number.onchange=()=>go(number.value);number.onkeydown=(event)=>{if(event.key==='Enter')go(number.value);};
  await go(1);
 }catch{
  if(!disposed)status.textContent='無法在網頁內顯示這份 PDF（可能有密碼或已損毀）。';
 }
}
