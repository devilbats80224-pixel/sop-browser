import {logicalRuns,gridWindow} from './logical-grid.mjs';
const U=new Set(),make=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;};
addEventListener('pagehide',()=>{for(const u of U)URL.revokeObjectURL(u);});
const xml=b=>{
 let text=typeof b==='string'?b:new TextDecoder('utf-8',{fatal:true}).decode(b);
 // Known XHTML public declarations are external metadata, not content.
 // Remove only the standard fixed W3C XHTML public declaration; reject
 // internal subsets/entities and all other declarations.
 text=text.replace(/<!DOCTYPE\s+html\s+PUBLIC\s+["']-\/\/W3C\/\/DTD XHTML (?:1\.1|1\.0 (?:Strict|Transitional|Frameset))\/\/EN["']\s+["']https?:\/\/www\.w3\.org\/TR\/[A-Za-z0-9/_-]+\.dtd["']\s*>/iu,'');
 if(/<!DOCTYPE|<!ENTITY/iu.test(text))throw Error('unsafe-xml');
 const d=new DOMParser().parseFromString(text,'application/xml');if(d.querySelector('parsererror'))throw Error('invalid-xml');return d;
};
const tags=(d,n)=>[...d.getElementsByTagNameNS('*',n)];
function rel(base,path){
 if(typeof path!=='string'||!path||/^[a-z][a-z0-9+.-]*:/iu.test(path)||path.startsWith('/')||path.includes('\\'))throw Error('external');
 const parts=base.split('/').slice(0,-1);for(const p of decodeURIComponent(path.split('#')[0]).split('/')){
  if(p==='..'){if(!parts.length)throw Error('escape');parts.pop();}else if(p&&p!=='.')parts.push(p);
 }return parts.join('/');
}
function imgType(bytes){
 if(bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff)return 'image/jpeg';
 if(bytes[0]===137&&bytes[1]===80&&bytes[2]===78&&bytes[3]===71)return 'image/png';
 if(bytes[0]===71&&bytes[1]===73&&bytes[2]===70)return 'image/gif';
 if(bytes[0]===82&&bytes[1]===73&&bytes[2]===70&&bytes[3]===70&&bytes[8]===87&&bytes[9]===69&&bytes[10]===66&&bytes[11]===80)return 'image/webp';
 return null;
}
function localImage(bytes,alt='原文件圖片'){
 const type=imgType(bytes);if(!type)throw Error('unsupported-image');
 const url=URL.createObjectURL(new Blob([bytes],{type}));U.add(url);const im=make('img');im.src=url;im.alt=alt;return im;
}
const allowed=new Set('article section div p h1 h2 h3 h4 h5 h6 ul ol li dl dt dd table thead tbody tfoot tr th td strong em b i u s sub sup br hr pre code blockquote span caption figure figcaption'.split(' '));
const blocked=new Set('script style iframe object embed form input button textarea select link meta base video audio svg math'.split(' '));
const svgNS='http://www.w3.org/2000/svg';
const svgTags=new Set('svg g path rect ellipse polygon polyline line circle text tspan'.split(' '));
const svgAttrs=new Set('x y x1 y1 x2 y2 cx cy r rx ry width height viewBox d points transform fill stroke opacity fill-opacity stroke-opacity stroke-width stroke-linecap stroke-linejoin stroke-dasharray font-family font-size font-weight font-style text-anchor'.split(' '));
function safeSvg(node,stats){
 const host=document.createDocumentFragment(),stack=[[node,host]];
 while(stack.length){
  const [part,parent]=stack.pop();
  if(part.nodeType===3){parent.append(document.createTextNode(part.textContent));continue;}
  if(part.nodeType!==1)continue;
  if(part.namespaceURI!==svgNS||!svgTags.has(part.localName)){stats.partial=true;continue;}
  const out=document.createElementNS(svgNS,part.localName);
  for(const a of part.attributes)if(svgAttrs.has(a.name)&&!/(?:url\(|javascript:|data:|https?:|expression\()/iu.test(a.value))out.setAttribute(a.name,a.value);
  parent.append(out);for(const c of [...part.childNodes].reverse())stack.push([c,out]);
 }
 return host;
}
async function localBlobImage(blob,alt,urls){
 const type=imgType(new Uint8Array(await blob.slice(0,12).arrayBuffer()));if(!type)throw Error('unsupported-image');
 const url=URL.createObjectURL(blob.slice(0,blob.size,type));urls.add(url);U.add(url);const im=make('img');im.src=url;im.alt=alt||'原文件圖片';return im;
}
async function reconstruct(node,base,zip,stats,rtf=false,urls=U){
 const host=document.createDocumentFragment(),stack=[[node,host]];
 while(stack.length){
  const [part,parent]=stack.pop();
  if(part.nodeType===3){parent.append(document.createTextNode(part.textContent));continue;}
  if(part.nodeType!==1)continue;
  const tag=part.localName.toLowerCase();if(part.namespaceURI===svgNS&&tag==='svg'){parent.append(safeSvg(part,stats));continue;}
  if(blocked.has(tag)){if(['svg','math','video','audio'].includes(tag))stats.partial=true;continue;}
  if(tag==='img'){
   try{
    const src=part.getAttribute('src')||'';
    if(rtf&&/^data:image\/(png|jpeg|gif);base64,[a-z0-9+/=]+$/i.test(src)){const im=make('img');im.src=src;im.alt=part.getAttribute('alt')||'原文件圖片';parent.append(im);continue;}
    if(!rtf){const name=rel(base,src);if(name.endsWith('.svg'))parent.append(safeSvg(xml(await zip.readText(name)).documentElement,stats));else parent.append(await localBlobImage(await zip.readBlob(name),part.getAttribute('alt'),urls));continue;}
   }catch{}
   stats.partial=true;parent.append(make('span','（此圖片無法唯讀顯示）'));continue;
  }
  const out=make(allowed.has(tag)?tag:'span');
  for(const attr of ['colspan','rowspan']){const v=Number(part.getAttribute(attr));if(Number.isSafeInteger(v)&&v>0)out.setAttribute(attr,String(v));}
  // Rebuild only allowlisted local RTF formatting, never links or active
  // CSS/HTML/document actions. Source text has no arbitrary length cap.
  if(rtf&&part.style)for(const k of ['fontWeight','fontStyle','textDecoration','fontSize','fontFamily','color','backgroundColor','textAlign','marginLeft','marginRight','marginTop','marginBottom','paddingLeft','whiteSpace']){
   const v=part.style[k];if(v&&!/(?:url\(|expression\(|@import|javascript:)/iu.test(v))out.style[k]=v;
  }
  parent.append(out);for(const c of [...part.childNodes].reverse())stack.push([c,out]);
 }
 return host;
}
async function epub(source){
 const {openLocalZip}=await import('../local-zip.mjs'),z=await openLocalZip(source),manifest=xml(await z.readText('META-INF/container.xml')),root=tags(manifest,'rootfile')[0]?.getAttribute('full-path');
 if(!root)throw Error('missing-spine');
 const opf=xml(await z.readText(root)),items=new Map(),spine=tags(opf,'itemref');
 for(const item of tags(opf,'item')){const id=item.getAttribute('id');if(!id||items.has(id))throw Error('duplicate-epub-item');items.set(id,item);}
 if(!spine.length)throw Error('missing-spine');
 const chapters=spine.map(item=>{const hit=items.get(item.getAttribute('idref'));if(!hit)throw Error('missing-chapter');return {name:rel(root,hit.getAttribute('href')),mime:hit.getAttribute('media-type')};});
 if(!chapters.some(x=>['application/xhtml+xml','text/html'].includes(x.mime)))throw Error('no-chapters');
 let current=-1,node=null,urls=new Set(),partial=false;
 const destroy=()=>{for(const u of urls){URL.revokeObjectURL(u);U.delete(u);}urls.clear();node=null;current=-1;};
 const label='電子書章節閱讀預覽 · 原始文字、表格及可辨內嵌圖片；不執行指令碼或連結。';
 async function getPage(i){
  if(!Number.isSafeInteger(i)||i<0||i>=chapters.length)throw Error('invalid-chapter');
  if(i===current&&node)return node;
  destroy();current=i;
  const chapter=chapters[i],article=make('article'),stats={partial:false};
  try{
   if(!['application/xhtml+xml','text/html'].includes(chapter.mime))throw Error('unsupported-chapter');
   const d=xml(await z.readText(chapter.name)),body=tags(d,'body')[0];if(!body)throw Error('missing-body');
   for(const part of body.childNodes)article.append(await reconstruct(part,chapter.name,z,stats,false,urls));
  }catch{stats.partial=true;article.replaceChildren(make('p','此章節因原始內容損毀、格式或裝置讀取失敗，無法完整顯示。'));}
  if(stats.partial){partial=true;article.append(make('p','部分內容未顯示；原檔未變更。'));}
  node=article;return node;
 }
 return {count:chapters.length,getPage,destroy,label:()=>label+(partial?' 部分章節或特殊媒體未顯示。':' 不完全重現出版排版。')};
}
function script(src){return new Promise((resolve,reject)=>{const s=make('script');s.src=new URL(src,import.meta.url);s.onload=resolve;s.onerror=reject;document.head.append(s);});}
async function rtf(bytes){
 if(!/^\s*\{\\rtf\d/u.test(new TextDecoder().decode(bytes.subarray(0,32))))throw Error('rtf-invalid');
 await script('./rtf.js/dist/WMFJS.bundle.min.js');await script('./rtf.js/dist/EMFJS.bundle.min.js');await script('./rtf.js/dist/RTFJS.bundle.min.js');
 for(const lib of [window.WMFJS,window.EMFJS,window.RTFJS])lib.loggingEnabled(false);
 const doc=new window.RTFJS.Document(bytes.byteOffset===0&&bytes.byteLength===bytes.buffer.byteLength?bytes.buffer:bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength));
 const content=await doc.render(),stats={nodes:0,chars:0,partial:false},article=make('article');
 for(const n of content)article.append(await reconstruct(n,'',null,stats,true));
 if(!article.textContent.trim()&&!article.querySelector('img'))throw Error('empty-rtf');
 return {pages:[article],label:'RTF 唯讀閱讀預覽 · 保留文字與可讀格式，未執行嵌入物件。'+(stats.partial?' 部分特殊圖片未顯示。':' 不完全重現分頁。')};
}
function splitRow(line){const values=[];let cur='';let esc=false;for(const c of line){if(esc){cur+=c;esc=false;}else if(c==='\\')esc=true;else if(c==='|'){values.push(cur.trim());cur='';}else cur+=c;}if(cur.trim())values.push(cur.trim());return values.slice(1);}
function markdownReading(text,images){
 const root=make('article'),rows=text.split('\n');let table=null,partial=false;
 for(const raw of rows){
  const line=raw.trim();if(!line){table=null;continue;}
  if(/^\|.*\|$/u.test(line)){
   if(/^\|(?:\s*:?-+:?\s*\|)+$/u.test(line))continue;
   if(!table){table=make('table');root.append(table);}
   const tr=make('tr');for(const s of splitRow(line))tr.append(make('td',s.replace(/<br\s*\/?>/giu,'\n')));table.append(tr);continue;
  }
  table=null;const pic=/^!\[[^\]]*\]\((local-image-\d+)\)$/u.exec(line);
  if(pic){const im=images.find(x=>x.id===pic[1]);try{if(im)root.append(localImage(im.data));else partial=true;}catch{partial=true;}continue;}
  const heading=/^(#{1,6})\s+(.+)$/u.exec(line);root.append(make(heading?'h'+heading[1].length:'p',heading?heading[2]:line));
 }
 return {root,partial};
}
// Legacy Numbers uses active workspace/drawable tables, not the detached
// formatting prototypes. Sparse ct increments use the format's 256-column
// coordinate stride; ordinary sequential cells wrap at the actual row width.
// Format reference: LibreOffice/libetonyek IWORKTabularModelElement.cpp
// (afb28d6c0bf35e79e206a218977227d51cdca3e9), independent JS reader.
function legacyNumbers(d){
 const sf='http://developer.apple.com/namespaces/sf',sfa='http://developer.apple.com/namespaces/sfa',ls='http://developer.apple.com/namespaces/ls';
 const child=(node,ns,name)=>[...node.children].find(e=>e.namespaceURI===ns&&e.localName===name);
 const attr=(node,ns,name)=>node?.getAttributeNS(ns,name)??null;
 const source=d.documentElement;
 if(source.namespaceURI!==ls||source.localName!=='document')throw Error('numbers-legacy-root');
 const workspaces=child(source,ls,'workspace-array');
 if(!workspaces)throw Error('numbers-legacy-workspaces');
 const sheets=[...workspaces.children].filter(e=>e.namespaceURI===ls&&e.localName==='workspace');
 if(!sheets.length)throw Error('numbers-missing-sheet');
 let partial=false;
 function value(node){
  if(!node||node.namespaceURI!==sf)throw Error('numbers-cell-type');
  const name=node.localName;
  if(['g','s','o'].includes(name))return '';
  if(['t','rt'].includes(name)){
   const content=child(node,sf,'ct');if(!content)return '';
   const scalar=attr(content,sfa,'s')??attr(content,sfa,'string');
   if(scalar!==null)return scalar;
   const paragraphs=[...content.getElementsByTagNameNS(sf,'p')];
   if(paragraphs.length)return paragraphs.map(e=>e.textContent).join('\n');
   if(content.textContent.trim()||content.children.length){partial=true;return '（無法呈現此文字儲存格）';}
   return '';
  }
  if(['n','rn','sl','st'].includes(name)){
   const v=attr(node,sf,'v');
   if(v===null)return '';
   if(!/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?$/iu.test(v)||!Number.isFinite(Number(v)))throw Error('numbers-number');
   return v;
  }
  if(['cb','rb'].includes(name)){
   const v=attr(node,sf,'v');
   if(v===null||v==='0'||v==='false')return '☐';
   if(v==='1'||v==='true')return '☑';
   partial=true;return '（未能判讀布林值）';
  }
  if(['d','rd'].includes(name)){
   const v=attr(node,sf,'cell-date');if(v===null)return '';
   if(!/^[-+]?\d+(?:\.\d+)?$/u.test(v))throw Error('numbers-date');
   const date=new Date(Date.UTC(2001,0,1)+Number(v)*1000);
   if(!Number.isFinite(date.getTime()))throw Error('numbers-date');
   return date.toISOString().replace('T',' ').replace(/\.000Z$/u,' UTC').replace(/Z$/u,' UTC');
  }
  if(name==='du'){const v=attr(node,sf,'du');if(v===null)return '';if(!/^[-+]?\d+(?:\.\d+)?$/u.test(v))throw Error('numbers-duration');return v+' 秒';}
  if(name==='f'){
   // Formulas are never parsed/evaluated; expose only the saved result.
   const result=child(node,sf,'r'),values=result?[...result.children].filter(e=>e.namespaceURI===sf&&['rn','rt','rd','rb'].includes(e.localName)):[];
   if(values.length===1){const v=value(values[0]);if(v!=='')return v;}
   partial=true;return '（無可讀的已儲存公式結果）';
  }
  if(name==='pm'){
   const options=child(node,sf,'menu-choices'),ref=attr(child(node,sf,'proxied-cell-ref'),sfa,'IDREF');
   const exact=options?[...options.children].filter(e=>e.namespaceURI===sf&&e.localName==='t'&&attr(e,sfa,'ID')===ref):[];
   if(ref&&exact.length===1)return value(exact[0]);
   partial=true;return '（無法判讀已選選項）';
  }
  partial=true;return '（此儲存格類型未能呈現）';
 }
 function num(raw,max,allowZero=false){if(raw===null||!/^\d+$/u.test(raw))throw Error('numbers-grid-coordinate');const n=Number(raw);if(!Number.isSafeInteger(n)||n<(allowZero?0:1)||n>max)throw Error('numbers-grid-limit');return n;}
 function table(model){
  const grid=child(model,sf,'grid'),data=grid&&child(grid,sf,'datasource');
  if(!data)throw Error('numbers-grid');
  const rows=num(attr(grid,sf,'numrows'),Math.floor(Number.MAX_SAFE_INTEGER/256)-1),cols=num(attr(grid,sf,'numcols'),256);
  if(!child(grid,sf,'rows')||!child(grid,sf,'columns'))throw Error('numbers-grid-axes');
  const cells=new Map();let row=0,col=0;
  for(const node of data.children){
   if(node.namespaceURI!==sf)throw Error('numbers-grid-namespace');
   const ct=attr(node,sf,'ct');
   if(ct!==null){const delta=num(ct,256*rows+256,true);const linear=col+delta;row+=Math.floor(linear/256);col=linear%256;}
   else{col++;if(col===cols){col=0;row++;}}
   if(row>=rows||col>=cols)throw Error('numbers-grid-coordinate');
   const key=row+','+col;if(cells.has(key))throw Error('numbers-cell-duplicate');
   cells.set(key,{node,row,col,text:value(node)});
  }
  const section=make('section'),title=attr(model,sf,'name');if(title)section.append(make('h3',title));
  const merges=[];
  for(const cell of cells.values()){
   const {row:r,col:c}=cell,spans=[['row-span',rows-r],['col-span',cols-c]].map(([k,max])=>attr(cell.node,sf,k)===null?1:num(attr(cell.node,sf,k),max));
   if(spans[0]>1||spans[1]>1){
    const m={r,c,endR:r+spans[0],endC:c+spans[1],cell};
    if(merges.some(x=>x.r<m.endR&&x.endR>m.r&&x.c<m.endC&&x.endC>m.c))throw Error('numbers-overlapping-cells');
    for(const other of cells.values())if(other!==cell&&other.text&&other.row>=m.r&&other.row<m.endR&&other.col>=m.c&&other.col<m.endC)throw Error('numbers-overlapping-cells');
    merges.push(m);
   }
  }
  appendLogicalGrid(section,rows,cols,(r,c,rw,cw)=>{
   const m=merges.find(x=>r>=x.r&&r<x.endR&&c>=x.c&&c<x.endC);
   if(m){const firstR=Math.max(m.r,rw.start),firstC=Math.max(m.c,cw.start);if(r!==firstR||c!==firstC)return null;
    const td=make('td',m.cell.text);td.rowSpan=Math.max(1,Math.min(m.endR,rw.end)-r);td.colSpan=Math.max(1,Math.min(m.endC,cw.end)-c);return td;}
   return make('td',cells.get(r+','+c)?.text??'');
  });
  return section;
 }
 const pages=[];
 for(const sheet of sheets){
  const page=make('article'),name=attr(sheet,ls,'workspace-name');if(name)page.append(make('h2',name));
  for(const layer of sheet.getElementsByTagNameNS(sf,'drawables')){
   for(const item of layer.children){
    if(item.namespaceURI!==sf){partial=true;continue;}
    if(item.localName==='tabular-info'){
     const model=child(item,sf,'tabular-model');if(!model){partial=true;continue;}page.append(table(model));
    }else if(['shape','sticky-note'].includes(item.localName)){
     for(const text of item.getElementsByTagNameNS(sf,'text-body'))for(const paragraph of text.getElementsByTagNameNS(sf,'p'))if(paragraph.textContent.trim())page.append(make('p',paragraph.textContent));
     partial=true; // original shape positions and styles are not reproduced
    }else partial=true;
   }
  }
  if(!page.querySelector('table,p'))throw Error('numbers-no-readable-sheet');pages.push(page);
 }
 return {pages,label:'舊版 Numbers 原文工作表閱讀 · 原始儲存格、已儲存公式結果；不重新計算公式、不重現 Apple 原版面。'+(partial?' 部分圖表、圖形或特殊儲存格未完整呈現。':'')};
}
async function iwork(kind,source){
 const {openLocalZip,gzipText}=await import('../local-zip.mjs'),z=await openLocalZip(source);
 // Prefer a real original embedded QuickLook PDF, using the same native
 // range reader as ordinary PDF. No file-wide byte copy or page cap.
 const pdf=[...z.names].find(n=>/(?:^|\/)QuickLook\/Preview\.pdf$/iu.test(n));
 if(pdf){
  const blob=await z.readBlob(pdf,'application/pdf'),lib=await import('../pdf.min.mjs'),{localPdfRange}=await import('../local-pdf-range.mjs');
  lib.GlobalWorkerOptions.workerSrc=new URL('../pdf.worker.min.mjs',import.meta.url).href;
  let task;task=lib.getDocument({range:localPdfRange(blob,lib.PDFDataRangeTransport,()=>task?.destroy()),disableStream:true,disableAutoFetch:true,isEvalSupported:false,disableFontFace:false,enableXfa:false});
  const doc=await task.promise;if(!Number.isSafeInteger(doc.numPages)||doc.numPages<1){await task.destroy();throw Error('empty-pdf');}
  return {pdf:doc,count:doc.numPages,label:'原文件內嵌的 QuickLook PDF 版面預覽 · 非重新轉檔。'};
 }
 const oldXml=[...z.names].filter(n=>/(?:^|\/)index\.xml(?:\.gz)?$/iu.test(n));
 if(kind==='numbers'&&oldXml.length===1){try{
  return legacyNumbers(xml(/\.gz$/iu.test(oldXml[0])?await gzipText(await z.readBlob(oldXml[0])):await z.readText(oldXml[0])));
 }catch{}}
 let outcome;try{outcome=await new Promise((resolve,reject)=>{
  const worker=new Worker(new URL('./iwork-reader-worker.mjs',import.meta.url),{type:'module'});
  const close=()=>{worker.terminate();removeEventListener('pagehide',cancel);};
  const cancel=()=>{close();reject(Error('reading-cancelled'));};addEventListener('pagehide',cancel,{once:true});
  worker.onmessage=e=>{close();e.data?.ok?resolve(e.data):reject(Error('unreadable-iwork'));};
  worker.onerror=()=>{close();reject(Error('unreadable-iwork'));};worker.postMessage({kind,source});});
 }catch(error){
  if(error.message==='reading-cancelled')throw error;
  const legacy=[...z.names].find(n=>/(?:^|\/)index\.xml(?:\.gz)?$/iu.test(n)),thumbnail=[...z.names].find(n=>/(?:^|\/)QuickLook\/Thumbnail\.jpg$/iu.test(n));
  if(!legacy||!thumbnail)throw error;
  const article=make('article');article.append(await localBlobImage(await z.readBlob(thumbnail),'原檔內嵌縮圖',U));
  return {pages:[article],label:'此舊版 iWork 檔只有可讀的原始內嵌縮圖；尚不能完整呈現正文或工作表。'};
 }
 const {root,partial}=markdownReading(outcome.text,outcome.images);
 return {pages:[root],label:'iWork 原文閱讀預覽 · 按文件順序呈現可讀內文、表格和圖片；並非 Apple 原樣版面。'+((partial||outcome.partial)?' 部分原始內容未顯示。':'')};
}
export async function readBook(kind,source){if(kind==='epub')return epub(source);return kind==='rtf'?rtf(new Uint8Array(await source.arrayBuffer())):iwork(kind,source);}

// Compatible source-reading fallback for a valid ODF package rejected by
// the native-layout engine. Preserve all readable text, tables, stored
// values, local raster media and presentation ordering; no style/layout
// reconstruction claims and no formula or link execution.
export async function readOdf(kind,source){
 const {openLocalZip}=await import('../local-zip.mjs'),z=await openLocalZip(source),d=xml(await z.readText('content.xml')),body=tags(d,'body')[0];if(!body)throw Error('missing-body');
 const stats={partial:false},urls=new Set(),gridFactories=new WeakMap();
 const attr=(n,k)=>[...n.attributes].find(a=>a.localName===k)?.value;
 const repeat=(n,k)=>{const raw=attr(n,k)??'1';if(!/^\d+$/u.test(raw))throw Error('invalid-repeat');const count=Number(raw);if(!Number.isSafeInteger(count)||count<1)throw Error('invalid-repeat');return count;};
 async function odf(n){
  if(n.nodeType===3)return document.createTextNode(n.textContent);
  if(n.nodeType!==1)return document.createDocumentFragment();
  const name=n.localName,ns=n.namespaceURI||'';
  if(['script','scripts','event-listeners','object','object-ole','plugin'].includes(name)){stats.partial=true;return document.createDocumentFragment();}
  if(name==='image'&&ns.includes('drawing')){try{return await localBlobImage(await z.readBlob(rel('content.xml',attr(n,'href'))),null,urls);}catch{stats.partial=true;return make('span','（未能顯示內嵌圖片）');}}
  if(name==='s'&&ns.includes('text'))return document.createTextNode(' '.repeat(repeat(n,'c')));
  if(name==='tab'&&ns.includes('text'))return document.createTextNode('\t');
  if(name==='line-break')return make('br');
  if(name==='table'&&ns.includes('table')){
   const section=make('section'),title=attr(n,'name');if(title)section.append(make('h3',title));
   const rows=[];for(const row of tags(n,'table-row').filter(r=>{let x=r.parentElement;while(x&&x!==n&&x.localName!=='table')x=x.parentElement;return x===n;})){
    const cells=[];for(const c of row.children){
     if(!['table-cell','covered-table-cell'].includes(c.localName))continue;
     const el=make('td');for(const child of c.childNodes)el.append(await odf(child));
     if(!el.textContent.trim()&&!el.querySelector('img'))el.textContent=attr(c,'string-value')??attr(c,'value')??attr(c,'date-value')??attr(c,'time-value')??attr(c,'boolean-value')??'';
     cells.push({el,count:repeat(c,'number-columns-repeated')});
    }
    rows.push({cells:logicalRuns(cells,x=>x.count),count:repeat(row,'number-rows-repeated')});
   }
   const model=logicalRuns(rows,x=>x.count),cols=rows.reduce((max,row)=>Math.max(max,row.cells.total),0);
   if(model.total&&cols){const populate=host=>appendLogicalGrid(host,model.total,cols,(r,c)=>{const cell=model.at(r).cells.at(c);return cell?cloneReadingCell(cell.el):make('td');});gridFactories.set(section,populate);populate(section);}
   return section;
  }
  const map={p:'p',h:'h2',list:'ul','list-item':'li',span:'span',a:'span',section:'section',frame:'div','text-box':'div',page:'article'};
  const out=make(map[name]??'div');for(const c of n.childNodes)out.append(await odf(c));return out;
 }
 function cloneReadingCell(node){
  if(node.nodeType!==1)return node.cloneNode(true);
  const out=node.cloneNode(false),grid=gridFactories.get(node);
  if(grid){for(const child of node.children)if(child.localName==='h3')out.append(child.cloneNode(true));gridFactories.set(out,grid);grid(out);return out;}
  for(const child of node.childNodes)out.append(cloneReadingCell(child));return out;
 }
 const documentNode=body.children[0];if(!documentNode)throw Error('empty-odf');
 let pages;if(kind==='odp'){pages=[];for(const n of tags(documentNode,'page'))pages.push(await odf(n));}else{const article=make('article');for(const n of documentNode.childNodes)article.append(await odf(n));pages=[article];}
 if(!pages.length||pages.every(n=>!n.textContent.trim()&&!n.querySelector('img,table')))throw Error('empty-reading');
 return {pages,destroy:()=>{for(const u of urls){URL.revokeObjectURL(u);U.delete(u);}urls.clear();},label:'OpenDocument 原文閱讀預覽 · 此檔案無法完全重現原樣版面；已讀取可辨內文、表格及原始圖片，未執行公式。'+(stats.partial?' 部分特殊媒體未呈現。':'')};
}
// Use actual viewport/legible type to choose the INITIAL rendering window,
// not document eligibility; exact direct row/column jump plus previous/next
// windows makes the complete logical source reachable.
function appendLogicalGrid(section,rowCount,colCount,cellAt){
 const t=make('table'),controls=make('div');controls.className='logical-grid-controls';
 const style=getComputedStyle(document.body),font=parseFloat(style.fontSize)||16,line=parseFloat(style.lineHeight)||font*1.2;
 const rows=Math.max(1,Math.ceil(window.innerHeight/line)),cols=Math.max(1,Math.ceil(window.innerWidth/(font*2)));
 let row=0,col=0;const ri=make('input'),ci=make('input'),info=make('span');
 for(const [input,max,label] of [[ri,rowCount,'列'],[ci,colCount,'欄']]){input.type='number';input.min='1';input.max=String(max);input.step='1';input.value='1';input.setAttribute('aria-label',label+'起點');}
 const render=()=>{
  const rw=gridWindow(rowCount,row,rows),cw=gridWindow(colCount,col,cols),fragment=document.createDocumentFragment();
  for(let r=rw.start;r<rw.end;r++){const tr=make('tr');for(let c=cw.start;c<cw.end;c++){const cell=cellAt(r,c,rw,cw);if(cell)tr.append(cell);}fragment.append(tr);}
  t.replaceChildren(fragment);ri.value=String(row+1);ci.value=String(col+1);info.textContent='列 '+(rw.start+1)+'–'+rw.end+' / '+rowCount+'；欄 '+(cw.start+1)+'–'+cw.end+' / '+colCount;
 };
 const button=(label,change)=>{const b=make('button',label);b.type='button';b.addEventListener('click',()=>{change();render();});return b;};
 ri.addEventListener('change',()=>{const n=Number(ri.value);if(Number.isSafeInteger(n)&&n>=1&&n<=rowCount){row=n-1;render();}else ri.value=String(row+1);});
 ci.addEventListener('change',()=>{const n=Number(ci.value);if(Number.isSafeInteger(n)&&n>=1&&n<=colCount){col=n-1;render();}else ci.value=String(col+1);});
 controls.append(button('上方列',()=>row=Math.max(0,row-rows)),ri,button('下方列',()=>row=Math.min(rowCount-1,row+rows)),button('左方欄',()=>col=Math.max(0,col-cols)),ci,button('右方欄',()=>col=Math.min(colCount-1,col+cols)),info);
 if(rowCount>rows||colCount>cols)section.append(controls);
 section.append(t);render();
}
