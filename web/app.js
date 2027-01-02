'use strict';
const scriptBase=document.currentScript.src;
const $=id=>document.getElementById(id);
const make=(tag,cn,str)=>{const n=document.createElement(tag);if(cn)n.className=cn;if(str!==undefined)n.textContent=str;return n;};
const staticPages=document.documentElement.dataset.staticPages==='true';
const privateLan=document.documentElement.dataset.privateLan==='true';
const shareLabel='目前瀏覽：電腦已分享的資料夾';
const workspace=$('workspace-bar');
if(staticPages&&workspace){
 workspace.hidden=false;
 document.body.classList.add('with-workspace');
 let translator;
 const setWorkspace=(active)=>{
  document.body.dataset.workspace=active;
  $('workspace-sop').setAttribute('aria-pressed',String(active==='sop'));
  $('workspace-translate').setAttribute('aria-pressed',String(active==='translation'));
  const area=$('translation-workspace');area.hidden=active!=='translation';
  if(active==='translation'){closeRegion();for(const {panel} of state.open.values()){panel.pdfReleaseBridge?.();panel.officeInvalidateSelection?.();}}
  if(active==='translation'&&!translator){
   translator=make('iframe','translation-app');
   translator.title='翻譯翻譯完整工作區';
   translator.referrerPolicy='no-referrer';
   translator.src=new URL('../offline-manual-translator/',scriptBase).href;
   area.append(translator);
  }
 };
 $('workspace-sop').onclick=()=>setWorkspace('sop');
 $('workspace-translate').onclick=()=>setWorkspace('translation');
 $('reader-workspace-translate').hidden=false;
 $('reader-workspace-translate').onclick=()=>setWorkspace('translation');
}

const state={docs:[],byId:new Map(),open:new Map(),localFiles:new Map(),localHints:new Map(),stamps:new Map(),folders:[],selectedFolder:"",expanded:new Set(),collapsedGroups:new Set(),root:null,chosen:null,chosenRootName:null,picked:false,active:null,mode:'all',kind:''};
const read=k=>{try {const v=JSON.parse(localStorage.getItem('sop-'+k)||'[]');return Array.isArray(v)?v:[];} catch{return [];}};
const save=(k,rows)=>{try{localStorage.setItem('sop-'+k,JSON.stringify(rows));}catch{}refreshSopStorage();};
// The translator shares this origin. Only these SOP keys may be cleared here.
const sopStorageLabels=Object.freeze({recent:'開啟紀錄',favorites:'我的收藏'});
const hasSopStorageKey=key=>Object.hasOwn(sopStorageLabels,key);
let requestedSopClear=null;
const clearChoice=()=> $('sop-storage').querySelector('[name="sop-clear"]:checked:not(:disabled)');
function updateClearAction(){for(const el of $('sop-storage').querySelectorAll('[name="sop-clear"]:disabled'))el.checked=false;$('sop-storage-clear').disabled=!clearChoice();}
function byteLabel(bytes){return bytes>=1048576?(bytes/1048576).toFixed(2)+' MB':bytes>=1024?(bytes/1024).toFixed(1)+' KB':bytes+' B';}
function refreshStorageSummary(){
 let bytes=0,known=true;
 try{
  for(const k of ['sop-recent','sop-favorites','sop-manual-path-v1','sop-folder-label-v1','sop-mobile-location-v1']){
   const value=localStorage.getItem(k);if(value!==null)bytes+=new TextEncoder().encode(k+value).length;
  }
  if(rememberedFolder?.path)bytes+=new TextEncoder().encode(rememberedFolder.path).length;
 }catch{known=false;}
 const openFiles=new Set([...state.open.values()].map(item=>item.localSourceFile).filter(Boolean));
 const fileBytes=[...openFiles].reduce((n,file)=>n+file.size,0);
 $('sop-storage-summary').textContent='本機儲存 '+(known?'約 '+byteLabel(bytes):'未知')+
  (rememberedFolder?.revision?'（另有資料夾儲存中繼資料，大小未知）':'')+' · 預覽持久快取 0 B · 已開啟 '+state.open.size+' 份'+
  (openFiles.size?'，原檔共 '+byteLabel(fileBytes):'')+'（非記憶體 RAM 用量）';
}
function refreshSopStorage(){
 refreshStorageSummary();
 for(const el of $('sop-storage').querySelectorAll('[data-storage-amount]')){
  const key=el.dataset.storageAmount;
  if(!hasSopStorageKey(key))continue;
  const control=$('sop-storage').querySelector('[data-storage-clear="'+key+'"]');
  try{
   const raw=localStorage.getItem('sop-'+key);
   el.textContent=read(key).length+' 筆 · 約 '+byteLabel(raw===null?0:new TextEncoder().encode('sop-'+key+raw).length);
   control.disabled=raw===null;
  }catch{el.textContent='無法讀取';control.disabled=true;}
 }
 refreshFolderClear();updateClearAction();
}
function finishSopStoragePrompt({restoreFocus=false}={}){
 const key=requestedSopClear?.key;
 requestedSopClear=null;$('sop-storage-confirm').hidden=true;
 if(restoreFocus&&key)$('sop-storage').querySelector('[data-storage-clear="'+key+'"]')?.focus();
}
$('sop-storage').addEventListener('toggle',()=>{
 if($('sop-storage').open){refreshSopStorage();presentRememberedFolder();}
 else{finishSopStoragePrompt();cancelForgetBinding();}
});
addEventListener('storage',event=>{
 if(event.key===null||event.key.startsWith('sop-')){if(activeManualPath&&activeManualPath!==fallbackPath())activeManualPath=null;if(activeMobileLocation&&activeMobileLocation!==mobileLocationRaw())activeMobileLocation=null;refreshSopStorage();presentFolderPath();}
});
for(const radio of $('sop-storage').querySelectorAll('[data-storage-clear]'))radio.onchange=()=>{finishSopStoragePrompt();updateClearAction();};
$('sop-storage-clear').onclick=()=>{
  const key=clearChoice()?.dataset.storageClear;
  if(key==='folder'){beginForgetBinding();return;}
  if(!hasSopStorageKey(key))return;
  let raw;try{raw=localStorage.getItem('sop-'+key);}catch{$('sop-storage-result').textContent='瀏覽器未允許讀取。';return;}
  if(raw===null){refreshSopStorage();return;}
  requestedSopClear={key,raw};$('sop-storage-result').textContent='';
  $('sop-storage-warning').textContent=key==='recent'
   ?'只清除最近開啟紀錄，不會清除收藏。'
   :'只移除收藏捷徑，不會清除最近開啟紀錄。';
  $('sop-storage-warning').textContent+='不會刪原始檔、取消資料夾選取或動到翻譯資料。清除後無法復原。';
  const entries=$('sop-storage-entries');entries.replaceChildren();entries.hidden=false;
  let ids=null;
  try{const value=JSON.parse(raw);if(Array.isArray(value)&&value.every(x=>typeof x==='string'))ids=value;}catch{}
  $('sop-storage-affected').textContent=ids?'將清除 '+ids.length+' 筆。':'此清單資料無法解析，清除只會移除此項。';
  if(ids){
   for(const id of ids.slice(0,8)){
    const item=state.byId.get(id);
    entries.append(make('li','',item?.name||'文件不在目前資料夾，無法顯示名稱'));
   }
   if(ids.length>8)entries.append(make('li','', '另外 '+(ids.length-8)+' 筆。'));
  }
  entries.hidden=!entries.childElementCount;
  $('sop-storage-apply').textContent='確認清除'+sopStorageLabels[key];
  $('sop-storage-confirm').hidden=false;
  $('sop-storage-cancel').focus();
};
$('sop-storage-cancel').onclick=()=>finishSopStoragePrompt({restoreFocus:true});
$('sop-storage-apply').onclick=async()=>{
 const key=requestedSopClear?.key;if(key==='folder'){await confirmForgetBinding();return;}if(!hasSopStorageKey(key))return;
 let result;
 try{
  if(localStorage.getItem('sop-'+key)!==requestedSopClear.raw)result='清單已更新，尚未清除，請重新查看確認。';
  else{localStorage.removeItem('sop-'+key);result='已清除'+sopStorageLabels[key]+'。';render();}
 }catch{result='瀏覽器未允許清除，請稍後再試。';}
 $('sop-storage-result').textContent=result;
 finishSopStoragePrompt();for(const el of $('sop-storage').querySelectorAll('[name="sop-clear"]'))el.checked=false;refreshSopStorage();
 $('sop-storage').querySelector('summary').focus({preventScroll:true});
};
const suffix={pdf:'PDF',docx:'WORD',pptx:'PPT',xlsx:'XLS'};
const heading={all:'全部手冊',favorites:'我的收藏',recent:'最近開啟'};
let regionSession=null;
function closeRegion({restoreFocus=false}={}){
 const s=regionSession;
 if(!s)return;
 regionSession=null;clearTimeout(s.timer);s.pending?.resolve(null);s.cleanup?.();s.port?.close();s.frame?.remove();
 $('reader-region').removeAttribute('data-same-paper');$('region-undo').hidden=true;
 $('reader-region').hidden=true;$('frames').inert=false;
 if(restoreFocus&&state.active===s.entry.id){
  const target=s.button.getClientRects().length?s.button:$('reader-overflow').querySelector('summary');
  target?.focus({preventScroll:true});
 }
}
function openRegion(entry,file,panel,button){
 const page=panel.pdfCurrentPage?.();
 if(!staticPages||!file||state.active!==entry.id||!Number.isSafeInteger(page)||page<1)return;
 const endpoint=new URL('../offline-manual-translator/sop-full.html',scriptBase);
 if(endpoint.origin!==location.origin||endpoint.pathname!=='/offline-manual-translator/sop-full.html')return;
 endpoint.searchParams.set('sopPageFocus','1');
 openSamePaperRegion(entry,file,panel,button,page,endpoint);
}
function openSamePaperRegion(entry,file,panel,button,page,endpoint){
 if(regionSession?.panel===panel){closeRegion({restoreFocus:true});return;}
 closeRegion();
 const frame=make('iframe','region-tool');frame.title='離線框選翻譯';frame.referrerPolicy='no-referrer';frame.hidden=true;
 const id=Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('');
 const dialog=$('reader-region'),progress=$('region-progress'),undo=$('region-undo');
 const s={id,entry,file,page,button,panel,frame,endpoint,sent:false,pending:null};
 const announce=message=>{if(regionSession===s){progress.hidden=false;progress.textContent=message;}};
 const finish=result=>{
  if(regionSession!==s||!s.pending)return;
  clearTimeout(s.timer);s.port?.close();s.frame.remove();s.sent=false;
  const pending=s.pending;s.pending=null;pending.resolve(result);
 };
 const request=()=>{
  if(regionSession!==s||s.pending)return Promise.resolve(null);
  s.id=Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('');
  return new Promise(resolve=>{
   s.pending={resolve};
   s.timer=setTimeout(()=>finish(null),90000);
   frame.src=endpoint.href;$('region-frame').replaceChildren(frame);
  });
 };
 regionSession=s;s.finish=finish;s.announce=announce;
 const selectPage=next=>{
  if(regionSession!==s||s.pending||state.active!==entry.id||state.localFiles.get(entry.id)!==file||
     !Number.isSafeInteger(next)||next<1)return false;
  s.page=next;return true;
 };
 const controls=panel.pdfEnterRegion?.({page,selectPage,request,announce,changed:hasTile=>{undo.hidden=!hasTile;},abort:()=>closeRegion()});
 if(!controls){closeRegion();return;}
 s.cleanup=controls.dispose;undo.onclick=controls.undo;
 dialog.dataset.samePaper='';dialog.hidden=false;announce('在原頁拖曳框住要翻譯的文字。');
}
const ownsPageFocus=s=>regionSession===s&&state.active===s.entry.id&&
 state.localFiles.get(s.entry.id)===s.file&&s.panel.pdfCurrentPage?.()===s.page;
