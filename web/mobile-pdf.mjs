import {getDocument, GlobalWorkerOptions} from './pdf.min.mjs';

GlobalWorkerOptions.workerSrc=new URL('./pdf.worker.min.mjs',import.meta.url).href;

export async function mountPdf(panel,{file,url}){
 const root=document.createElement('section');root.className='pdf-viewer';panel.append(root);
 const bar=document.createElement('div');bar.className='pdf-page-bar';root.append(bar);
 const button=(label)=>{const el=document.createElement('button');el.type='button';el.textContent=label;el.disabled=true;bar.append(el);return el;};
 const prev=button('上一頁');
 const number=document.createElement('input');number.type='number';number.min='1';number.step='1';
 number.setAttribute('aria-label','PDF 頁碼');number.disabled=true;bar.append(number);
 const total=document.createElement('span');bar.append(total);
 const next=button('下一頁');
 const status=document.createElement('p');status.role='status';status.textContent='正在讀取 PDF…';root.append(status);
 const canvas=document.createElement('canvas');root.append(canvas);
 let documentTask,rendering,disposed=false,epoch=0,current=1;
 panel.pdfCleanup=()=>{disposed=true;epoch++;rendering?.cancel();const quit=documentTask?.destroy();quit?.catch(()=>{});};
 try{
  const input=file?{data:new Uint8Array(await file.arrayBuffer())}:{url};
  if(disposed)return;
  documentTask=getDocument({...input,isEvalSupported:false,useWasm:false});
  const doc=await documentTask.promise;
  if(disposed)return;
  number.max=String(doc.numPages);total.textContent=' / '+doc.numPages;number.disabled=false;
  async function go(wanted){
   if(disposed)return;
   const pageNo=Math.max(1,Math.min(doc.numPages,Math.trunc(Number(wanted)||current)));
   current=pageNo;number.value=String(pageNo);
   prev.disabled=pageNo===1;next.disabled=pageNo===doc.numPages;
   delete root.dataset.renderedPage;
   const token=++epoch;
   status.hidden=false;status.textContent='正在顯示第 '+pageNo+' 頁…';canvas.hidden=true;
   rendering?.cancel();
   try{
    const p=await doc.getPage(pageNo);
    if(disposed||token!==epoch)return;
    const base=p.getViewport({scale:1});
    const px=Math.min(2,devicePixelRatio||1)*Math.max(280,root.clientWidth||360);
    const v=p.getViewport({scale:Math.min(px/base.width,2000/Math.max(base.width,base.height))});
    canvas.width=Math.ceil(v.width);canvas.height=Math.ceil(v.height);
    rendering=p.render({canvas,viewport:v});
    await rendering.promise;
    if(disposed||token!==epoch)return;
    root.dataset.renderedPage=String(pageNo);canvas.hidden=false;status.hidden=true;
   }catch(error){
    if(!disposed&&token===epoch&&error.name!=='RenderingCancelledException')status.textContent='無法顯示這一頁。請嘗試其他頁。';
   }
  }
  prev.onclick=()=>go(current-1);next.onclick=()=>go(current+1);
  number.onchange=()=>go(number.value);number.onkeydown=(event)=>{if(event.key==='Enter')go(number.value);};
  await go(1);
 }catch{
  if(!disposed)status.textContent='無法在網頁內顯示這份 PDF（可能有密碼或已損毀）。';
 }
}
