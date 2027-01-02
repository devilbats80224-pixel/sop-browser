'use strict';
// Local File handles and ZIP reads never pass through the network.
window.SopLocal=(()=>{
 const MAX_FILE=128*1024*1024,MAX_XML=24*1024*1024;
 const textKinds=new Set(['txt','md','csv','tsv','log','json','xml','yaml','yml']);
 const MAX_TEXT=2*1024*1024;
 const listOnly=new Set();
 const advancedKinds=new Set(['doc','ppt','xls','odt','ods','odp','docm','pptm','xlsm','rtf','epub','pages','numbers']);
 const kinds=new Set(['pdf','docx','pptx','xlsx',...textKinds,...advancedKinds,...listOnly]);
 const end=tag=>tag.split(':').at(-1);
 const matches=(n,tag)=>Array.from(n?.getElementsByTagNameNS('*',tag)||[]);
 const children=(n,tag)=>Array.from(n?.children||[]).filter(x=>!tag||x.localName===tag);
 const desc=(n,tag)=>matches(n,tag)[0];
 const txt=(n,sep='')=>[...matches(n,'t'),...matches(n,'instrText')].map(t=>t.textContent).join(sep);
 const parse=(str)=>{
  if(/<!DOCTYPE|<!ENTITY/i.test(str))throw Error('不接受含外部宣告的文件');
  const doc=new DOMParser().parseFromString(str,'application/xml');
  if(doc.querySelector('parsererror'))throw Error('文件 XML 不完整');
  return doc;
 };
 async function digest(file){
  const sha=await crypto.subtle.digest('SHA-256',await file.arrayBuffer());
  return [...new Uint8Array(sha)].map(x=>x.toString(16).padStart(2,'0')).join('');
 }
 function supported(file){return !file.name.startsWith('~$')&&file.name.includes('.')&&kinds.has(file.name.split('.').at(-1).toLowerCase());}
 function previewStatus(file,k){
  if(listOnly.has(k))return 'unsupported';
  if(file.size>(textKinds.has(k)?MAX_TEXT:MAX_FILE))return textKinds.has(k)?'text-limit':'size-limit';
  return file.size?'ready':'empty';
 }
 // Iterative DFS preserves the real tree without consuming one JS call stack
 // frame per filesystem level. Exact filesystem handle access remains read-only.
 async function* walk(dir,parents=[]){
  const iterate=handle=>{const entries=handle.entries();return entries[Symbol.asyncIterator]?.()||entries[Symbol.iterator]();};
  const stack=[{parents,entries:iterate(dir)}];
  try{
   while(stack.length){
    const frame=stack.at(-1),next=await frame.entries.next();
    if(next.done){stack.pop();continue;}
    const [name,entry]=next.value;
    if(!name||name.startsWith('.')||name.startsWith('~$')||name.includes('\\')||name.includes('/'))continue;
    const pieces=[...frame.parents,name];
    if(entry.kind==='directory'){
     yield {path:pieces.join('/'),directory:true};
     stack.push({parents:pieces,entries:iterate(entry)});
    }else if(entry.kind==='file'&&kinds.has(name.split('.').at(-1).toLowerCase())){
     try{const file=await entry.getFile();if(supported(file))yield {path:pieces.join('/'),file};}
     catch(e){if(e.name!=='NotFoundError')throw e;}
    }
   }
  }finally{for(const frame of stack.reverse())await frame.entries.return?.();}
 }
 // Per-user-open current file proof. A scan's path/size/time stamp is
 // only an index optimization, never a current-content proof.
 async function verifyPreviewSource(root,entry,active){
  const parts=typeof entry?.path==='string'?entry.path.split('/'):[];
  if(root?.kind!=='directory'||entry.preview!=='ready'||typeof active!=='function'||
     !parts.length||parts.some(x=>!x||x.startsWith('.')||x.startsWith('~$')||x.includes('\\'))||/^[A-Za-z]:$/.test(parts[0]))throw Error('無法核對目前檔案位置。');
  let handle=root;
  for(const [i,name] of parts.entries()){
   if(!active())return null;
   const kind=i===parts.length-1?'file':'directory',method=kind==='file'?'getFileHandle':'getDirectoryHandle';
   let next;
   if(typeof handle[method]==='function')next=await handle[method](name,{create:false});
   else{
    // A supported legacy directory handle can enumerate only this
    // exact level; never read sibling files or traverse parent paths.
    for await(const [label,child] of handle.entries()){
     if(!active())return null;
     if(label===name){if(next)throw Error('無法核對唯一檔案。');next=child;}
    }
   }
   if(!active())return null;
   if(next?.kind!==kind||next.name!==name)throw Error('找不到目前原檔。');
   handle=next;
  }
  const file=await handle.getFile();
  if(!active())return null;
  const kind=file.name.split('.').at(-1).toLowerCase();
  if(file.name!==parts.at(-1)||kind!==entry.kind||!supported(file)||previewStatus(file,kind)!=='ready')throw Error('目前原檔已改變或不再支援預覽。');
  const id=kind+'-'+await digest(file);
  if(!active())return null;
  return {id,file,stamp:entry.path+'|'+file.size+'|'+file.lastModified};
 }
 // Only the browser-provided relative root name is observable. Do not
 // derive a disk/drive/parent path or accept a mixed file selection.
 function folderRootName(files){
  let root=null;
  for(const file of files){
   const value=file?.webkitRelativePath;
   if(typeof value!=='string')return null;
   const parts=value.split('/');
   if(parts.length<2||parts.some(p=>!p||p==='.'||p==='..'||p.includes('\\'))||/^[A-Za-z]:$/.test(parts[0]))return null;
   if(root!==null&&root!==parts[0])return null;
   root=parts[0];
  }
  return root;
 }
 function directoryPickerOptions(handle=null){
  if(handle===null)return {mode:'read'};
  if(handle?.kind!=='directory'||typeof handle.entries!=='function')throw TypeError('Expected current directory handle');
  return {mode:'read',startIn:handle};
 }
 function snapshots(files){
  const folders=new Set(),documents=[];
  for(const file of files){
   const parts=(file.webkitRelativePath||file.name).split('/').slice(file.webkitRelativePath?1:0);
   if(parts.some(x=>x.startsWith('.')||x.startsWith('~$')))continue;
   for(let n=1;n<parts.length;n++)folders.add(parts.slice(0,n).join('/'));
   if(supported(file))documents.push({path:parts.join('/'),file});
  }
  return [...[...folders].map(path=>({path,directory:true})),...documents];
 }
 async function zip(file){
  const raw=await file.arrayBuffer(),view=new DataView(raw),bytes=new Uint8Array(raw);
  const u16=p=>view.getUint16(p,true),u32=p=>view.getUint32(p,true);
  let end=-1;
  for(let p=raw.byteLength-22;p>=Math.max(0,raw.byteLength-65557);p--){
   if(u32(p)===0x06054b50&&p+22+u16(p+20)===raw.byteLength){end=p;break;}
  }
  if(end<0||u16(end+4)||u16(end+6)||u16(end+8)!==u16(end+10))throw Error('不是可讀取的標準 Office 檔');
  const total=u16(end+10),limit=u32(end+12)+u32(end+16),tbl=new Map();
  if(total>20000||limit>end)throw Error('Office 壓縮索引太大或無效');
  const utf8=new TextDecoder('utf-8',{fatal:true});
  for(let p=u32(end+16),i=0;i<total;i++){
   if(p+46>limit||u32(p)!==0x02014b50)throw Error('壓縮索引不完整');
   const n=u16(p+28),x=u16(p+30),c=u16(p+32);
   if(p+46+n+x+c>limit)throw Error('壓縮項目超出索引');
   const name=utf8.decode(bytes.subarray(p+46,p+46+n));
   if(tbl.has(name))throw Error('壓縮檔中有重複文件');
   tbl.set(name,{flags:u16(p+8),method:u16(p+10),packed:u32(p+20),size:u32(p+24),off:u32(p+42)});
   p+=46+n+x+c;
  }
  return {names:[...tbl.keys()],async xml(name){
   const x=tbl.get(name);
   if(!x||x.flags&1||x.size>MAX_XML||x.off+30>end||u32(x.off)!==0x04034b50)throw Error('檔案不完整、已加密或內容太大');
   const p=x.off+30+u16(x.off+26)+u16(x.off+28);
   if(p+x.packed>end||x.packed>MAX_XML+65536)throw Error('不接受異常壓縮資料');
   const data=bytes.subarray(p,p+x.packed);
   if(x.method===0&&data.length===x.size)return parse(utf8.decode(data));
   if(x.method!==8)throw Error('不支援這種 Office 壓縮格式');
   let count=0; const pieces=[];
   const stream=new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
   try{
    for(;;){const r=await stream.read();if(r.done)break;count+=r.value.length;if(count>x.size||count>MAX_XML)throw Error('檔案解壓後過大');pieces.push(r.value);}
   }finally{await stream.cancel().catch(()=>{});}
   if(count!==x.size)throw Error('XML 長度不符');
   return parse(await new Blob(pieces).text());
  }};
 }
 const pageNo=s=>Number(s.match(/(\d+)\.xml$/)?.[1]||0);
 const names=(z,rule)=>z.names.filter(s=>rule.test(s)).sort((a,b)=>pageNo(a)-pageNo(b));
 // XLSX worksheet coordinates are bounded by the actual SpreadsheetML grid
 // (XFD, 1,048,576), not an arbitrary preview window. Reject malformed refs.
 const col=ref=>{
  const m=/^([A-Z]{1,3})([1-9][0-9]*)$/u.exec(ref);if(!m)return null;
  const index=[...m[1]].reduce((a,c)=>a*26+c.charCodeAt(0)-64,0)-1;
  return index<16384&&Number(m[2])<=1048576?index:null;
 };
 function officeCoverage(){
  const flags=new Set();
  return {flags,done(data){return {...data,coverage:[...flags].sort(),limited:!!flags.size};}};
 }
 async function office(file,kind){
  const z=await zip(file),check=officeCoverage();
  if(kind==='docx'){
   const body=desc(await z.xml('word/document.xml'),'body');
   if(!body)throw Error('找不到文件正文');
   if(['drawing','pict','altChunk'].some(key=>desc(body,key)))check.flags.add('word-graphics');
   const blocks=[];
   for(const n of children(body)){
    if(n.localName==='p'){
     const t=txt(n);
     if(t.trim()){
      const value=t, runs=children(n,'r').map(run=>{
       const b=children(children(run,'rPr')[0]??run,'b')[0];
       return {text:txt(run),bold:!!b&&![...b.attributes].some(a=>a.localName==='val'&&/^(false|0|off)$/i.test(a.value))};
      });
      blocks.push({type:'p',text:value,...(runs.some(r=>r.bold)&&runs.map(r=>r.text).join('')===value?{runs}:{})});
     }
    }
    if(n.localName==='tbl'){
     const rows=children(n,'tr'),keep=[];
     for(const tr of rows){
      const cells=children(tr,'tc');
      keep.push(cells.map(td=>txt(td,' ')));
     }
     blocks.push({type:'table',rows:keep});
    }
   }
   return check.done({blocks});
  }
  if(kind==='pptx'){
   const files=names(z,/^ppt\/slides\/slide\d+\.xml$/),slides=[];
   for(const source of files){
    const doc=await z.xml(source),lines=[];
    if(desc(doc,'pic')||desc(doc,'graphicFrame'))check.flags.add('slide-graphics');
    for(const para of matches(doc,'p')){
     const text=txt(para);
     if(!text.trim())continue;
     lines.push(text);
    }
    slides.push({number:pageNo(source),lines});
   }
   return check.done({slides});
  }
  const sheetFiles=names(z,/^xl\/worksheets\/sheet\d+\.xml$/),book=await z.xml('xl/workbook.xml');
  const relations=new Map();
  if(z.names.includes('xl/_rels/workbook.xml.rels')){
   for(const r of matches(await z.xml('xl/_rels/workbook.xml.rels'),'Relationship')){
    const target=r.getAttribute('Target')||'';
    const path=target.startsWith('/xl/')?target.slice(1):'xl/'+target;
    if(r.getAttribute('TargetMode')!=='External'&&sheetFiles.includes(path))relations.set(r.getAttribute('Id'),path);
   }
  }
  const tabs=new Map();
  for(const t of matches(book,'sheet')){
   const id=Array.from(t.attributes).find(x=>x.localName==='id')?.value;
   if(relations.has(id))tabs.set(relations.get(id),t.getAttribute('name'));
  }
  const ordered=[...new Set([...tabs.keys(),...sheetFiles])];
  const shared=z.names.includes('xl/sharedStrings.xml')?matches(await z.xml('xl/sharedStrings.xml'),'si').map(x=>txt(x)):[];
  const sheets=[];
  for(const path of ordered){
   const full=matches(desc(await z.xml(path),'sheetData'),'row'),sheetFlags=new Set();
   const rows=[];
   for(const r of full){
    const line=[],cells=children(r,'c'),occupied=new Set();
    for(const [i,c] of cells.entries()){
     const j=c.getAttribute('r')?col(c.getAttribute('r')):i;
     if(j===null||j>=16384||occupied.has(j)){sheetFlags.add('invalid-cell');continue;}
     occupied.add(j);
     let v=desc(c,'v')?.textContent||'';
     if(c.getAttribute('t')==='s'){
      const idx=Number(v);
      if(!/^\+?[0-9]+$/u.test(v.trim())||!Number.isSafeInteger(idx)||idx<0||idx>=shared.length){sheetFlags.add('shared-string');v='';}
      else v=shared[idx];
     }else if(c.getAttribute('t')==='inlineStr')v=txt(c);
     else if(desc(c,'f')&&!v)v='（未儲存計算結果）';
     while(line.length<=j)line.push('');line[j]=v;
    }
    rows.push(line);
   }
   for(const flag of sheetFlags)check.flags.add(flag);
   sheets.push({name:tabs.get(path)||'工作表 '+pageNo(path),rows,limited:!!sheetFlags.size,coverage:[...sheetFlags].sort()});
  }
  return check.done({sheets});
 }
 async function text(file,legacy=false){
  if(file.size>MAX_TEXT)throw Error('純文字預覽上限為 2 MiB');
  const bytes=new Uint8Array(await file.arrayBuffer());
  const encoding=bytes[0]===0xff&&bytes[1]===0xfe?'utf-16le':bytes[0]===0xfe&&bytes[1]===0xff?'utf-16be':'utf-8';
  const unsafe=value=>/[\x00-\x08\x0b\x0e-\x1f\x7f]/.test(value);
  let value;
  try{value=new TextDecoder(encoding,{fatal:true}).decode(bytes);}
  catch{
   const canRetry=encoding==='utf-8'&&!(bytes[0]===0xef&&bytes[1]===0xbb&&bytes[2]===0xbf)&&!bytes.some(b=>b<0x09||b===0x0b||(b>=0x0e&&b<=0x1f)||b===0x7f);
   if(!legacy||!canRetry)throw Object.assign(Error('無法讀取純文字；請使用 UTF-8 或含 BOM 的 UTF-16。'),{big5:canRetry});
   try{value=new TextDecoder('big5',{fatal:true}).decode(bytes);if(unsafe(value))throw Error();}
   catch{throw Error('Big5／CP950 無法解碼這份文件。');}
   return {text:value,encoding:'big5'};
  }
  if(unsafe(value))throw Error('無法讀取純文字；文件含有不支援的控制字元。');
  return {text:value};
 }
 function rememberDirectorySupported(env){return typeof env?.showDirectoryPicker==="function"&&typeof env?.indexedDB!=="undefined";}
 function folderHintName(value){return typeof value==="string"&&value.length<=255&&value.trim()&&value!=="."&&value!==".."&&!/[\\/\x00-\x1f\x7f]/u.test(value)?value:null;}
 // A manually supplied location is a private display label, never a file URL or access grant.
 function manualFolderPath(value){
  if(typeof value!=='string'||!value||value.length>4096||/[\x00-\x1f\x7f]/u.test(value)||value!==value.trim())return null;
  const posix=value.startsWith('/')&&!value.startsWith('//');
  const drive=/^[A-Za-z]:[\\/]/u.test(value);
  const unc=/^\\\\[^\\/]+[\\/][^\\/]+(?:[\\/]|$)/u.test(value);
  if(!posix&&!drive&&!unc)return null;
  if(value.split(/[\\/]/u).some(part=>part==='.'||part==='..'))return null;
  return value;
 }
 // Files app labels are user assertions, never OS paths or access grants.
 const mobileLocationProviders=Object.freeze({icloud:'iCloud Drive',iphone:'我的 iPhone',ipad:'我的 iPad',other:''});
 function mobileFolderLocation(provider,value,root){
  if(!Object.hasOwn(mobileLocationProviders,provider)||!folderHintName(root)||typeof value!=='string'||!value||value.length>1024||value!==value.trim()||/[:\\\x00-\x1f\x7f]/u.test(value))return null;
  const parts=value.split(/[／/]/u);
  if(parts.some(p=>!folderHintName(p)||p!==p.trim())||parts.at(-1)!==root||(provider==='other'&&parts.length<2))return null;
  return [...(provider==='other'?[]:[mobileLocationProviders[provider]]),...parts].join('／');
 }
 return {mobileFolderLocation,manualFolderPath,rememberDirectorySupported,folderHintName,walk,snapshots,verifyPreviewSource,folderRootName,directoryPickerOptions,digest,office,text,previewStatus,isAdvanced:k=>advancedKinds.has(k),isText:k=>textKinds.has(k)};
})();