window.addEventListener('message',e=>{
 const s=regionSession,d=e.data;
 if(!s||!s.pending||s.sent||!s.frame.isConnected||e.source!==s.frame.contentWindow||e.origin!==s.endpoint.origin||
  !ownsPageFocus(s)||!d||typeof d!=='object'||Object.keys(d).sort().join()!=='nonce,pageFocus,type'||
  d.pageFocus!=='whole-page-focus:v1'||d.type!=='sop:full-ready:v1'||!(/^[a-f0-9]{32}$/u.test(d.nonce??'')))return;
 const channel=new MessageChannel(),id=s.id,port=channel.port1;s.port=port;s.sent=true;
 port.onmessage=({data})=>{
  if(!ownsPageFocus(s)||s.port!==port||!s.pending||data?.id!==id)return;
  if(data.type==='sop:full-error:v1'){s.finish(null);return;}
  if(data.type!=='sop:page-focus:v1'||data.page!==s.page)return;
  const steps={reading:'正在讀取所選整頁',text:'正在翻譯所選整頁',figures:'正在核對所選頁的圖文',render:'正在排版所選整頁'};
  if(Object.hasOwn(steps,data.phase)){s.announce(steps[data.phase]+'，原頁不變。');return;}
  if(data.phase==='unavailable'){s.finish(null);return;}
  if(data.phase!=='preview')return;
  const {blob,incomplete}=data;
  s.finish(blob instanceof Blob&&blob.type==='image/png'&&blob.size>0&&
   typeof incomplete==='boolean'?{blob,incomplete}:null);
 };
 const file=s.file.type==='application/pdf'?s.file:new File([s.file],s.file.name,{type:'application/pdf'});
 s.frame.contentWindow.postMessage({type:'sop:full-open:v1',mode:'page-focus',nonce:d.nonce,id,file,page:s.page},s.endpoint.origin,[channel.port2]);
});
$('region-back').onclick=()=>closeRegion({restoreFocus:true});
function signal(s){$('summary').textContent=s}
const byName=(a,b)=>a.localeCompare(b,'zh-Hant',{numeric:true});
function parentPaths(path){const arr=path.split('/');return arr.slice(0,-1).map((_,i)=>arr.slice(0,i+1).join('/'));}
function rawFolderSet(docs,folders){
 return [...new Set([...folders,...docs.flatMap(x=>parentPaths(x.path))])].filter(Boolean).sort(byName);
}
function selectFolder(path){
 approvedSearchEpoch++;
 state.selectedFolder=path;state.mode='all';
 if(path){state.expanded.add(path);for(const p of parentPaths(path))state.expanded.add(p);}
 categories();render();
}
function categories(){
 const all=state.folders;
 if(state.selectedFolder&&!all.includes(state.selectedFolder))state.selectedFolder='';
 const parents=new Map();
 const counts=new Map();
 for(const d of state.docs)for(const p of parentPaths(d.path))counts.set(p,(counts.get(p)||0)+1);
 for(const path of all){
  const parts=path.split('/'),key=parts.slice(0,-1).join('/');
  if(!parents.has(key))parents.set(key,[]);
  parents.get(key).push([path,parts.at(-1)]);
 }
 const order=(parents.get('')||[]).sort((a,b)=>byName(a[1],b[1]));
 const nav=$('folder-tree');nav.replaceChildren();
 const root=make('button','side-btn folder-btn'+(!state.selectedFolder?' active':''),'全部資料夾');
 root.type='button';root.setAttribute('aria-current',!state.selectedFolder?'true':'false');root.onclick=()=>selectFolder('');nav.append(root);
 const mobile=$('folder-select');mobile.replaceChildren(new Option('全部資料夾',''));
 function put(items,group,depth){
  for(const [path,label] of items){
   const options=parents.get(path)||[];
   const isOpen=state.expanded.has(path);
   const item=make('li','folder-node');
   const row=make('div','folder-row');
   const toggle=make('button','tree-toggle',options.length?(isOpen?'⌄':'›'):'');
   toggle.type='button';toggle.disabled=!options.length;
   toggle.setAttribute('aria-label',(isOpen?'收合 ':'展開 ')+label);toggle.setAttribute('aria-expanded',String(isOpen));
   if(options.length)toggle.onclick=()=>{if(isOpen)state.expanded.delete(path);else state.expanded.add(path);categories();};
   const btn=make('button','side-btn folder-btn'+(path===state.selectedFolder?' active':''));
   btn.type='button';btn.setAttribute('aria-label',label);btn.title=path;btn.dataset.path=path;btn.setAttribute('aria-current',path===state.selectedFolder?'true':'false');
   btn.append(make('span','folder-name',label),make('small','',counts.get(path)||0));
   btn.onclick=()=>selectFolder(path);
   row.append(toggle,btn);item.append(row);group.append(item);
   if(options.length&&isOpen){const ul=make('ul','folder-branch');item.append(ul);put(options,ul,depth+1);}
  }
 }
 const group=make('ul','folder-root');nav.append(group);put(order,group,0);
 for(const path of all)mobile.append(new Option(path.replaceAll('/',' › '),path));
 mobile.value=state.selectedFolder;
}
// Search only indexed labels, not file contents. Folders and formats still scope results.
const searchLabels=new WeakMap();
const normalized=value=>String(value??'').normalize('NFKC').toLowerCase();
const compact=value=>value.replace(/[^\p{L}\p{N}]/gu,'');
const searchAliases=[
 [/\b(?:amat|applied[\s_-]*materials)\b|應用材料/u,['amat','applied materials','應用材料']],
 [/\b(?:lam|lam[\s_-]*research)\b|科林研發/u,['lam','lam research','科林研發']],
 [/\b(?:tel|tokyo[\s_-]*electron)\b|東京威力科創/u,['tel','tokyo electron','東京威力科創']],
 [/\bchambers?\b|腔室|腔體/u,['chamber','腔室','腔體']],
 [/\b(?:degas|degassing)\b|除氣|脫氣/u,['degas','除氣','脫氣']],
 [/\b(?:pm|preventive[\s_-]+maintenance)\b|預防性?保養|定期保養/u,['pm','preventive maintenance','預防保養','預防性保養','定期保養']],
 [/\bclean(?:ing)?\b|清潔|清洗/u,['cleaning','清潔','清洗']],
 [/\bwafer(?:s)?\b|晶圓/u,['wafer','晶圓']],
];
const chineseSearchTerms=[...new Set(searchAliases.flatMap(([,aliases])=>aliases).filter(value=>/^\p{Script=Han}+$/u.test(value)))].sort((a,b)=>b.length-a.length);
function splitChineseSearch(word){
 if(!/^\p{Script=Han}+$/u.test(word))return [];
 const parts=[];let rest=word;
 while(rest){
  const term=chineseSearchTerms.find(value=>rest.startsWith(value));
  if(!term)return [];
  parts.push(term);rest=rest.slice(term.length);
 }
 return parts.length>1?parts:[];
}
function labelsFor(row){
 if(searchLabels.has(row))return searchLabels.get(row);
 const labels=[row.name,...row.path.split('/'),row.kind].map(normalized);
 for(const [pattern,aliases] of searchAliases)if(labels.some(label=>pattern.test(label)))labels.push(...aliases);
 const forms=[...new Set(labels.flatMap(label=>[label,compact(label)]).filter(Boolean))];
 searchLabels.set(row,forms);return forms;
}
// Only order already-matching rows in All view. Pin/favorite/recent order stays explicit.
function orderExactSku(rows, rawQuery) {
 const sku=normalized(rawQuery).trim();
 if(!/^[a-z]{2,12}\d[a-z0-9]{1,28}(?:-[a-z0-9]{1,16}){0,6}$/u.test(sku))return rows;
 const token=/(?:^|[^a-z0-9_-])([a-z]{2,12}\d[a-z0-9]{1,28}(?:-[a-z0-9]{1,16}){0,6})(?=$|[^a-z0-9_-])/gu;
 const hit=row=>[row.name,...row.path.split('/')].map(normalized)
  .some(label=>[...label.matchAll(token)].some(m=>m[1]===sku));
 const exact=[],other=[];
 for(const row of rows)(hit(row)?exact:other).push(row);
 return exact.concat(other);
}

// The reviewed local-pack importer is intentionally not wired yet. The
// browser exposes no message handler, global setter, or automatic OCR here.
// This is called only after an explicit approval/import action. No raw PDF
// text/OCR is indexed by searching. activate handles trusted local byte and PDF
// metadata; only approved search terms (not body text or source paths) remain.
function approvedBodyIndex({current, inScope, digest:readDigest}) {
 const approvals=new WeakMap(), pending=new WeakMap(), anchors=new WeakMap();
 const fold=v=>String(v??"").normalize("NFKC").toLowerCase().trim();
 const validPageCount=n=>Number.isSafeInteger(n)&&n>=1;
 async function activate(id, packet, keepEpoch=()=>true, trustedNativeProof) {
  const active=current(id);
  const file=active?.file, pageCount=active?.pageCount;
  if(!(file instanceof Blob)||file.size<1||!validPageCount(pageCount)||
     packet?.pageCount!==pageCount||!/^[a-f0-9]{64}$/u.test(packet?.sourceDigest??"")||
     !Array.isArray(packet?.pages)||packet.pages.length<1||packet.pages.length>pageCount||!keepEpoch())return false;
  const prepared=new Map();
  for(const row of packet.pages){
   if(!Number.isSafeInteger(row?.page)||row.page<1||row.page>pageCount||prepared.has(row.page)||
      !Array.isArray(row.terms)||row.terms.length<1)return false;
   const terms=new Set();
   for(const word of row.terms){
    if(typeof word!=="string"||!word.length)return false;
    const norm=fold(word);
    if(!norm.length)return false;
    terms.add(norm);
   }
   prepared.set(row.page,[...terms]);
  }
  const expected=packet.sourceDigest, generation={};
  pending.set(file,generation);
  let digest;
  try{digest=trustedNativeProof?.(file,packet)===true?expected:await readDigest(file,keepEpoch);}catch{return false;}
  const live=current(id);
  if(digest!==expected||pending.get(file)!==generation||live?.file!==file||live?.pageCount!==pageCount||!keepEpoch())return false;
  approvals.set(file,{id,pageCount,pages:[...prepared].sort(([a],[b])=>a-b)});
  return true;
 }
 function hit(id, rawQuery){
  const active=current(id),file=active?.file, record=approvals.get(file);
  if(record?.id!==id||active?.pageCount!==record.pageCount||!inScope(id))return null;
  const q=fold(rawQuery);
  if(!q.length)return null;
  const tokens=q.split(/\s+/u);
  const page=record.pages.find(([_n,terms])=>tokens.every(key=>terms.some(term=>term.includes(key))))?.[0];
  if(!page)return null;
  const anchor=Object.freeze({id,page});
  anchors.set(anchor,{file,record});
  return anchor;
 }
 function confirm(anchor){
  const m=anchors.get(anchor), live=m&&inScope(anchor.id)&&current(anchor.id);
  return live?.file===m?.file&&m?.record===approvals.get(m?.file)&&validPageCount(live?.pageCount)&&
    anchor.page<=live.pageCount?anchor.page:null;
 }
 function revoke(file){pending.delete(file);approvals.delete(file);}
 return {activate,hit,confirm,revoke,has:(file,id)=>approvals.get(file)?.id===id};
}

let approvedSearchEpoch=0, approvedHitAnchors=new WeakMap(),previewProofEpoch=0;
const currentApprovedInput=id=>{
 const file=state.picked?state.localFiles.get(id):null;
 const pageCount=state.open.get(id)?.panel.pdfApprovedSourceCount?.(file);
 return file&&Number.isSafeInteger(pageCount)?{file,pageCount}:null;
};
// A previously verified immutable File may be opened again in this session.
// Once bytes are rebound to another File object, a fresh proof is required.
const approvedFileProofs=new WeakMap();
function approvedCurrent(id){
 const file=state.picked?state.localFiles.get(id):null;
 const live=currentApprovedInput(id);
 if(live)return live;
 const prior=file&&approvedFileProofs.get(file);
 return prior?.id===id?{file,pageCount:prior.pageCount}:null;
}
function inApprovedSearchScope(id){
 const row=state.byId.get(id);
 return !!(row&&state.picked&&state.mode==='all'&&row.kind==='pdf'&&
  (!state.kind||state.kind==='pdf')&&(!state.selectedFolder||row.path.startsWith(state.selectedFolder+'/')));
}
const approvedLocalTerms=approvedBodyIndex({current:approvedCurrent,inScope:inApprovedSearchScope,digest:(file,keep)=>SopLocal.digest(file,keep)});
const activateApprovedLocalTerms=async(row,packet,keep=()=>true,trustedNativeProof)=>{
 const live=currentApprovedInput(row.id),epoch=approvedSearchEpoch;
 if(!live||!inApprovedSearchScope(row.id))return false;
 const valid=await approvedLocalTerms.activate(row.id,packet,()=>keep()&&epoch===approvedSearchEpoch&&inApprovedSearchScope(row.id),trustedNativeProof);
 if(valid)approvedFileProofs.set(live.file,{id:row.id,pageCount:live.pageCount});
 return valid;
};
const approvedLocalBodyAnchor=row=>approvedHitAnchors.get(row)??null;

