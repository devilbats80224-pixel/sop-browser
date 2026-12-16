import {getDocument, GlobalWorkerOptions} from './pdf.min.mjs';

GlobalWorkerOptions.workerSrc=new URL('./pdf.worker.min.mjs',import.meta.url).href;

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
 const zh=document.createElement('img');zh.hidden=true;zh.alt='同頁繁體中文翻譯預覽';if(translate)stage.append(zh);
 stage.addEventListener('click',event=>{if(event.target===stage||event.target===rail)minimize?.();});
 let zoom=panel.previewZoom??100, fit=panel.previewFit??false;
 let resetReaderSize=()=>{};
 function sizePage(){
  root.dataset.zoom=String(zoom);
  root.classList.toggle('pdf-custom-zoom',zoom!==100);
  const w=zh.naturalWidth,h=zh.naturalHeight;
  if(w&&h&&stage.clientWidth&&stage.clientHeight&&zoom!==100){
   zh.style.width=Math.floor(Math.min(stage.clientWidth,stage.clientHeight*w/h)*zoom/100)+'px';
  }else zh.style.width='';
  resetReaderSize();
 }
 const observer=new ResizeObserver(sizePage);observer.observe(stage);
 zh.addEventListener('load',sizePage);
 panel.pdfSetZoom=(value,fitPage)=>{zoom=value;fit=!!fitPage;sizePage();};
 sizePage();
 let activeZh=false, port, frame, previewUrl, connectTimer, resultTimer, pendingPage=0, slowPage=0, shownPage=0, alive=false, translationNote='';
 const chooser=translate?button('翻成中文'):null;
 const retry=translate?button('重試翻譯'):null;
 for(const x of [chooser,retry])if(x)x.className='reader-page-translation';
 if(retry)retry.hidden=true;
 const clearResultWait=()=>{clearTimeout(resultTimer);resultTimer=null;pendingPage=0;slowPage=0;};
 const reset=()=>{clearTimeout(connectTimer);clearResultWait();port?.close();port=null;frame?.remove();frame=null;alive=false;};
 let originalTop=0,originalLeft=0;
 const updateSide=()=>{
  const showing=activeZh&&shownPage===current;
  if(showing!==rail.hidden){
   if(showing){originalTop=stage.scrollTop;originalLeft=stage.scrollLeft;}
   rail.hidden=showing;stage.dataset.translation=String(showing);
   if(showing){stage.scrollTop=0;stage.scrollLeft=0;}
   else{stage.scrollTop=originalTop;stage.scrollLeft=originalLeft;}
  }
  zh.hidden=!showing;
  if(chooser){
   chooser.textContent=activeZh?'看原文':'翻成中文';chooser.setAttribute('aria-pressed',String(activeZh));
   retry.hidden=!(activeZh&&slowPage===current&&shownPage!==current);retry.disabled=retry.hidden;
   if(activeZh&&shownPage===current){
    const unfinished=translationNote.match(/至少\s*(\d+)\s*段保留英文/u)?.[1];
    status.textContent=(unfinished?'中文草稿：本頁仍有至少 '+unfinished+' 段英文。':'中文預覽：圖中文字與維修步驟仍需核對原文。')+' 檔案庫快捷翻譯不連網查詞。';
    status.hidden=false;
   }else if(activeZh){
    status.textContent=retry.hidden?'正在這台裝置翻譯第 '+current+' 頁…':'還沒收到第 '+current+' 頁的翻譯預覽。原文仍可瀏覽，可繼續等待或重試。';
    status.hidden=false;
   }
   else status.hidden=true;
  }else status.hidden=true;
 };
 const failure=()=>{reset();activeZh=false;updateSide();status.hidden=false;status.textContent='翻譯工具無法載入。原文仍可瀏覽，也可再試。';};
 function requestPage(page){
  if(!alive||pendingPage===page)return;
  clearResultWait();
  const ownedPort=port;
  pendingPage=page;
  ownedPort.postMessage({type:'sop:page:v1',page});
  // Receiving ready acknowledges the channel, not a completed translation.
  // Give a reversible choice while allowing the current worker to finish.
  resultTimer=setTimeout(()=>{
   if(port!==ownedPort||pendingPage!==page||shownPage===page)return;
   slowPage=page;
   if(current===page)updateSide();
  },90000);
 }
 function startBridge(){
  if(!translate)return;
  if(shownPage===current){clearResultWait();return;}
  if(port){requestPage(current);return;}
  if(translate.origin!==location.origin){failure();return;}
  frame=document.createElement('iframe');
  frame.hidden=true;frame.title='離線 PDF 翻譯引擎';frame.referrerPolicy='no-referrer';
  const token=Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('');
  const channel=new MessageChannel(),ownedPort=channel.port1;port=ownedPort;
  ownedPort.onmessage=({data})=>{
   if(port!==ownedPort)return;
   if(!alive&&data?.type==='sop:ready:v1'&&data.nonce===token){alive=true;clearTimeout(connectTimer);requestPage(current);return;}
   if(!alive)return;
   if(data?.type==='sop:error:v1'){failure();return;}
   if(data?.type!=='sop:preview:v1'||data.page!==current||!(data.blob instanceof Blob)||data.blob.type!=='image/png')return;
   clearResultWait();
   if(previewUrl)URL.revokeObjectURL(previewUrl);
   previewUrl=URL.createObjectURL(data.blob);zh.src=previewUrl;shownPage=data.page;translationNote=String(data.note??'');
   root.dataset.translatedPage=String(shownPage);
   updateSide();
  };
  const ownedFrame=frame;
  frame.addEventListener('load',()=>{if(frame!==ownedFrame)return;ownedFrame.contentWindow.postMessage({type:'sop:open-pdf:v1',nonce:token,file:file.slice(0,file.size,'application/pdf'),page:current},translate.origin,[channel.port2]);},{once:true});
  // Only the fixed same-origin Pages bridge receives bytes. The route uses a
  // separate restrictive CSP, and the file never becomes a URL or form body.
  frame.src=translate.href;panel.append(frame);connectTimer=setTimeout(failure,45000);
 }
 if(chooser)chooser.onclick=()=>{activeZh=!activeZh;updateSide();if(activeZh)startBridge();};
 if(retry)retry.onclick=()=>{
  if(disposed||!activeZh||slowPage!==current||shownPage===current)return;
  reset();updateSide();startBridge();
 };
 panel.pdfReleaseBridge=reset;
 let documentTask,doc,disposed=false,current=1,pendingFrame=null,jump=null,qualityTimer;
 panel.pdfCurrentPage=()=>!disposed&&doc?current:null;
 const slots=[],frames=new Map();
 function discard(frame){
  frame.cancelled=true;frame.task?.cancel();frame.qualityTask?.cancel();frame.canvas?.remove();
 }
 panel.pdfCleanup=()=>{
  observer.disconnect();delete panel.pdfSetZoom;delete panel.pdfCurrentPage;disposed=true;clearTimeout(qualityTimer);reset();
  if(pendingFrame!==null)cancelAnimationFrame(pendingFrame);
  if(previewUrl)URL.revokeObjectURL(previewUrl);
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
    frame.ready=true;canvas.hidden=false;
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
  if(current!==lo+1){setCurrent(lo+1);paintNear();if(activeZh){updateSide();startBridge();}}
 }
 stage.addEventListener('scroll',()=>{
  if(pendingFrame!==null||disposed)return;
  pendingFrame=requestAnimationFrame(()=>{pendingFrame=null;syncScroll();});
 },{passive:true});
 async function go(wanted){
  if(disposed||!doc)return;
  const page=Math.max(1,Math.min(doc.numPages,Math.trunc(Number(wanted)||current)));
  setCurrent(page);updateSide();
  position(page);jump=stage.scrollTop;
  if(activeZh)startBridge();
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