function visibleDocs(){
 const folder=state.selectedFolder;
 const rawQuery=$('query').value;
 approvedHitAnchors=new WeakMap();
 const tokens=normalized(rawQuery).trim().split(/\s+/u).filter(Boolean).map(word=>[word,compact(word),splitChineseSearch(word)]);
 const subset=state.mode==='all'?null:read(state.mode);
 let docs=state.docs.filter(r=>(!folder||r.path.startsWith(folder+'/'))&&
  (!state.kind||(state.kind==='text'?SopLocal.isText(r.kind):r.kind===state.kind))&&
  (!subset||subset.includes(r.id))&&(!tokens.length||tokens.every(([word,joined,parts])=>{
   const labels=labelsFor(r);
   const has=term=>labels.some(label=>label.includes(term));
   return has(word)||(joined&&has(joined))||(parts.length&&parts.every(has));
  })||(!subset&&state.picked&&r.kind==='pdf'&&(()=>{
   const anchor=approvedLocalTerms.hit(r.id,rawQuery);
   if(anchor)approvedHitAnchors.set(r,anchor);
   return !!anchor;
  })())));
 if(subset)docs=docs.sort((a,b)=>subset.indexOf(a.id)-subset.indexOf(b.id));
 return subset?docs:orderExactSku(docs,rawQuery);
}
function toggle(id){
 const rows=read('favorites');save('favorites',rows.includes(id)?rows.filter(x=>x!==id):[id,...rows]);render();
}
function renderFolderScope(folder){
 const trail=$('scope-path');trail.replaceChildren();trail.hidden=!folder&&!state.root&&!state.chosenRootName;
 if(trail.hidden)return;
 const segments=folder?folder.split('/'):[];
 const parents=['',...segments.map((_,i)=>segments.slice(0,i+1).join('/'))];
 for(const [i,path] of parents.entries()){
  if(i)trail.append(make('span','scope-divider','›'));
  const caption=path?segments[i-1]:(state.root?.name||state.chosenRootName||'全部資料夾');
  if(path===folder){const here=make('span','scope-current',caption);here.setAttribute('aria-current','location');trail.append(here);}
  else {const b=make('button','scope-up',caption);b.type='button';b.onclick=()=>selectFolder(path);trail.append(b);}
 }
}
function fileCard(row,favs){
 const card=make('article','card'+(state.active===row.id?' viewing':''));card.dataset.card=row.id;
 const b=make('button','open');b.type='button';b.setAttribute('aria-label','預覽 '+row.name);
 const txt=make('span','card-text');txt.append(make('strong','',row.name),make('small','',row.path.split('/').slice(0,-1).join('  ›  ')||'根資料夾'));
 if(row.preview&&row.preview!=='ready')txt.append(make('small','preview-unavailable','僅列名 · 無法預覽'));
 b.append(make('span','badge '+row.kind,suffix[row.kind]||row.kind.toUpperCase()),txt,make('span','arrow','›'));
 const approved=approvedLocalBodyAnchor(row),query=$('query').value;
 if(approved){
  txt.append(make('small','approved-body-hit','已核對內文 · 第 '+approved.page+' 頁'));
  b.setAttribute('aria-label','預覽 '+row.name+' 第 '+approved.page+' 頁（已核對內文）');
 }
 b.onclick=()=>openSourceEntry(row,{anchor:approved,query});
 const star=make('button','star',favs.has(row.id)?'★':'☆');star.type='button';star.setAttribute('aria-label',(favs.has(row.id)?'取消收藏 ':'收藏 ')+row.name);star.setAttribute('aria-pressed',favs.has(row.id));star.onclick=()=>toggle(row.id);
 card.append(b,star);return card;
}
function renderFileGroups(out,rows,folder,searching,favs){
 const root={path:folder,rows:[],children:new Map()};
 for(const row of rows){
  const relative=folder?row.path.slice(folder.length+1):row.path;
  const dirs=relative.split('/').slice(0,-1);
  let current=root;
  for(const label of dirs){
   if(!current.children.has(label)){
    const path=current.path?current.path+'/'+label:label;
    current.children.set(label,{path,label,count:0,rows:[],children:new Map()});
   }
   current=current.children.get(label);current.count++;
  }
  current.rows.push(row);
 }
 function append(target,group){
  for(const row of group.rows)target.append(fileCard(row,favs));
  for(const child of [...group.children.values()].sort((a,b)=>byName(a.label,b.label))){
   const details=make('details','file-group');details.dataset.folder=child.path;
   details.open=searching||!state.collapsedGroups.has(child.path);
   details.ontoggle=()=>{
    if(searching||!details.isConnected)return;
    if(details.open)state.collapsedGroups.delete(child.path);else state.collapsedGroups.add(child.path);
   };
   const title=make('summary','file-group-title');
   title.append(make('span','',child.label),make('small','',child.count+' 份'));
   const list=make('div','file-group-items');
   details.append(title,list);target.append(details);append(list,child);
  }
 }
 append(out,root);return root.children.size;
}
function render(){
 const folder=state.mode==='all'?state.selectedFolder:'';
 const searching=Boolean($('query').value.trim());
 $('list-title').textContent=folder?folder.split('/').at(-1):heading[state.mode];
 $('quick').querySelectorAll('button').forEach(n=>n.classList.toggle('active',n.dataset.mode===state.mode));
 const out=$('items'),show=visibleDocs(),favs=new Set(read('favorites'));out.replaceChildren();
 renderFolderScope(folder);
 if(!show.length){
  signal('0 / '+state.docs.length+' 份');
  const empty=make('div','empty');
  if(staticPages&&!state.picked)empty.append(make('strong','','尚未選擇資料夾'),make('p','','點「選擇本機資料夾」，文件只在此瀏覽器讀取，不會上傳。'));
  else empty.append(make('strong','',state.mode==='favorites'?'還沒有符合的收藏':'找不到符合的手冊'),make('p','','試試較短的關鍵字，或清除篩選。'));
  out.append(empty);return;
 }
 const groups=state.mode==='all'?renderFileGroups(out,show,folder,searching,favs):0;
 if(state.mode!=='all')for(const row of show)out.append(fileCard(row,favs));
 signal((folder?(searching?'搜尋到 ':'此分類 ')+show.length:show.length+' / '+state.docs.length)+' 份'+(groups?' · '+groups+' 個子分類':''));
}
let requestCounter=0, scanning=false, needsLoad=false;
async function collectLocal(source,progress,active){
 const entries=source.root?SopLocal.walk(source.root):source.chosen||[];
 let checked=0;
 const docs=new Map(),files=new Map(),stamps=new Map(),folders=new Set();
 for await(const {path,file,directory} of entries){
  if(!active())return null;
  if(directory){folders.add(path);continue;}
  const kind=file.name.split('.').at(-1).toLowerCase();
  const stamp=path+'|'+file.size+'|'+file.lastModified;
  const preview=SopLocal.previewStatus(file,kind);
  const known=preview==='ready'?source.stamps.get(stamp):null;
  const hash=known?null:await SopLocal.digest(preview==='ready'?file:new Blob([path]),active);
  if(!active()||(!known&&hash===null))return null;
  const id=known||(preview==='ready'?kind:'meta')+'-'+hash;
  stamps.set(stamp,id);progress(++checked);
  if(docs.has(id))continue;
  const before=source.localHints.get(id), parts=path.split('/').slice(0,-1);
  const [v='未分類',model='未指定機型',topic='其他']=parts;
  docs.set(id,{id,kind,path,name:before?.name||file.name.replace(/\.[^.]+$/,''),filename:file.name,preview,
    vendor:v,model,topic,sources:before?.sources||[],size:file.size,modified:file.lastModified});
  if(preview==='ready')files.set(id,file);
 }
 return {docs:[...docs.values()].sort((a,b)=>byName(a.path,b.path)),folders:[...folders],files,stamps};
}
async function load(){
 if(scanning||pendingFolderSelection)return;
 const n=++requestCounter;scanning=true;
 try{
  let docs,folders;
  if(state.picked){
   const source={root:state.root,chosen:state.chosen,stamps:state.stamps,localHints:state.localHints,binding:activeFolderBinding};
   const active=()=>n===requestCounter&&source.binding===activeFolderBinding;
   if(source.binding&&!await checkActiveFolderBinding(source.binding))return;
   if(!active())return;
   const selectedScan=$('picker-status').dataset.scanning==='true';
   const result=await collectLocal(source,checked=>{
    if(selectedScan&&active()&&(checked===1||checked%10===0))pickerStatus('正在讀取本機文件：已檢查 '+checked+' 份…',true);
   },active);
   if(!result||!active())return;
   if(source.binding&&(!await checkActiveFolderBinding(source.binding)||!active()))return;
   ({docs,folders}=result);state.localFiles=result.files;state.stamps=result.stamps;
   if(selectedScan)pickerStatus(docs.length?(docs.some(d=>d.preview!=='ready')?'已找到 '+docs.length+' 份本機文件（含僅列名的檔案）。':'已讀取 '+docs.length+' 份本機文件。'):'沒有找到可預覽的檔案。支援 PDF、DOCX、PPTX、XLSX 和純文字。');
   presentFolderLocation(docs,selectedScan);
  }else if(staticPages){
   docs=[];folders=[];
  }else{
   const resp=await fetch('/api/library',{cache:'no-store'});
   if(!resp.ok)throw Error('無法讀取資料夾');
   ({documents:docs,folders=[]}=await resp.json());
   state.localHints=new Map(docs.map(d=>[d.id,d]));
  }
  if(n!==requestCounter)return;
  const prior=JSON.stringify([state.docs,state.folders]);
  state.docs=docs;state.folders=rawFolderSet(docs,folders);state.byId=new Map(state.docs.map(d=>[d.id,d]));
  if(prior!==JSON.stringify([state.docs,state.folders])||!$('items').childElementCount){categories();render();}
 }catch(err){
  if(n===requestCounter){
   if(activeFolderBinding){markRememberedFolderError(err);return;}
   const message=err.name==='NotAllowedError'?'需重新授權這個資料夾。':err.message;
   signal(message);if(state.picked)pickerStatus(message);
  }
 }
 finally{scanning=false;if(needsLoad){needsLoad=false;load();}}
}
function canStartInCurrentFolder(){
 return state.picked&&state.root?.kind==='directory'&&typeof state.root.entries==='function'&&typeof state.root.isSameEntry==='function'&&typeof window.showDirectoryPicker==='function';
}
function presentFolderLocation(documents=null,selectedScan=false){
 const name=state.root?.name||state.chosenRootName;
 const canStart=canStartInCurrentFolder();
 $('pick-folder').textContent=canStart?'從目前資料夾重新選取':privateLan?'選這台裝置的資料夾':'選擇本機資料夾';
 $('refresh').hidden=state.picked?!state.root:staticPages;
 const help=$('folder-location-help');help.hidden=!state.picked;
 $('picker-help').hidden=!appleMobile||privateLan||state.picked;
 if(!state.picked)return;
 $('folder-state').textContent=(name?'目前本機根資料夾：'+name:'目前選取的本機文件')+' · 只在瀏覽器本機讀取（唯讀）'+(state.root?'，自動檢查變更。':'；有變更時可重選。');
 if(appleMobile&&!state.root){
  help.textContent='手機網頁無法取得完整路徑；可記住檔案 App 的所在位置。';
  if(name){
   $('folder-state').textContent=name+' · '+(Array.isArray(documents)?documents.length+' 份'+(documents.some(d=>d.preview!=='ready')?'（含僅列名）':''):'掃描中');
   if(selectedScan&&Array.isArray(documents)&&documents.length>0)$('picker-status').hidden=true;
  }
  return;
 }
 help.textContent='資料夾下的相對位置不是完整磁碟路徑。可在設定貼上完整路徑，複製後在 Finder 或檔案總管定位。'+(canStart?'「從目前資料夾重新選取」會嘗試在這個根資料夾開啟系統選取視窗。':'這個選取方式無法指定系統選取視窗的起始資料夾；仍可手動選取。');
}
function switchFolder(dir,files,{binding=null,rootName=null}={}){
 previewProofEpoch++;activeFolderBinding=binding;if(pendingFolderSelection!==dir)pendingFolderSelection=null;
 activeManualPath=null;activeMobileLocation=null;state.root=dir;state.chosen=files;state.chosenRootName=dir?null:rootName;state.picked=true;resetMobileLocationEditor();presentFolderLocation();state.stamps=new Map();requestCounter++;needsLoad=scanning;
 if($('sop-storage').open)refreshSopStorage();
 presentRememberedFolder();
 if(privateLan)$('restore-share').hidden=false;
 state.mode='all';state.kind='';state.selectedFolder='';state.expanded.clear();state.collapsedGroups.clear();$('query').value='';
 for(const b of $('formats').children)b.classList.toggle('selected',b.dataset.kind==='');
 for(const id of [...state.open.keys()])closeTab(id);
 state.docs=[];state.folders=[];state.byId.clear();state.localFiles.clear();categories();render();
 signal('正在掃描選取資料夾…');pickerStatus('正在讀取本機文件…',true);load();
}
// The entire validated logical source is retained. Materialize more DOM only
// when its real viewport has room or the reader explicitly requests it. The
// sentinel remains accessible until every source item has been rendered; no
// fixed row/line/character cutoff or hidden "partial complete" state.
function appendReadingItems(host,items,append,scroller,total=items.length){
 if(!total)return;
 const next=make('button','outline reading-more');next.type='button';
 next.setAttribute('aria-label','載入後續內容');host.append(next);
 const iterator=items[Symbol.iterator]();let at=0,observer=null,scheduled=false,retired=false,pending=null;
 const update=()=>{next.textContent=`載入後續內容（${at} / ${total}）`;};
 function retire(){retired=true;observer?.disconnect();scroller.readingDisposers?.delete(retire);}
 (scroller.readingDisposers??=new Set()).add(retire);
 function fill(){
  scheduled=false;
  if(retired||!next.isConnected||!scroller.isConnected||scroller.getBoundingClientRect().height<=0)return;
  // Every activation advances one actual item. Continue only while the
  // following sentinel remains in the measured visible reader, regardless
  // of document type, text length, zoom, or device dimensions.
  try{
   do{
    pending??=iterator.next();if(pending.done)throw Error('來源項目數量不一致');
    append(pending.value,at);at++;pending=null;
   }while(at<total&&next.getBoundingClientRect().top<scroller.getBoundingClientRect().bottom);
   if(at===total){retire();next.remove();}
   else{update();if(next.dataset.readingFailed){delete next.dataset.readingFailed;observer?.observe(next);}}
  }catch{
   // A real browser resource/DOM error is explicit; retain the current
   // item and already rendered content. Do not automatically retry forever.
   observer?.disconnect();next.dataset.readingFailed='true';
   next.textContent=`目前無法載入後續內容（已顯示 ${at} / ${total}），按此重試；原檔未變更。`;
  }
 }
 function schedule(){if(retired||scheduled||at===total)return;scheduled=true;requestAnimationFrame(fill);}
 next.onclick=schedule;update();
 if(typeof IntersectionObserver==='function'){
  observer=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting))schedule();},{root:scroller});
  observer.observe(next);
 }
 // The initial item is available after its sheet is actually mounted.
 schedule();
 return next;
}
function createReadingTable(host,rows){
 const wrap=make('div','grid-box'),table=make('table','data-table'),body=make('tbody');
 const n=rows.reduce((max,row)=>Math.max(max,row.length),0);
 if(!n){host.append(make('p','notice','未找到可顯示的文字或資料。'));return ()=>{};}
 table.setAttribute('aria-colcount',String(n));table.append(body);wrap.append(table);host.append(wrap);
 return row=>{
  const tr=make('tr');
  // Coalesce source-empty runs into real table spans. The DOM's colSpan
  // representability determines splitting (e.g. XLSX's XFD column), not
  // any guessed number of displayed columns. Nonempty cells keep the exact
  // logical column location and editable/selectable source text.
  for(let i=0;i<n;){
   const start=i,value=row[i]||'';
   if(value){const td=make('td','',value);td.setAttribute('aria-colindex',String(i+1));tr.append(td);i++;continue;}
   while(i<row.length&&!row[i])i++;if(i>=row.length)i=n;
   for(let at=start;at<i;){const td=make('td');td.colSpan=i-at;td.setAttribute('aria-colindex',String(at+1));tr.append(td);at+=td.colSpan;}
  }
  body.append(tr);
 };
}
function renderTable(host,rows,scroller){
 const append=createReadingTable(host,rows);
 const nextHolder=make('div','reading-next');host.append(nextHolder);
 appendReadingItems(nextHolder,rows,append,scroller);
}
function renderWordReading(content,nextHolder,blocks,scroller){
 // A single ordered iterator covers both paragraphs and actual table rows;
 // there cannot be a later paragraph displayed ahead of unrendered rows.
 function* units(){for(const b of blocks){
  if(b.type==='table'){
   yield {table:b.rows};for(const row of b.rows)yield {row};
  }else yield {paragraph:b};
 }}
 const total=blocks.reduce((n,b)=>n+1+(b.type==='table'?b.rows.length:0),0);
 let appendRow;
 appendReadingItems(nextHolder,units(),unit=>{
  if(unit.table){appendRow=createReadingTable(content,unit.table);return;}
  if(unit.row){appendRow(unit.row);return;}
  const b=unit.paragraph,p=make('p','paragraph');
  if(Array.isArray(b.runs)&&b.runs.every(r=>typeof r.text==='string')&&b.runs.map(r=>r.text).join('')===b.text){
   for(const r of b.runs)p.append(r.bold?make('strong','',r.text):document.createTextNode(r.text));
  }else p.textContent=b.text;
  content.append(p);
 },scroller,total);
}
function renderSlideReading(content,nextHolder,slides,scroller){
 function* units(){for(const slide of slides){yield {number:slide.number};for(const line of slide.lines)yield {line};}}
 const total=slides.reduce((n,s)=>n+1+s.lines.length,0);let current;
 appendReadingItems(nextHolder,units(),unit=>{
  if(Object.hasOwn(unit,'number')){current=make('article','slide');current.append(make('small','eyebrow','投影片 '+unit.number));content.append(current);}
  else current.append(make('p','paragraph',unit.line));
 },scroller,total);
}
// Office previews use rendered text runs, never PDF coordinates or network fallback.
// Cross-run reuse requires explicit source/Chinese alignment, never character-proportional guesses.
const officeAlignedTerms=Object.freeze({
 'cotton swab':[['cotton','swab'],['棉花','棒']],
 'recovery time':[['recovery','time'],['恢復','時間']],
});
const officeLocalTerms=Object.freeze({
 'recovery time':'恢復時間','interval':'間隔','vacuum chamber':'真空腔室',
 'degas heater':'除氣加熱器','wafer':'晶圓','chamber':'腔室','mirawipe':'高纖無塵布',
 'lint-free wipe':'無塵布','deionized water':'去離子水',
});
// Preserve ordered, repeated technical literals rather than comparing only digits.
function officeProtectedLiterals(text){
 const word=String.raw`[\p{Script=Latin}ΩΩ]+(?:[⁰¹²³⁴⁵⁶⁷⁸⁹]|\^[-−]?\p{Nd}+)?`;
 const compound=String.raw`${word}(?:[^\S\r\n]*[·⋅×/⁄*][^\S\r\n]*${word})*`;
 const multi=String.raw`(?:cubic|square)[^\S\r\n]+(?:feet|meters?|metres?|inch(?:es)?|centimeters?|centimetres?)(?:[^\S\r\n]+per[^\S\r\n]+(?:second|minute|hour)s?)?|(?:degrees?[^\S\r\n]+(?:Celsius|Fahrenheit)|(?:pounds?|gallons?|liters?|litres?|revolutions?)[^\S\r\n]+per[^\S\r\n]+(?:square[^\S\r\n]+inch|second|min(?:ute)?|hour)s?)`;
 const unit=String.raw`(?:°[^\S\r\n]*[CFK]|[℃℉K%‰‱％]|(?:${multi})(?!\p{L})|${compound}|奈米|微米|毫米|公分|毫秒|分鐘|小時|秒|攝氏|華氏)`;
 const num=String.raw`[-+−±]?(?:\p{Nd}+(?:[.,．，]\p{Nd}+)*|[.．]\p{Nd}+)(?:[eE][-+−]?\p{Nd}+)?`;
 const compare=String.raw`(?:<=|>=|!=|==|[<>=≤≥≦≧≠≈≃∼~＜＞＝±])`;
 // Larger prose scopes are conservatively held if an ambiguous Latin suffix changes.
 const literal=new RegExp(String.raw`${compare}|(?:\b(?:no more than|no less than|at most|at least|less than|greater than|not above|not below)\b)(?=[^\S\r\n]*${num})|${num}(?:[^\S\r\n]*${unit})?`,'giu');
 return Array.from(text.matchAll(literal),([v])=>v);
}
async function translateOfficeSelection(source){
 const key=source.trim().toLowerCase();
 if(Object.hasOwn(officeAlignedTerms,key))return source.replace(source.trim(),officeAlignedTerms[key][1].join(''));
 if(Object.hasOwn(officeLocalTerms,key))return source.replace(source.trim(),officeLocalTerms[key]);
 if(!globalThis.Translator?.availability||!globalThis.Translator?.create)return null;
 const options={sourceLanguage:'en',targetLanguage:'zh-Hant'};
 if(await Translator.availability(options)!=='available')return null;
 const engine=await Translator.create(options);
 try{
  const output=await engine.translate(source);
  const values=x=>JSON.stringify(officeProtectedLiterals(x));
  return typeof output==='string'&&output.length<=8192&&/[\p{Script=Han}]/u.test(output)&&values(output)===values(source)?output:null;
 }finally{engine.destroy();}
}
function armOfficeSelection(panel,body,actions){
 const button=make('button','outline office-selection-action','翻譯選取文字');
 const undo=make('button','outline office-selection-action','復原翻譯');
 const progress=make('p','notice office-selection-status','');
 progress.setAttribute('role','status');progress.hidden=true;
 button.type=undo.type='button';undo.hidden=true;
 actions.append(button,undo);panel.append(progress);panel.classList.add('has-office-selection');
 let changes=[],pending=null,saved=null,epoch=0;
 panel.officeCaptureSelection=()=>{const s=getSelection();saved=s.rangeCount===1&&!s.isCollapsed&&body.contains(s.getRangeAt(0).startContainer)?s.getRangeAt(0).cloneRange():null;};
 const pane=body.parentElement;
 const status=message=>{progress.hidden=false;progress.textContent=message;};
 const visibleGroup=()=>changes.findLastIndex(group=>group.every(x=>body.contains(x.result)));
 const updateUndo=()=>{undo.hidden=visibleGroup()<0;};
 panel.officeInvalidateSelection=()=>{
  epoch++;pending=null;saved=null;button.disabled=false;
  progress.hidden=true;progress.textContent='';updateUndo();
 };
 undo.onclick=()=>{
  if(pending||panel.hidden||!panel.isConnected)return;
  const index=visibleGroup();
  if(index<0){updateUndo();return;}
  const [change]=changes.splice(index,1);
  for(const {result,original} of change){
   const parent=result.parentNode;result.replaceWith(document.createTextNode(original));parent.normalize();
  }
  updateUndo();status('已復原選取文字。');
 };
 button.addEventListener('pointerdown',event=>event.preventDefault());
 button.onclick=async()=>{
  if(pending||panel.hidden||!panel.isConnected)return;
  const selection=getSelection();
  const r=selection.rangeCount===1&&!selection.isCollapsed?selection.getRangeAt(0):saved;
  saved=null;
  if(!r||r.collapsed){status('請先選取預覽中的英文，再按「翻譯選取文字」。');return;}
  const first=r.startContainer,last=r.endContainer;
  const enclosing=n=>n.parentElement?.closest('.literal-text,.paragraph,.data-table td');
  const block=enclosing(first);
  if(first.nodeType!==Node.TEXT_NODE||last.nodeType!==Node.TEXT_NODE||!block||!body.contains(block)||enclosing(last)!==block){
   status('請一次選同一段文字或同一個儲存格中的一段英文。');return;
  }
  const walker=document.createTreeWalker(block,NodeFilter.SHOW_TEXT);
  const ranges=[];let inside=false;
  while(walker.nextNode()){
   const n=walker.currentNode;
   if(n===first)inside=true;
   if(!inside)continue;
   if(enclosing(n)!==block||n.parentElement.closest('.office-inline-translation'))break;
   const begin=n===first?r.startOffset:0,end=n===last?r.endOffset:n.length;
   if(begin<end)ranges.push({node:n,begin,end,original:n.data.slice(begin,end),snapshot:n.data});
   if(n===last)break;
  }
  if(!ranges.length||walker.currentNode!==last){status('請選取未翻譯的同一段英文。');return;}
  const source=ranges.map(x=>x.original).join('');
  if(!/[a-z]/i.test(source)||source.length>1200){status('請選取 1,200 字元內的英文。');return;}
  const currentEpoch=epoch,token={};pending=token;button.disabled=true;status('正在本機翻譯選取文字…');
  const owns=()=>pending===token&&epoch===currentEpoch&&panel.isConnected&&!panel.hidden&&body.contains(block);
  try{
   const keys=source.trim().toLowerCase().replace(/\s+/g,' ');
   const aligned=Object.hasOwn(officeAlignedTerms,keys)?officeAlignedTerms[keys]:null;
   let values;
   if(ranges.length===1)values=[await translateOfficeSelection(source)];
   else if(aligned&&ranges.length===aligned[0].length&&ranges.every((x,i)=>x.original.trim().toLowerCase()===aligned[0][i])){
    values=aligned[1].map((v,i)=>(i===0?source.match(/^\s*/)[0]:'')+v+(i===ranges.length-1?source.match(/\s*$/)[0]:''));
   }
   if(!owns()||ranges.some(x=>!block.contains(x.node)||x.node.data!==x.snapshot))return;
   if(!values?.every(Boolean)){status('找不到可保留格式的本機譯文，或譯文未保留數值、單位及比較符號。已保留原文，沒有傳出文件。');return;}
   const top=pane.scrollTop,left=pane.scrollLeft;
   const group=ranges.map(({node,begin,end,original},i)=>{
    const rc=document.createRange();rc.setStart(node,begin);rc.setEnd(node,end);rc.deleteContents();
    const result=make('span','office-inline-translation',values[i]);rc.insertNode(result);return {result,original};
   });
   selection.removeAllRanges();
   pane.scrollTop=top;pane.scrollLeft=left;
   changes.push(group);if(changes.length>100)changes.shift();updateUndo();status('已在預覽原位換成中文；原檔沒有更動。');
  }catch{if(owns())status('本機翻譯未完成，已保留原文，沒有傳出文件。');}
  finally{if(pending===token){pending=null;button.disabled=false;}}
 };
}
function notice(block,label){block.append(make('p','notice',label));}
const officeCoverageLabels=Object.freeze({
 'word-graphics':'可能省略原稿的圖片與媒體',
 'slide-graphics':'不重現投影片內的圖片或內嵌圖表',
 'shared-string':'個別儲存格的索引文字未載入',
 'invalid-cell':'個別儲存格位置不符合原始文件格式',
});
function showOfficeCoverage(body,result,subject='這份檔案'){
 const facts=Array.isArray(result.coverage)?[...new Set(result.coverage)].map(k=>
  Object.hasOwn(officeCoverageLabels,k)?officeCoverageLabels[k]:null).filter(Boolean):[];
 if(!result.limited&&!facts.length)return;
 const message=make('p','notice office-coverage',`部分預覽：${subject}${facts.length?'（'+facts.join('；')+'）':'有內容未顯示'}。完整內容請從原資料夾開啟原檔。`);
 body.append(message);
}
function safeHttps(u){try{const x=new URL(u);return x.protocol==='https:'&&!x.username&&!x.password;}catch{return false;}}
async function makePanel(entry,panel,preparedText=null){
 const id=encodeURIComponent(entry.id);
 const actions=panel.previewTools;
 for(const u of (entry.sources||[]).slice(0,1).filter(safeHttps)){
  const a=make('a','source','公開來源 ↗');a.href=u;a.target='_blank';a.rel='noreferrer noopener';actions.append(a);
 }
 if(entry.preview&&entry.preview!=='ready'){
  const reason={'text-limit':'舊版預覽狀態，請重新掃描目前檔案。','size-limit':'舊版預覽狀態，請重新掃描目前檔案。',empty:'檔案是空的，沒有內容可預覽。'}[entry.preview];
  notice(panel,reason||'此格式目前不能在網頁內預覽；原檔未變更。');
  return;
 }
 const file=state.localFiles.get(entry.id);
 if(entry.kind==='pdf'){
  let url='/api/pdf/'+id;
  if(state.picked){
   if(!file){notice(panel,'原檔已移除，請重新選取資料夾。');return;}
   if(!(await file.slice(0,5).text()).startsWith('%PDF-')){notice(panel,'不是有效的 PDF');return;}
   if(!panel.isConnected)return;
   url=URL.createObjectURL(new Blob([file],{type:'application/pdf'}));panel.dataset.blob=url;
  }
  const a=make('a','source','另開 PDF ↗');a.href=url;a.target='_blank';a.rel='noopener';actions.append(a);
  const canTranslate=staticPages&&!!file;
  if(canTranslate){
   const region=make('button','outline reader-region-action','框選翻譯');region.type='button';region.onclick=()=>openRegion(entry,file,panel,region);actions.append(region);
  }
  try{
   const {mountPdf}=await import(new URL('./mobile-pdf.mjs',scriptBase));
   if(panel.isConnected)await mountPdf(panel,{file,url,sourceDigest:file&&entry.id==='pdf-'+SopLocal.currentDigest(file)?SopLocal.currentDigest(file):null,tools:actions,minimize:minimizePreview,translate:canTranslate?new URL('../offline-manual-translator/sop-pdf.html',scriptBase):null});
   if(file&&panel.isConnected&&panel.pdfApprovedSourceCount?.(file))mountLocalSearch(entry,file,panel,actions);
  }catch{if(panel.isConnected)notice(panel,'PDF 預覽元件無法載入。請重新整理後再試。');}
  return;
 }
 if(state.picked&&SopLocal.isAdvanced(entry.kind)){
  if(!file){notice(panel,'原檔已移除，請重新掃描。');return;}
  const frame=make('iframe','advanced-office-reader document-reader');
  frame.title='本機 Office 版面預覽';frame.setAttribute('sandbox','allow-scripts allow-same-origin');
  frame.src=new URL('./office-runtime/engine.html?v=6e75be507a39570a',scriptBase);
  let live=true,started=false;const origin=location.origin;
  let pendingZoom;
  panel.pdfSetZoom=(zoom,fit)=>{pendingZoom={type:'sop-office-zoom',zoom,fit};if(started&&frame.contentWindow)frame.contentWindow.postMessage(pendingZoom,origin);};
  const message=async e=>{
   if(!live||!panel.isConnected||e.source!==frame.contentWindow||e.origin!==origin)return;
   if(e.data?.type==='sop-office-ready'&&!started){
    started=true;
    try{const source=file.slice(0,file.size,file.type);if(live&&panel.isConnected)frame.contentWindow.postMessage({type:'sop-office-open',kind:entry.kind,source},origin);}
    catch{if(live){frame.remove();notice(panel,'無法讀取目前原檔。');}}
   }else if(e.data?.type==='sop-office-result'&&e.data.ok&&pendingZoom)frame.contentWindow.postMessage(pendingZoom,origin);
  };
  window.addEventListener('message',message);panel.officeCleanup=()=>{live=false;window.removeEventListener('message',message);frame.remove();};
  panel.append(frame);return;
 }
 const sheet=make('div','office-sheet document-reader');panel.append(sheet);const body=make('div','office-content');sheet.append(body);
 panel.officeCleanup=()=>{for(const dispose of sheet.readingDisposers||[])dispose();};
 sheet.onclick=event=>{if(event.target===sheet)minimizePreview();};notice(body,'讀取同一份原檔…');
 if(SopLocal.isText(entry.kind)){
  async function loadText(legacy=false){
   try{
    let x;
    if(state.picked){if(!file)throw Error('原檔已移除，請重新掃描。');if(!legacy&&preparedText?.file===file){const result=preparedText;preparedText=null;if(result.error)throw result.error;x=result.value;}else x=await SopLocal.text(file,legacy);}
    else{
     let response;
     try{response=await fetch('/api/preview/'+id+(legacy?'?encoding=big5':''));}
     catch{throw Error('連不到電腦分享，可能是連線中斷或分享已關閉。');}
     if(response.status===401||response.status===403)throw Error('電腦分享拒絕存取，請重新登入或確認閱讀權限。');
     if(response.status===503)throw Error('電腦目前讀不到共享資料夾，請確認分享或掛載仍開著。');
     try{x=await response.json();}catch{throw Error('電腦回傳的預覽資料不完整。');}
     if(!response.ok)throw Object.assign(Error(x.error||'無法開啟文件'),{big5:x.big5});
    }
    body.replaceChildren();panel.officeInvalidateSelection?.();
    if(x.encoding==='big5')notice(body,'以 Big5／CP950 顯示原文');
    body.append(make('pre','literal-text',x.text));
    if(!panel.officeSelection){armOfficeSelection(panel,body,actions);panel.officeSelection=true;}
   }catch(e){
    body.replaceChildren();notice(body,e.message);
    if(e.big5&&!legacy){
     const retry=make('button','outline','以 Big5／CP950 重新讀取');retry.type='button';
     retry.onclick=()=>{retry.disabled=true;loadText(true);};body.append(retry);
    }
   }
  }
  await loadText();return;
 }

 try{
  let x;
  if(state.picked){if(!file)throw Error('原檔已移除，請重新掃描。');x=await SopLocal.office(file,entry.kind);}
  else {
   let resp;
   try{resp=await fetch('/api/preview/'+id);}
   catch{
    body.replaceChildren();
    notice(body,'連不到電腦分享，可能是連線中斷或分享已關閉。');
    const retry=make('button','outline','重試這份文件');retry.type='button';
    retry.onclick=()=>{if(!panel.isConnected)return;closeTab(entry.id);openSourceEntry(entry);};
    body.append(retry);return;
   }
   if(resp.status===401||resp.status===403)throw Error('電腦分享拒絕存取，請重新登入或確認閱讀權限。');
   if(resp.status===503)throw Error('電腦目前讀不到共享資料夾，請確認分享或掛載仍開著。');
   try{x=await resp.json();}catch{throw Error('電腦回傳的預覽資料不完整。');}
   if(!resp.ok)throw Error(x.error||'無法開啟文件');
  }
  if(!panel.isConnected)return;
  body.replaceChildren();
  if(entry.kind==='docx'){
   notice(body,'Word 閱讀預覽 · 顯示正文與表格，非原樣排版');
   showOfficeCoverage(body,x);
   const content=make('div','word-reading-items');body.append(content);
   const nextHolder=make('div','reading-next');body.append(nextHolder);
   renderWordReading(content,nextHolder,x.blocks,sheet);
   if(!x.blocks.length)notice(body,'沒有可顯示的正文。');
  } else if(entry.kind==='pptx'){
   notice(body,'PowerPoint 閱讀預覽 · 依投影片顯示文字，非完整投影片畫面');
   showOfficeCoverage(body,x);
   const content=make('div','slide-reading-items');body.append(content);
   const nextHolder=make('div','reading-next');body.append(nextHolder);
   renderSlideReading(content,nextHolder,x.slides,sheet);
   if(!x.slides.length)notice(body,'沒有可顯示的投影片文字。');
  } else {
   notice(body,'Excel 閱讀預覽 · 使用檔案內儲存的值，不執行公式或巨集');
   showOfficeCoverage(body,x);
   const choices=make('div','sheet-tabs'),view=make('div','sheet-data');body.append(choices,view);
   for(const [idx,s] of x.sheets.entries()){
    let rendered;
    const bt=make('button','outline',s.name);bt.type='button';bt.onclick=()=>{
     if(bt.classList.contains('selected'))return;
     for(const b of choices.children)b.classList.remove('selected');bt.classList.add('selected');
     if(!rendered){rendered=make('div','sheet-content');showOfficeCoverage(rendered,s,'目前工作表');renderTable(rendered,s.rows,sheet);}
     view.replaceChildren(rendered);panel.officeInvalidateSelection?.();
    };
    choices.append(bt);if(!idx)bt.click();
   }
   if(!x.sheets.length)notice(view,'沒有可顯示的工作表。');
  }
  armOfficeSelection(panel,body,actions);
 }catch(e){body.replaceChildren();notice(body,e.message);}
}
function sourcePreviewNotice(message){
 pickerStatus(message);
 if(state.active){const status=$('preview-source-status');status.hidden=false;status.textContent=message;}
}
function retireProvenOldPreview(id){
 const item=state.open.get(id),files=new Set([item?.localSourceFile,state.localFiles.get(id)].filter(Boolean));
 for(const file of files){approvedLocalTerms.revoke(file);approvedFileProofs.delete(file);}
 if(item)closeTab(id);
}
async function openSourceEntry(entry,{anchor=null,query='',fromDock=false}={}){
 const native=state.picked&&state.root&&entry.preview==='ready';
 const token=++previewProofEpoch;
 const ordinary=(preparedText=null)=>{
  if(anchor)return openApprovedLocalBodyResult(entry,anchor,query);
  if(fromDock&&state.open.has(entry.id)){state.active=entry.id;syncPreview();return state.open.get(entry.id);}
  return openDoc(entry,preparedText);
 };
 if(!native)return ordinary();
 const root=state.root,binding=activeFolderBinding,choice=folderChoiceEpoch,scope=approvedSearchEpoch;
 const active=()=>token===previewProofEpoch&&state.picked&&state.root===root&&activeFolderBinding===binding&&folderChoiceEpoch===choice&&approvedSearchEpoch===scope;
 let proof;
 try{
  if(binding&&!await checkActiveFolderBinding(binding)||!active())return;
  proof=await SopLocal.verifyPreviewSource(root,entry,active,{prepareText:!state.open.has(entry.id)});
  if(!proof||!active())return;
  if(binding&&!await checkActiveFolderBinding(binding)||!active())return;
 }catch{
  if(active())sourcePreviewNotice('無法核對目前原檔；既有預覽只是開啟時版本。請重試或重新選取資料夾。');
  return;
 }
 if(proof.id===entry.id){
  // Exact same source bytes: keep existing page, zoom and dock. Do not
  // revive an old approved search anchor if its independent proof changed.
  if(anchor){if(!await ordinary()){if(active())sourcePreviewNotice('此搜尋結果的原文位置已失效，請重新搜尋或開啟原檔。');}return;}
  const existing=state.open.get(entry.id);state.localFiles.set(entry.id,existing?.localSourceFile??proof.file);
  return ordinary(proof.textPreview);
 }
 // Only a proven byte difference retires the old preview/approval. Cancel
 // any in-flight normal scan so its old stamp cannot overwrite this proof.
 requestCounter++;needsLoad=scanning;approvedSearchEpoch++;approvedHitAnchors=new WeakMap();
 retireProvenOldPreview(entry.id);
 const known=state.docs.find(r=>r.path===entry.path),collision=state.byId.get(proof.id);
 state.stamps.set(proof.stamp,proof.id);
 if(collision&&collision.path!==entry.path){
  // Preserve the existing exact-content deduplication contract. Let the
  // ordinary index resolve duplicate paths instead of guessing one.
  sourcePreviewNotice('原檔內容已更新，與另一個檔案內容相同；正在重新掃描，請重新選取。');
  if(scanning)needsLoad=true;else load();
  return;
 }
 if(known&&known.id!==entry.id&&known.id!==proof.id)retireProvenOldPreview(known.id);
 const hints=state.localHints.get(proof.id),file=proof.file;
 const next={...(known??entry),id:proof.id,name:hints?.name||file.name.replace(/\.[^.]+$/,''),filename:file.name,
             size:file.size,modified:file.lastModified,sources:hints?.sources||[]};
 state.docs=[...state.docs.filter(r=>r.path!==entry.path),next].sort((a,b)=>byName(a.path,b.path));
 state.byId=new Map(state.docs.map(r=>[r.id,r]));
 for(const id of [entry.id,known?.id])if(id&&!state.byId.has(id))state.localFiles.delete(id);
 state.localFiles.set(next.id,file);categories();render();
 const result=openDoc(next,proof.textPreview);
 sourcePreviewNotice('已核對原檔新版本；舊預覽與舊內文搜尋位置已撤除。');
 return result;
}
function openDoc(entry,preparedText=null){
 const id=entry.id;
 if(!state.open.has(id)){
  const panel=make('section','document-panel');panel.dataset.doc=id;panel.hidden=true;panel.previewTools=make('div','reader-tools-content');$('frames').append(panel);
  const item={entry,panel,zoom:100,localSourceFile:state.localFiles.get(id)};
  state.open.set(id,item);item.ready=makePanel(entry,panel,preparedText).catch(e=>notice(panel,e.message));
 }
 state.active=id;save('recent',[id,...read('recent').filter(x=>x!==id)].slice(0,50));syncPreview();
 return state.open.get(id);
}
function mountLocalSearch(entry,file,panel,actions){
 let revision=0,running=false,approved=approvedLocalTerms.has(file,entry.id),controller;
 const add=make('button','outline reader-local-search-action','加入本機內文搜尋'),remove=make('button','outline reader-local-search-action','取消／移除本機內文搜尋');
 const status=make('span','local-search-status');status.setAttribute('role','status');
 add.type=remove.type='button';remove.hidden=!approved;add.disabled=approved;actions.append(add,remove);panel.querySelector('.pdf-viewer').append(status);
 const syncDrawer=()=>{if(state.active===entry.id&&$('reader-overflow').open)rebuildReaderOverflow($('reader-overflow'),true);};
 syncDrawer();
 remove.onclick=()=>{
  revision++;controller?.abort();running=false;approved=false;approvedLocalTerms.revoke(file);approvedFileProofs.delete(file);
  remove.hidden=true;add.disabled=false;syncDrawer();status.textContent='已取消，搜尋不再包含這份內文。';render();
 };
 add.onclick=async()=>{
  if(running||approved||!panel.isConnected||state.active!==entry.id||!inApprovedSearchScope(entry.id))return;
  const token=++revision,epoch=approvedSearchEpoch;
  const keep=()=>revision===token&&approvedSearchEpoch===epoch&&panel.isConnected&&state.active===entry.id&&
   inApprovedSearchScope(entry.id)&&state.localFiles.get(entry.id)===file;
  running=true;controller=new AbortController();add.disabled=true;remove.hidden=false;syncDrawer();
  status.textContent='正在讀取這份 PDF 的原文。只在此瀏覽器使用，不會上傳。';
  const result=await panel.pdfLocalSearchTerms(file,keep,controller.signal,(visited,total)=>{if(keep())status.textContent='正在讀取本機 PDF 原文：'+visited+' / '+total+' 頁。';});
  const valid=result?.packet?.pages.length&&keep()&&await activateApprovedLocalTerms(entry,result.packet,keep,
   (f,packet)=>panel.pdfVerifyNativeSearchPacket?.(f,packet)===true);
  if(revision!==token)return;
  running=false;approved=!!valid;remove.hidden=!valid;add.disabled=!!valid;syncDrawer();
  if(!valid){status.textContent=!keep()?'已停止，未加入搜尋。':'沒有可加入的原生 PDF 文字；未執行 OCR。';return;}
  status.textContent='已加入可讀原文；掃描圖像不在搜尋內。';
  render();
 };
}
const openApprovedLocalBodyResult=async(entry,anchor,query)=>{
 const epoch=approvedSearchEpoch, captured=approvedCurrent(entry.id);
 const valid=()=>approvedSearchEpoch===epoch&&$('query').value===query&&
  inApprovedSearchScope(entry.id)&&approvedLocalTerms.confirm(anchor)===anchor.page&&
  captured?.file===state.localFiles.get(entry.id);
 if(anchor?.id!==entry.id||!captured||!valid())return false;
 const existing=state.open.get(entry.id);
 if(existing&&existing.localSourceFile!==captured.file)return false;
 const item=openDoc(entry);
 await item.ready;
 if(!valid()||state.active!==entry.id||state.open.get(entry.id)!==item||!item.panel.isConnected)return false;
 return await item.panel.pdfVisitApprovedPage?.(captured.file,anchor.page,captured.pageCount)??false;
};
function syncPreview(){
 refreshStorageSummary();
 const item=state.open.get(state.active);
 const preview=$('preview'),previous=preview.dataset.activeDocument;
 if(regionSession&&regionSession.entry.id!==state.active)closeRegion();
 $('shell').classList.toggle('has-preview',!!item);preview.hidden=!item;
 $('preview-backdrop').hidden=!item;
 $('library').inert=!!item;
 const sidebar=document.querySelector('.sidebar');if(sidebar)sidebar.inert=!!item;
 preview.dataset.activeDocument=item?state.active:'';
 preview.dataset.documentKind=item?.entry.kind||'';
 $('reader-overflow').open=false;
 document.body.dataset.reading=String(!!item);
 preview.toggleAttribute('data-compact-office',!!item&&item.entry.kind!=='pdf');
 $('office-overflow').open=false;
 const tools=$('preview-doc-tools'),docTools=item?.panel.previewTools;
 if(tools.firstChild!==docTools)tools.replaceChildren(...(docTools?[docTools]:[]));
 if(item){$('preview-title').textContent=item.entry.name;$('preview-title').title=item.entry.path;paintPreviewZoom(item);}
 const sourceStatus=$('preview-source-status');sourceStatus.hidden=true;sourceStatus.textContent='';
 $('items').querySelectorAll('.card').forEach(n=>n.classList.toggle('viewing',n.dataset.card===state.active));
 for(const [id,{panel}] of state.open){const hidden=id!==state.active;if(hidden&&!panel.hidden)panel.officeInvalidateSelection?.();panel.hidden=hidden;}
 const dock=$('dock');dock.hidden=!state.open.size;$('dock-count').textContent=state.open.size;const tabs=$('tabs');tabs.replaceChildren();
 for(const [id,doc] of state.open){
  const tab=make('span','dock-tab'+(state.active===id?' current':'')); const open=make('button','tab-open');open.append(make('span','tab-kind',suffix[doc.entry.kind]||doc.entry.kind.toUpperCase()),document.createTextNode(doc.entry.name));open.type='button';open.setAttribute('aria-label','切換到 '+doc.entry.name);open.onclick=()=>openSourceEntry(doc.entry,{fromDock:true});
  const close=make('button','tab-close','×');close.type='button';close.setAttribute('aria-label','關閉 '+doc.entry.name);close.onclick=()=>closeTab(id);
  tab.append(open,close);tabs.append(tab);
 }
 document.body.classList.toggle('has-dock',!!state.open.size);
 if(item&&state.active!==previous)$('minimize').focus({preventScroll:true});
}
// Office and PDF keep separate drawers while sharing the same local actions.
const officeOverflow=$('office-overflow'),pdfOverflow=$('reader-overflow');
officeOverflow.querySelector('summary').addEventListener('pointerdown',()=>{
 state.open.get(state.active)?.panel.officeCaptureSelection?.();
});
function rebuildReaderOverflow(activeDrawer,pdf){
 const item=state.open.get(state.active);
 if(!item||(item.entry.kind==='pdf')!==pdf)return;
 const prefix=pdf?'reader-overflow':'office-overflow';
 const title=make('div',prefix+'-title',item.entry.name);
 const docSelector=pdf?'.reader-region-action,.source,.reader-page-translation,.reader-page-step,.reader-local-search-action':'.source,.office-selection-action';
 const toolNodes=[...$('preview-doc-tools').querySelectorAll(docSelector),$('zoom-fit'),...(pdf?[$('reader-workspace-translate')]:[]),$('close')];
 const drawer=[title];
 for(const node of toolNodes){
  if(node.hidden||getComputedStyle(node).display!=='none')continue;
  if(node.tagName==='A'){
   const link=node.cloneNode(true);link.className=prefix+'-action';drawer.push(link);continue;
  }
  const proxy=make('button',prefix+'-action',node.getAttribute('aria-label')||node.textContent);
  proxy.type='button';proxy.disabled=node.disabled;
  if(node.classList.contains('office-selection-action')){
   proxy.addEventListener('pointerdown',event=>event.preventDefault());
   proxy.onclick=()=>{node.click();activeDrawer.open=false;};
  }else proxy.onclick=()=>{activeDrawer.open=false;activeDrawer.querySelector('summary').focus({preventScroll:true});node.click();};
  drawer.push(proxy);
 }
 $(prefix+'-actions').replaceChildren(...drawer);
}
for(const [drawer,pdf] of [[officeOverflow,false],[pdfOverflow,true]]){
 drawer.addEventListener('toggle',()=>{if(drawer.open)rebuildReaderOverflow(drawer,pdf);});
 document.addEventListener('pointerdown',e=>{if(drawer.open&&!drawer.contains(e.target))drawer.open=false;});
}
function closeTab(id){previewProofEpoch++;const p=state.open.get(id)?.panel;p?.officeInvalidateSelection?.();p?.officeCleanup?.();p?.pdfCleanup?.();if(p?.dataset.blob)URL.revokeObjectURL(p.dataset.blob);p?.remove();state.open.delete(id);if(state.active===id)state.active=[...state.open.keys()].at(-1)||null;syncPreview();}
function paintPreviewZoom(item){
 const value=item.zoom;item.panel.previewZoom=value;item.panel.previewFit=!!item.fit;
 item.panel.style.setProperty('--preview-zoom',String(value/100));
 item.panel.pdfSetZoom?.(value,item.fit);
 $('zoom-value').value=String(value);
 $('zoom-out').disabled=value<=25;$('zoom-in').disabled=value>=400;
}
function setPreviewZoom(value,fit=false){
 const item=state.open.get(state.active);
 if(!item)return;
 item.fit=fit;
 if(Number.isFinite(value))item.zoom=Math.max(25,Math.min(400,Math.round(value)));
 paintPreviewZoom(item);
}
const stepZoom=(direction)=>{const item=state.open.get(state.active);if(item)setPreviewZoom(item.zoom+25*direction);};
$('zoom-out').onclick=()=>stepZoom(-1);
$('zoom-in').onclick=()=>stepZoom(1);
$('zoom-fit').onclick=()=>setPreviewZoom(100,true);
$('zoom-value').onchange=()=>setPreviewZoom($('zoom-value').valueAsNumber);
$('zoom-value').onkeydown=event=>{if(event.key==='Enter')setPreviewZoom($('zoom-value').valueAsNumber);};
$('preview').addEventListener('wheel',event=>{
 if(!state.active||!event.deltaY||!(event.ctrlKey||event.metaKey))return;
 event.preventDefault();stepZoom(event.deltaY<0?1:-1);
},{passive:false});
function minimizePreview(){
 previewProofEpoch++;
 const prior=state.active;
 state.active=null;
 syncPreview();
 // Returning to an editable search field opens the system keyboard on
 // Android and moves the list hit area while a user resumes browsing.
 const origin=Array.from($('items').querySelectorAll('.card')).find(el=>el.dataset.card===prior);
 (origin?.querySelector('button.open')??$('list-title')).focus({preventScroll:true});
}
$('minimize').onclick=minimizePreview;
$('preview-backdrop').onclick=minimizePreview;
$('close').onclick=()=>closeTab(state.active);
function pickerStatus(message,scanning=false){
 const status=$('picker-status');status.hidden=false;status.dataset.scanning=String(scanning);status.textContent=message;
}
const appleMobile=/iPhone|iPad|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
const rememberFolderSupported=SopLocal.rememberDirectorySupported(window);
let rememberedFolder=null,folderPreferenceMode='initial',folderPreferenceNotice='';
let folderChoiceEpoch=0,scanAuthorizationEpoch=0,activeFolderBinding=null,folderWriteBusy=false,folderPermissionBusy=false;
let folderChannel;
if(rememberFolderSupported){
 try{folderChannel=new BroadcastChannel('sop-browser-folder-remember-v1');}catch{}
}
const directoryHandle=handle=>handle?.kind==='directory'&&typeof handle.entries==='function'&&typeof handle.queryPermission==='function';
const readFolderBinding=()=>folderBindingTransaction(null);
function folderBindingTransaction(change){
 return new Promise((resolve,reject)=>{
  const request=indexedDB.open('sop-browser-folder-preferences',1);
  let wasBlocked=false;
  request.onupgradeneeded=()=>request.result.createObjectStore('preferences');
  request.onerror=()=>reject(request.error);
  request.onblocked=()=>{wasBlocked=true;reject(new Error('Folder storage is busy'));};
  request.onsuccess=()=>{
   const db=request.result;
   if(wasBlocked){db.close();return;}
   db.onversionchange=()=>db.close();
   try{
    const tx=db.transaction('preferences',change?'readwrite':'readonly');
    const prefs=tx.objectStore('preferences');let result;
    tx.oncomplete=()=>{db.close();resolve(result);};
    tx.onabort=()=>{db.close();reject(tx.error??new Error('Folder storage transaction failed'));};
    const req=prefs.get('lastFolder');
    req.onsuccess=()=>{
     const record=req.result??null;
     if(!change){result=record;return;}
     if((record?.revision??null)!==change.expected){result={applied:false,record};return;}
     if(change.current&&!change.current()){result={applied:false,record};return;}
     const next={revision:crypto.randomUUID(),handle:change.handle,path:change.handle?SopLocal.manualFolderPath(change.path):null};
     try{prefs.put(next,'lastFolder');result={applied:true,record:next};}
     catch{tx.abort();}
    };
   }catch(error){db.close();reject(error);}
  };
 });
}
const manualPathKey='sop-manual-path-v1',mobileLocationKey='sop-mobile-location-v1';
let activeManualPath=null,activeMobileLocation=null,pendingFolderSelection=null,folderSelectionWrites=Promise.resolve();
function fallbackPath(){try{return SopLocal.manualFolderPath(localStorage.getItem(manualPathKey));}catch{return null;}}
function mobileLocationRaw(){try{return localStorage.getItem(mobileLocationKey);}catch{return null;}}
function mobileLocationRecord(raw=mobileLocationRaw()){
 try{const r=JSON.parse(raw);return r&&Object.keys(r).sort().join(',')==='location,provider,relative,root'&&typeof r.location==='string'&&!!r.location&&SopLocal.mobileFolderLocation(r.provider,r.relative,r.root)===r.location?r:null;}catch{return null;}
}
const mobileFilesLocationMode=()=>appleMobile&&!state.root&&(state.picked||!rememberFolderSupported);
function resetMobileLocationEditor(){
 $('mobile-folder-provider').value='';$('mobile-folder-relative').value=state.chosenRootName??'';
 $('mobile-folder-result').textContent='';
}
function updateMobileLocationAction(){
 const root=state.chosenRootName,proposed=SopLocal.mobileFolderLocation($('mobile-folder-provider').value,$('mobile-folder-relative').value,root);
 const active=activeMobileLocation===mobileLocationRaw()?mobileLocationRecord(activeMobileLocation):null;
 const same=!!proposed&&active?.root===root&&active.location===proposed;
 $('save-mobile-folder').disabled=!mobileFilesLocationMode()||!state.picked||!proposed||same;
 $('save-mobile-folder').textContent=same?'已記住':'記住位置';
}
$('mobile-folder-provider').onchange=()=>{
 $('mobile-folder-relative').placeholder=$('mobile-folder-provider').value==='other'?'例如 外接磁碟／Downloads':'例如 Downloads';
 updateMobileLocationAction();
};
$('mobile-folder-relative').oninput=updateMobileLocationAction;
function saveMobileLocation(provider,relative,root=state.chosenRootName){
 if(!mobileFilesLocationMode()||!state.picked||!root||root!==state.chosenRootName)return;
 const location=SopLocal.mobileFolderLocation(provider,relative,root);
 if(!location){$('mobile-folder-result').textContent='請選擇實際位置，子路徑最後一層須是已選資料夾名稱。';return;}
 const raw=JSON.stringify({root,provider,relative,location});
 try{localStorage.setItem(mobileLocationKey,raw);if(mobileLocationRaw()!==raw)throw Error('storage changed');activeMobileLocation=raw;}
 catch{$('mobile-folder-result').textContent='瀏覽器不允許記住位置。';return;}
 $('mobile-folder-result').textContent='';
 $('mobile-folder-provider').value=provider;$('mobile-folder-relative').value=relative;presentFolderPath();
}
$('save-mobile-folder').onclick=()=>saveMobileLocation($('mobile-folder-provider').value,$('mobile-folder-relative').value);
$('confirm-mobile-folder').onclick=()=>{
 const r=mobileLocationRecord();if(r&&r.root===state.chosenRootName&&state.picked)saveMobileLocation(r.provider,r.relative,r.root);
};
function presentCopyLocation(value,label){
 const button=$('copy-folder-path'),status=$('folder-path-status');button.hidden=!value;button.textContent=label;
 const ownedStatus=status.textContent;
 button.onclick=async()=>{if(!value)return;try{await navigator.clipboard.writeText(value);if(status.textContent===ownedStatus)status.textContent+='（已複製）';}catch{if(status.textContent===ownedStatus)status.textContent+='（無法直接複製，可選取文字複製）';}};
}
function presentMobileLocation(){
 const root=state.chosenRootName,record=mobileLocationRecord(),active=activeMobileLocation===mobileLocationRaw()?mobileLocationRecord(activeMobileLocation):null;
 const current=active&&root&&active.root===root?active:null;
 const previous=!current&&record&&(!state.picked||root===record.root)?record:null;
 $('folder-path-display').hidden=!state.picked&&!previous;
 $('mobile-folder-location').hidden=!state.picked||!root;
 $('mobile-folder-prior').hidden=!state.picked||!root||!previous;
 $('mobile-folder-prior').textContent=previous?'上次位置：'+previous.location+'。確認是同一位置後才使用。':'';
 $('confirm-mobile-folder').hidden=!state.picked||!root||!previous;
 $('folder-path-status').textContent=current?'檔案 App 位置（自行確認）：'+current.location:
  root?'':
  state.picked?'只選取文件。請改選資料夾後記住位置。':
  previous?'上次記住的檔案 App 位置（尚未重新選取）：'+previous.location:'';
 // A browser relative root is only a name, never a copyable path. A stored
 // past location is only a locator before selection, never assigned to a
 // newly selected same-name directory until the user confirms it.
 presentCopyLocation(current?.location||(!state.picked?previous?.location:null),'複製路徑');
 updateMobileLocationAction();
}
function presentFolderPath(){
 refreshStorageSummary();
 const mobile=mobileFilesLocationMode();
 $('desktop-folder-path-settings').hidden=mobile;
 $('mobile-folder-location').hidden=true;
 if(mobile){$('save-folder-path').disabled=true;presentMobileLocation();refreshFolderClear();updateClearAction();return;}
 const nativePath=SopLocal.manualFolderPath(rememberedFolder?.path);
 // Unverified fallback values are only a locator for the last manually supplied path.
 // Never attach one to a newly picked folder by its name.
 const currentNative=state.root&&!!activeFolderBinding&&activeFolderBinding===rememberedFolder?.revision;
 const path=currentNative?nativePath:activeManualPath;
 const previous=path?null:nativePath||fallbackPath();
 const shown=path||previous;
 $('folder-path-display').hidden=!state.picked&&!shown;
 $('folder-path-status').textContent=path?'目前資料夾（自行提供的路徑）：'+path:
  previous?'上次手動提供的路徑（尚未核對為目前資料夾）：'+previous:
  '完整路徑由瀏覽器保護；可在設定中貼上一次。';
 presentCopyLocation(shown,'複製路徑');
 $('save-folder-path').disabled=folderWriteBusy||!state.picked||(!currentNative&&!( !state.root||!rememberFolderSupported||folderPreferenceMode==='unavailable'));
 refreshFolderClear();updateClearAction();
}
$('save-folder-path').onclick=async()=>{
 if(mobileFilesLocationMode())return;
 const path=SopLocal.manualFolderPath($('folder-path-input').value);
 if(!path){$('folder-path-result').textContent='請貼上完整本機或網路共享路徑，不是網頁網址或資料夾名稱。';return;}
 if(state.root&&activeFolderBinding&&activeFolderBinding===rememberedFolder?.revision){
  if(!await updateFolderBinding(rememberedFolder.handle,rememberedFolder.revision,path,{bindCurrent:true})){$('folder-path-result').textContent='未能儲存路徑；請確認目前資料夾後再試。';return;}
 }else if(state.picked&&(!state.root||!rememberFolderSupported||folderPreferenceMode==='unavailable')){
  try{localStorage.setItem(manualPathKey,path);activeManualPath=state.chosenRootName||state.root?path:null;}catch{$('folder-path-result').textContent='瀏覽器不允許儲存路徑。';return;}
 }else return;
 $('folder-path-input').value='';$('folder-path-result').textContent='已儲存路徑。';presentFolderPath();
};
async function rememberSelectedFolder(handle,epoch){
 if(!rememberFolderSupported)return;
 folderSelectionWrites=folderSelectionWrites.catch(()=>{}).then(async()=>{
  const current=()=>epoch===folderChoiceEpoch&&state.root===handle;
  if(!current())return;
  folderWriteBusy=true;presentRememberedFolder();
  try{
   const prior=await readFolderBinding();
   if(!current())return;
   let same=false;
   if(directoryHandle(prior?.handle)&&typeof prior.handle.isSameEntry==='function'){
    try{same=await prior.handle.isSameEntry(handle)===true;}catch{}
   }
   if(!current())return;
   const update=await folderBindingTransaction({handle,expected:prior?.revision??null,path:same?prior.path:null,current});
   if(!update.applied){if(current())bindingChanged(update.record);return;}
   folderChannel?.postMessage('changed');
   if(!current())return;
   rememberedFolder=update.record;folderPreferenceMode='saved';folderPreferenceNotice='';
   // An explicitly selected browser handle remains valid in this tab;
   // tie its displayed path to the same stored identity.
   activeFolderBinding=update.record.revision;requestCounter++;needsLoad=scanning;
  }catch{if(current()){folderPreferenceMode='unavailable';folderPreferenceNotice='無法記住資料夾，仍可手動開啟。';}}
  finally{folderWriteBusy=false;presentRememberedFolder();}
 }).finally(()=>{if(pendingFolderSelection===handle){pendingFolderSelection=null;if(state.root===handle){needsLoad=scanning;load();}}});
 return folderSelectionWrites;
}
function presentRememberedFolder(){
 presentFolderPath();
 if(!rememberFolderSupported){$('sop-storage-indexeddb').textContent=mobileFilesLocationMode()?'此瀏覽器無法記住資料夾存取授權；自行確認的檔案 App 位置只供重新選取時參考。':'此瀏覽器無法記住資料夾存取授權；手動路徑只供重新選取時參考。';return;}
 $('remembered-folder').hidden=!(folderPreferenceMode==='prompt'||folderPreferenceMode==='denied'||folderPreferenceMode==='removed'||folderPreferenceMode==='unavailable'||folderPreferenceNotice);
 const name=rememberedFolder?.handle?.name;
 const status='remembered-folder-status';
 const messages={
  initial:'正在讀取資料夾記錄…',
  none:'尚未記住資料夾。',
  saved:'已記住：'+name+'。下次能否直接開啟，取決於瀏覽器的唯讀授權。',
  prompt:'已記住：'+name+'。瀏覽器已收回唯讀授權，請重新選取同一資料夾。',
  denied:'無法讀取「'+name+'」。請重新選取同一資料夾。',
  removed:'找不到或未掛載「'+name+'」。請掛載後重新選取資料夾。',
  unavailable:'無法記住資料夾。仍可手動選取本機資料夾。'
 };
 $(status).textContent=folderPreferenceNotice||messages[folderPreferenceMode];
 $('restore-remembered-folder').hidden=!['prompt','denied','removed'].includes(folderPreferenceMode);
 $('restore-remembered-folder').disabled=folderWriteBusy||folderPermissionBusy;
 $('sop-storage-indexeddb').textContent=name?
  '記住的資料夾：'+name+'。只存開啟記錄，不存檔案。':
  '尚未記住資料夾。';
}
function cancelForgetBinding(){
 if(requestedSopClear?.key==='folder')finishSopStoragePrompt();
}
function userChoosesFolder(){
 folderChoiceEpoch++;scanAuthorizationEpoch++;$('folder-path-input').value='';$('folder-path-result').textContent='';
 folderPreferenceNotice='';cancelForgetBinding();presentRememberedFolder();
 return folderChoiceEpoch;
}
function resetLocalSource(message){
 previewProofEpoch++;activeFolderBinding=null;pendingFolderSelection=null;
 activeManualPath=null;activeMobileLocation=null;state.root=null;state.chosen=null;state.chosenRootName=null;state.picked=false;resetMobileLocationEditor();presentFolderLocation();state.localFiles.clear();state.stamps=new Map();
 requestCounter++;needsLoad=scanning;state.mode='all';state.kind='';state.selectedFolder='';state.expanded.clear();state.collapsedGroups.clear();$('query').value='';
 for(const b of $('formats').children)b.classList.toggle('selected',b.dataset.kind==='');
 for(const id of [...state.open.keys()])closeTab(id);
 $('folder-state').textContent=privateLan?shareLabel:'請重新選擇本機資料夾。';
 $('picker-status').hidden=true;$('restore-share').hidden=true;
 state.docs=[];state.folders=[];state.byId.clear();categories();render();
 if(message)pickerStatus(message);
 if($('sop-storage').open)refreshSopStorage();
 presentRememberedFolder();load();
}
function markRememberedFolderError(err){
 folderPreferenceMode=err.name==='NotFoundError'?'removed':err.name==='NotAllowedError'?'prompt':'denied';
 folderPreferenceNotice='';
 resetLocalSource();
}
function bindingChanged(record){
 scanAuthorizationEpoch++;cancelForgetBinding();
 rememberedFolder=record;
 folderPreferenceMode=record?.handle?'saved':'none';
 folderPreferenceNotice=record?.handle?'另一個分頁已更新記住的資料夾：'+record.handle.name+'。下次開啟時會使用此記錄。':
  '另一個分頁已忘記資料夾。';
 if(activeFolderBinding&&activeFolderBinding!==record?.revision)resetLocalSource();
 else presentRememberedFolder();
}
async function checkActiveFolderBinding(revision){
 try{
  const record=await readFolderBinding();
  if(revision!==activeFolderBinding)return false;
  if(record?.revision!==revision){bindingChanged(record);return false;}
  return true;
 }catch{
  if(revision===activeFolderBinding){
   folderPreferenceMode='unavailable';folderPreferenceNotice='';resetLocalSource();
  }
  return false;
 }
}
async function activateRememberedFolder(record,epoch,ticket,granted){
 if(!directoryHandle(record?.handle))return;
 let permission;
 try{permission=await granted;}catch{permission='denied';}
 if(epoch!==folderChoiceEpoch||ticket!==scanAuthorizationEpoch)return;
 let latest;
 try{latest=await readFolderBinding();}catch{
  if(epoch===folderChoiceEpoch&&ticket===scanAuthorizationEpoch){folderPreferenceMode='unavailable';presentRememberedFolder();}
  return;
 }
 if(epoch!==folderChoiceEpoch||ticket!==scanAuthorizationEpoch)return;
 if(latest?.revision!==record.revision){bindingChanged(latest);return;}
 if(permission==='granted'){
  folderPreferenceMode='saved';folderPreferenceNotice='';switchFolder(record.handle,null,{binding:record.revision});
 }else{
  folderPreferenceMode=permission==='prompt'?'prompt':'denied';folderPreferenceNotice='';presentRememberedFolder();
 }
}
async function startupRememberedFolder(){
 presentFolderPath();
 if(!rememberFolderSupported){$('sop-storage-indexeddb').textContent=mobileFilesLocationMode()?'此瀏覽器無法記住資料夾存取授權；自行確認的檔案 App 位置只供重新選取時參考。':'此瀏覽器無法記住資料夾存取授權；手動路徑只供重新選取時參考。';return;}
 const epoch=folderChoiceEpoch,ticket=scanAuthorizationEpoch;
 presentRememberedFolder();
 let record;
 try{record=await readFolderBinding();}catch{if(folderPreferenceMode==='initial'){folderPreferenceMode='unavailable';presentRememberedFolder();}return;}
 // A picker can win before IndexedDB opens. Populate the controls without reopening
 // the stored folder; only a still-current startup may use a remembered handle.
 if(folderPreferenceMode!=='initial')return;
 rememberedFolder=record;folderPreferenceMode=directoryHandle(record?.handle)?'saved':'none';presentRememberedFolder();
 if(ticket!==scanAuthorizationEpoch||epoch!==folderChoiceEpoch||state.picked||!directoryHandle(record?.handle))return;
 await activateRememberedFolder(record,epoch,ticket,Promise.resolve().then(()=>record.handle.queryPermission({mode:'read'})));
}
async function updateFolderBinding(handle,expected,path=null,{bindCurrent=false}={}){
 if(!rememberFolderSupported||folderWriteBusy)return false;
 folderWriteBusy=true;const chosen=folderChoiceEpoch;
 scanAuthorizationEpoch++;cancelForgetBinding();presentRememberedFolder();
 try{
  const update=await folderBindingTransaction({handle,expected,path,current:()=>chosen===folderChoiceEpoch});
  if(!update.applied){bindingChanged(update.record);return false;}
  rememberedFolder=update.record;folderPreferenceMode=handle?'saved':'none';folderPreferenceNotice='';
  if(activeFolderBinding){
   // Saving a path retains the current binding. Forgetting retires it;
   // the confirmed cleanup below unloads the local source instead of rescanning it.
   activeFolderBinding=bindCurrent?update.record.revision:null;requestCounter++;needsLoad=scanning;
   if(handle&&chosen===folderChoiceEpoch&&!scanning)load();
  }
  folderChannel?.postMessage('changed');return true;
 }catch{folderPreferenceNotice='沒能更新資料夾記錄。請確認瀏覽器允許本機儲存後再試一次。';}
 finally{folderWriteBusy=false;presentRememberedFolder();}
}
$('restore-remembered-folder').onclick=async()=>{
 if(folderPermissionBusy||!['prompt','denied','removed'].includes(folderPreferenceMode)||!directoryHandle(rememberedFolder?.handle))return;
 const record=rememberedFolder,epoch=folderChoiceEpoch,ticket=++scanAuthorizationEpoch;
 const current=()=>epoch===folderChoiceEpoch&&ticket===scanAuthorizationEpoch&&rememberedFolder?.revision===record.revision;
 folderPermissionBusy=true;folderPreferenceNotice='';presentRememberedFolder();
 try{
  // Restored handles can trigger Chrome's persistent edit-capable prompt
  // through requestPermission even for a read request. Instead, let the
  // user explicitly reselect the same folder using a fresh read-only picker.
  const selected=await window.showDirectoryPicker(SopLocal.directoryPickerOptions(record.handle));
  if(!current())return;
  if(!directoryHandle(selected)||typeof record.handle.isSameEntry!=='function'||await record.handle.isSameEntry(selected)!==true){
   if(current())folderPreferenceNotice='選取的不是原先記住的資料夾（或無法核對）。已保留記錄，未讀取其他資料夾。';
   return;
  }
  if(!current())return;
  // The selected handle is only for this live scan. The original stored
  // record is not replaced or re-dated; activate rechecks its native
  // permission and IndexedDB revision before any document access.
  await activateRememberedFolder({...record,handle:selected},epoch,ticket,Promise.resolve().then(()=>selected.queryPermission({mode:'read'})));
 }catch(e){
  if(current())folderPreferenceNotice=e?.name==='AbortError'?'已取消重新選取。已保留原本記住的資料夾。':'無法核對或重新開啟原先資料夾。已保留記錄，請重新選取。';
 }finally{folderPermissionBusy=false;presentRememberedFolder();}
};
function fallbackFolderSnapshot(){
 try{return [localStorage.getItem(manualPathKey),localStorage.getItem('sop-folder-label-v1'),localStorage.getItem(mobileLocationKey)];}catch{return null;}
}
function refreshFolderClear(){
 const control=$('sop-storage').querySelector('[data-storage-clear="folder"]'),fallback=fallbackFolderSnapshot();
 control.disabled=folderWriteBusy||(!state.picked&&!rememberedFolder?.handle&&!fallback?.some(x=>x!==null));
}
function beginForgetBinding(){
 const fallback=fallbackFolderSnapshot();
 if(!state.picked&&!rememberedFolder?.handle&&!fallback?.some(x=>x!==null))return;
 requestedSopClear={key:'folder',revision:rememberedFolder?.handle?rememberedFolder.revision:null,fallback,choice:folderChoiceEpoch};
 $('sop-storage-result').textContent='';
 $('sop-storage-warning').textContent='會關閉目前資料夾、檔案清單與預覽，並取消下次自動開啟及清除已記住的路徑。不會刪除原始檔，也不影響收藏、開啟紀錄或翻譯資料。';
 $('sop-storage-affected').textContent='將清除目前及已記住的資料夾、關閉預覽與清空手動路徑。';
 $('sop-storage-entries').replaceChildren();$('sop-storage-entries').hidden=true;
 $('sop-storage-apply').textContent='確認清除已記住的資料夾';
 $('sop-storage-confirm').hidden=false;$('sop-storage-cancel').focus();
}
async function confirmForgetBinding(){
 const snapshot=requestedSopClear;
 if(snapshot?.key!=='folder')return;
 const sameFallback=()=>JSON.stringify(fallbackFolderSnapshot())===JSON.stringify(snapshot.fallback);
 if(snapshot.choice!==folderChoiceEpoch||!sameFallback()||(rememberedFolder?.handle?rememberedFolder.revision:null)!==snapshot.revision){
  $('sop-storage-result').textContent='資料夾記錄已更新，尚未清除。';finishSopStoragePrompt();return;
 }
 // Retire any earlier picker or permission/scan continuation. A later
 // explicit selection owns its own epoch and must not be cleared by this one.
 const choice=++folderChoiceEpoch;scanAuthorizationEpoch++;
 if(snapshot.revision&&!await updateFolderBinding(null,snapshot.revision)){
  $('sop-storage-result').textContent='未能清除資料夾記錄，請重新確認。';finishSopStoragePrompt();return;
 }
 if(choice!==folderChoiceEpoch){
  $('sop-storage-result').textContent='已保留新選取的資料夾；請重新確認要清除的資料。';finishSopStoragePrompt();return;
 }
 let result;
 try{
  if(!sameFallback())throw Error('changed');
  if(snapshot.fallback!==null){localStorage.removeItem(manualPathKey);localStorage.removeItem('sop-folder-label-v1');localStorage.removeItem(mobileLocationKey);}
  result=snapshot.fallback===null?'已關閉目前資料夾；手動路徑無法核對。':
   rememberFolderSupported&&folderPreferenceMode==='unavailable'?'已關閉目前資料夾並清除可讀路徑；瀏覽器資料夾記錄無法核對。':'已關閉目前資料夾與預覽，清除已記住的資料夾及路徑。';
 }catch{
  if(!snapshot.revision){$('sop-storage-result').textContent='手動路徑未清除，請重新確認。';finishSopStoragePrompt();return;}
  result='已取消記住的資料夾並關閉目前預覽；手動路徑未清除，請重新確認。';
 }
 $('folder-path-input').value='';$('folder-path-result').textContent='';
 resetLocalSource();$('sop-storage-result').textContent=result;
 finishSopStoragePrompt();for(const el of $('sop-storage').querySelectorAll('[name="sop-clear"]'))el.checked=false;presentRememberedFolder();refreshSopStorage();
}
if(folderChannel)folderChannel.onmessage=async event=>{
 if(event.data!=='changed')return;
 try{
  const record=await readFolderBinding();
  if(record?.revision!==rememberedFolder?.revision)bindingChanged(record);
 }catch{}
};
$('picker-help').hidden=!appleMobile||privateLan;
if(privateLan){
 $('folder-state').textContent=shareLabel;
 $('share-guide').hidden=false;
 $('pick-folder').textContent='選這台裝置的資料夾';
 $('restore-share').onclick=()=>{
  userChoosesFolder();resetLocalSource();
 };}
$('pick-files').hidden=false;
function noSelection(){pickerStatus('沒有選取文件。請重新選擇資料夾，或改選檔案。');}
function selectFiles(input){
 try{input.click();}
 catch{pickerStatus('瀏覽器無法開啟選取視窗。請改選檔案，或換支援本機選取的瀏覽器。');}
}
async function chooseLocalFolder(startIn=null){
 if(startIn&&state.root!==startIn)return;
 const epoch=userChoosesFolder();
 if(typeof window.showDirectoryPicker==='function'){
  try{
   const h=await window.showDirectoryPicker(SopLocal.directoryPickerOptions(startIn));
   if(epoch!==folderChoiceEpoch)return;
   if(startIn){
    if(state.root!==startIn)return;
    let same;try{same=await startIn.isSameEntry(h);}catch{}
    if(epoch!==folderChoiceEpoch)return;
    if(typeof same!=='boolean'||state.root!==startIn){pickerStatus('無法核對目前資料夾，已保留內容；可用「選擇本機資料夾」。');return;}
    if(same){pickerStatus('仍使用目前資料夾，已保留預覽與篩選。');if(!activeFolderBinding)await rememberSelectedFolder(state.root,epoch);return;}
   }
   if(rememberFolderSupported)pendingFolderSelection=h;
   switchFolder(h,null);await rememberSelectedFolder(h,epoch);return;
  }catch(e){
   if(epoch!==folderChoiceEpoch)return;
   if(e.name==='AbortError'){if(startIn)pickerStatus('已取消，保留目前資料夾、預覽及篩選。');else noSelection();return;}
   pickerStatus(startIn?'無法從目前資料夾開啟選取視窗，已保留目前內容；可用「選擇本機資料夾」。':'目前無法開啟資料夾。請用「改選檔案」繼續。');return;
  }
 }
 if(startIn){pickerStatus('此瀏覽器無法從目前資料夾直接開啟選取視窗。');return;}
 if(!('webkitdirectory' in $('folder-files'))){pickerStatus('這個瀏覽器不支援選取資料夾。請用「改選檔案」。');return;}
 pickerStatus('請在系統視窗選擇資料夾。沒有「打開」時，可以改選檔案。');
 selectFiles($('folder-files'));
}
$('pick-folder').onclick=()=>chooseLocalFolder(canStartInCurrentFolder()?state.root:null);
$('pick-files').onclick=()=>{userChoosesFolder();selectFiles($('single-files'));};
for(const input of [$('folder-files'),$('single-files')]){
 input.oncancel=noSelection;
 input.onchange=e=>{
  const rootName=input.id==='folder-files'?SopLocal.folderRootName(e.target.files):null;
  const snapshots=SopLocal.snapshots(e.target.files);
  e.target.value='';
  if(snapshots.length){userChoosesFolder();switchFolder(null,snapshots,{rootName});}
  else pickerStatus('沒有選取可預覽的檔案。支援 PDF、DOCX、PPTX、XLSX 和純文字。');
 };
}
$('refresh').onclick=()=>{if(!$('refresh').hidden)load();};
$('query').oninput=()=>{approvedSearchEpoch++;render();};
$('folder-select').onchange=()=>selectFolder($('folder-select').value);
$('quick').onclick=e=>{const b=e.target.closest('button');if(!b)return;approvedSearchEpoch++;state.mode=b.dataset.mode;state.selectedFolder='';categories();render();};
$('formats').onclick=e=>{const b=e.target.closest('button');if(!b)return;approvedSearchEpoch++;state.kind=b.dataset.kind;for(const tab of $('formats').children)tab.classList.toggle('selected',tab===b);render();};
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&state.active){if(regionSession){closeRegion({restoreFocus:true});e.preventDefault();return;}const drawer=[officeOverflow,pdfOverflow].find(x=>x.open);if(drawer){drawer.open=false;drawer.querySelector('summary').focus({preventScroll:true});e.preventDefault();return;}$('minimize').click();}if(e.key==='/'&&!e.target.matches('input,textarea,select')){e.preventDefault();$('query').focus();}});
presentFolderLocation();load();startupRememberedFolder();
setInterval(()=>{if(!document.hidden)load()},3000);
