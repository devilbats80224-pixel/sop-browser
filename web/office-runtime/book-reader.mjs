import {verifiedZip} from './verified-zip.mjs';
const U=new Set(),make=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;};
addEventListener('pagehide',()=>{for(const u of U)URL.revokeObjectURL(u);});
const xml=b=>{
 let text=new TextDecoder('utf-8',{fatal:true}).decode(b);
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
 if(++stats.nodes>50000)throw Error('media-limit');
 if(node.nodeType===3)return document.createTextNode(node.textContent);
 if(node.nodeType!==1)return document.createDocumentFragment();
 if(node.namespaceURI!==svgNS||!svgTags.has(node.localName)){stats.partial=true;return document.createDocumentFragment();}
 const out=document.createElementNS(svgNS,node.localName);
 for(const a of node.attributes)if(svgAttrs.has(a.name)&&a.value.length<=50000&&!/(?:url\(|javascript:|data:|https?:|expression\()/iu.test(a.value))out.setAttribute(a.name,a.value);
 for(const c of node.childNodes)out.append(safeSvg(c,stats));return out;
}
function reconstruct(node,base,zip,stats,rtf=false){
 if(++stats.nodes>50000)throw Error('document-limit');
 if(node.nodeType===3){stats.chars+=node.textContent.length;if(stats.chars>2000000)throw Error('reading-limit');return document.createTextNode(node.textContent);}
 if(node.nodeType!==1)return document.createDocumentFragment();
 const tag=node.localName.toLowerCase();if(node.namespaceURI===svgNS&&tag==='svg')return safeSvg(node,stats);if(blocked.has(tag)){if(['svg','math','video','audio'].includes(tag))stats.partial=true;return document.createDocumentFragment();}
 if(tag==='img'){
  try{
   const src=node.getAttribute('src')||'';
   if(rtf&&/^data:image\/(png|jpeg|gif);base64,[a-z0-9+/=]+$/i.test(src)&&src.length<=16*1024*1024){const im=make('img');im.src=src;im.alt=node.getAttribute('alt')||'原文件圖片';return im;}
   if(!rtf){const name=rel(base,src),bytes=zip.read(name);if(name.endsWith('.svg'))return safeSvg(xml(bytes).documentElement,stats);return localImage(bytes,node.getAttribute('alt')||'原文件圖片');}
  }catch{}
  stats.partial=true;return make('span','（此圖片無法唯讀顯示）');
 }
 const out=make(allowed.has(tag)?tag:'span');
 for(const attr of ['colspan','rowspan']){const v=Number(node.getAttribute(attr));if(Number.isInteger(v)&&v>0&&v<=100)out.setAttribute(attr,String(v));}
 // RTF renderer returns trusted locally constructed text styles. Rebuild
 // only explicit formatting properties; never import script, URL, CSS or
 // active link attributes from document content.
 if(rtf&&node.style)for(const k of ['fontWeight','fontStyle','textDecoration','fontSize','fontFamily','color','backgroundColor','textAlign','marginLeft','marginRight','marginTop','marginBottom','paddingLeft','whiteSpace']){
  const v=node.style[k];if(v&&v.length<200&&!/(?:url\(|expression\(|@import|javascript:)/iu.test(v))out.style[k]=v;
 }
 for(const c of node.childNodes)out.append(reconstruct(c,base,zip,stats,rtf));return out;
}
function epub(bytes){
 const z=verifiedZip(bytes),manifest=xml(z.read('META-INF/container.xml')),root=tags(manifest,'rootfile')[0]?.getAttribute('full-path');
 if(!root)throw Error('missing-spine');
 const opf=xml(z.read(root)),items=new Map(tags(opf,'item').map(i=>[i.getAttribute('id'),i])),spine=tags(opf,'itemref');
 if(!spine.length||spine.length>500)throw Error('spine-limit');
 const stats={nodes:0,chars:0,partial:false},pages=[];
 for(const item of spine){
  const i=items.get(item.getAttribute('idref'));if(!i)throw Error('missing-chapter');
  const name=rel(root,i.getAttribute('href')),mime=i.getAttribute('media-type');
  if(!['application/xhtml+xml','text/html'].includes(mime)){stats.partial=true;continue;}
  const d=xml(z.read(name)),body=tags(d,'body')[0];if(!body)throw Error('missing-body');
  const article=make('article');for(const n of body.childNodes)article.append(reconstruct(n,name,z,stats));pages.push(article);
 }
 if(!pages.length)throw Error('no-chapters');
 return {pages,label:'電子書章節閱讀預覽 · 原始文字、表格及可辨內嵌圖片；不執行指令碼或連結。'+(stats.partial?' 部分特殊媒體未顯示。':' 不完全重現出版排版。')};
}
function script(src){return new Promise((resolve,reject)=>{const s=make('script');s.src=new URL(src,import.meta.url);s.onload=resolve;s.onerror=reject;document.head.append(s);});}
async function rtf(bytes){
 if(bytes.byteLength>12*1024*1024||!/^\s*\{\\rtf\d/u.test(new TextDecoder().decode(bytes.subarray(0,32))))throw Error('rtf-invalid-or-limit');
 await script('./rtf.js/dist/WMFJS.bundle.min.js');await script('./rtf.js/dist/EMFJS.bundle.min.js');await script('./rtf.js/dist/RTFJS.bundle.min.js');
 for(const lib of [window.WMFJS,window.EMFJS,window.RTFJS])lib.loggingEnabled(false);
 const doc=new window.RTFJS.Document(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength));
 const content=await doc.render(),stats={nodes:0,chars:0,partial:false},article=make('article');
 for(const n of content)article.append(reconstruct(n,'',null,stats,true));
 if(!article.textContent.trim()&&!article.querySelector('img'))throw Error('empty-rtf');
 return {pages:[article],label:'RTF 唯讀閱讀預覽 · 保留文字與可讀格式，未執行嵌入物件。'+(stats.partial?' 部分特殊圖片未顯示。':' 不完全重現分頁。')};
}
function splitRow(line){const values=[];let cur='';let esc=false;for(const c of line){if(esc){cur+=c;esc=false;}else if(c==='\\')esc=true;else if(c==='|'){values.push(cur.trim());cur='';}else cur+=c;}if(cur.trim())values.push(cur.trim());return values.slice(1);}
function markdownReading(text,images){
 const root=make('article'),rows=text.split('\n');let table=null,tableRows=0,partial=false;
 for(const raw of rows){
  const line=raw.trim();if(!line){table=null;continue;}
  if(/^\|.*\|$/u.test(line)){
   if(/^\|(?:\s*:?-+:?\s*\|)+$/u.test(line))continue;
   if(!table){table=make('table');root.append(table);}if(++tableRows>10000)throw Error('table-limit');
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
 if(!sheets.length||sheets.length>200)throw Error('numbers-sheet-limit');
 let totalCells=0,totalChars=0,partial=false;
 const boundedText=t=>{if((totalChars+=t.length)>2000000)throw Error('reading-limit');return t;};
 function value(node,depth=0){
  if(!node||node.namespaceURI!==sf||depth>3)throw Error('numbers-cell-type');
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
   if(values.length===1){const v=value(values[0],depth+1);if(v!=='')return v;}
   partial=true;return '（無可讀的已儲存公式結果）';
  }
  if(name==='pm'){
   const options=child(node,sf,'menu-choices'),ref=attr(child(node,sf,'proxied-cell-ref'),sfa,'IDREF');
   const exact=options?[...options.children].filter(e=>e.namespaceURI===sf&&e.localName==='t'&&attr(e,sfa,'ID')===ref):[];
   if(ref&&exact.length===1)return value(exact[0],depth+1);
   partial=true;return '（無法判讀已選選項）';
  }
  partial=true;return '（此儲存格類型未能呈現）';
 }
 function num(raw,max,allowZero=false){if(raw===null||!/^\d+$/u.test(raw))throw Error('numbers-grid-coordinate');const n=Number(raw);if(!Number.isSafeInteger(n)||n<(allowZero?0:1)||n>max)throw Error('numbers-grid-limit');return n;}
 function table(model){
  const grid=child(model,sf,'grid'),data=grid&&child(grid,sf,'datasource');
  if(!data)throw Error('numbers-grid');
  const rows=num(attr(grid,sf,'numrows'),10000),cols=num(attr(grid,sf,'numcols'),256);
  if((totalCells+=rows*cols)>30000)throw Error('numbers-cell-limit');
  if(!child(grid,sf,'rows')||!child(grid,sf,'columns'))throw Error('numbers-grid-axes');
  const cells=new Map();let row=0,col=0;
  for(const node of data.children){
   if(node.namespaceURI!==sf)throw Error('numbers-grid-namespace');
   const ct=attr(node,sf,'ct');
   if(ct!==null){const delta=num(ct,256*rows+256,true);const linear=col+delta;row+=Math.floor(linear/256);col=linear%256;}
   else{col++;if(col===cols){col=0;row++;}}
   if(row>=rows||col>=cols)throw Error('numbers-grid-coordinate');
   const key=row*cols+col;if(cells.has(key))throw Error('numbers-cell-duplicate');
   cells.set(key,{node,text:boundedText(value(node))});
  }
  const section=make('section'),title=attr(model,sf,'name');if(title)section.append(make('h3',boundedText(title)));
  const out=make('table');section.append(out);const covered=new Set();
  for(let r=0;r<rows;r++){
   const tr=make('tr');out.append(tr);
   for(let c=0;c<cols;c++){
    const key=r*cols+c;if(covered.has(key))continue;
    const cell=cells.get(key),td=make('td',cell?.text??'');tr.append(td);
    if(!cell)continue;
    const spans=[['row-span',rows-r],['col-span',cols-c]].map(([k,max])=>attr(cell.node,sf,k)===null?1:num(attr(cell.node,sf,k),max));
    if(spans[0]>1||spans[1]>1){
     for(let rr=r;rr<r+spans[0];rr++)for(let cc=c;cc<c+spans[1];cc++){
      const k=rr*cols+cc;if(k===key)continue;
      const other=cells.get(k);if(covered.has(k)||(other&&other.text))throw Error('numbers-overlapping-cells');covered.add(k);
     }
     if(spans[0]>1)td.rowSpan=spans[0];if(spans[1]>1)td.colSpan=spans[1];
    }
   }
  }
  return section;
 }
 const pages=[];
 for(const sheet of sheets){
  const page=make('article'),name=attr(sheet,ls,'workspace-name');if(name)page.append(make('h2',boundedText(name)));
  for(const layer of sheet.getElementsByTagNameNS(sf,'drawables')){
   for(const item of layer.children){
    if(item.namespaceURI!==sf){partial=true;continue;}
    if(item.localName==='tabular-info'){
     const model=child(item,sf,'tabular-model');if(!model){partial=true;continue;}page.append(table(model));
    }else if(['shape','sticky-note'].includes(item.localName)){
     for(const text of item.getElementsByTagNameNS(sf,'text-body'))for(const paragraph of text.getElementsByTagNameNS(sf,'p'))if(paragraph.textContent.trim())page.append(make('p',boundedText(paragraph.textContent)));
     partial=true; // original shape positions and styles are not reproduced
    }else partial=true;
   }
  }
  if(!page.querySelector('table,p'))throw Error('numbers-no-readable-sheet');pages.push(page);
 }
 return {pages,label:'舊版 Numbers 原文工作表閱讀 · 原始儲存格、已儲存公式結果；不重新計算公式、不重現 Apple 原版面。'+(partial?' 部分圖表、圖形或特殊儲存格未完整呈現。':'')};
}
async function boundedGzip(bytes){
 if(bytes.length>24*1024*1024||bytes[0]!==31||bytes[1]!==139)throw Error('numbers-compressed-index');
 const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
 const chunks=[];let size=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;
  if((size+=value.length)>24*1024*1024)throw Error('numbers-index-limit');chunks.push(value);
 }}finally{await reader.cancel().catch(()=>{});}
 const out=new Uint8Array(size);let offset=0;for(const chunk of chunks){out.set(chunk,offset);offset+=chunk.length;}return out;
}
async function iwork(kind,bytes){
 const z=verifiedZip(bytes);
 // Some older packages carry a genuine multi-page QuickLook PDF. If so
 // it is preferable to a reconstructed reading view; a JPEG thumbnail
 // is not proof of full content and never masquerades as the entire file.
 const pdf=[...z.names].find(n=>/(?:^|\/)QuickLook\/Preview\.pdf$/iu.test(n));
 if(pdf){
  const source=z.read(pdf),lib=await import('../pdf.min.mjs');lib.GlobalWorkerOptions.workerSrc=new URL('../pdf.worker.min.mjs',import.meta.url).href;
  const task=lib.getDocument({data:source,isEvalSupported:false,disableFontFace:false,enableXfa:false});const doc=await task.promise;
  if(doc.numPages<1||doc.numPages>500)throw Error('pdf-limit');
  return {pdf:doc,count:doc.numPages,label:'原文件內嵌的 QuickLook PDF 版面預覽 · 非重新轉檔。'};
 }
 // XML editions can be read directly. Only the actual Numbers root and
 // active sheets qualify; malformed/unsupported editions retain the
 // explicitly incomplete original thumbnail fallback.
 const oldXml=[...z.names].filter(n=>/(?:^|\/)index\.xml(?:\.gz)?$/iu.test(n));
 if(kind==='numbers'&&oldXml.length===1){try{
  const bytes=z.read(oldXml[0]);return legacyNumbers(xml(/\.gz$/iu.test(oldXml[0])?await boundedGzip(bytes):bytes));
 }catch{}}
 let outcome;try{outcome=await new Promise((resolve,reject)=>{const worker=new Worker(new URL('./iwork-reader-worker.mjs',import.meta.url),{type:'module'}),timer=setTimeout(()=>{worker.terminate();reject(Error('reading-timeout'));},15000);
  worker.onmessage=e=>{clearTimeout(timer);worker.terminate();e.data?.ok?resolve(e.data):reject(Error('unreadable-iwork'));};worker.onerror=()=>{clearTimeout(timer);worker.terminate();reject(Error('unreadable-iwork'));};
  const b=bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength);worker.postMessage({kind,bytes:b},[b]);});}
 catch(error){
  // A genuine legacy iWork XML package may contain only its original
  // QuickLook thumbnail, not a full embedded PDF. Show the thumbnail
  // explicitly as incomplete, never claim the document body is decoded.
  const legacy=[...z.names].find(n=>/(?:^|\/)index\.xml(?:\.gz)?$/iu.test(n)),thumbnail=[...z.names].find(n=>/(?:^|\/)QuickLook\/Thumbnail\.jpg$/iu.test(n));
  if(!legacy||!thumbnail)throw error;
  const article=make('article');article.append(localImage(z.read(thumbnail),'原檔內嵌縮圖'));
  return {pages:[article],label:'此舊版 iWork 檔只有可讀的原始內嵌縮圖；尚不能完整呈現正文或工作表。'};
 }
 const {root,partial}=markdownReading(outcome.text,outcome.images);
 return {pages:[root],label:'iWork 原文閱讀預覽 · 按文件順序呈現可讀內文、表格和圖片；並非 Apple 原樣版面。'+((partial||outcome.partial)?' 部分圖片未顯示。':'')};
}
export async function readBook(kind,buffer){const bytes=new Uint8Array(buffer);return kind==='epub'?epub(bytes):kind==='rtf'?rtf(bytes):iwork(kind,bytes);}

// Compatible source-reading fallback for a valid ODF package rejected by
// the native-layout engine. Preserve all readable text, tables, stored
// values, local raster media and presentation ordering; no style/layout
// reconstruction claims and no formula or link execution.
export function readOdf(kind,buffer){
 const z=verifiedZip(new Uint8Array(buffer)),d=xml(z.read('content.xml')),body=tags(d,'body')[0];if(!body)throw Error('missing-body');
 const stats={nodes:0,chars:0,partial:false,cells:0};
 const attr=(n,k)=>[...n.attributes].find(a=>a.localName===k)?.value;
 const repeat=(n,k)=>{const count=Number(attr(n,k)??1);if(!Number.isInteger(count)||count<1||count>100000)throw Error('repeat-limit');return count;};
 function odf(n){
  if(++stats.nodes>100000)throw Error('reading-limit');
  if(n.nodeType===3){stats.chars+=n.textContent.length;if(stats.chars>2000000)throw Error('reading-limit');return document.createTextNode(n.textContent);}
  if(n.nodeType!==1)return document.createDocumentFragment();
  const name=n.localName,ns=n.namespaceURI||'';
  if(['script','scripts','event-listeners','object','object-ole','plugin'].includes(name)){stats.partial=true;return document.createDocumentFragment();}
  if(name==='image'&&ns.includes('drawing')){try{return localImage(z.read(rel('content.xml',attr(n,'href'))));}catch{stats.partial=true;return make('span','（未能顯示內嵌圖片）');}}
  if(name==='s'&&ns.includes('text')){const c=repeat(n,'c');if((stats.chars+=c)>2000000)throw Error('reading-limit');return document.createTextNode(' '.repeat(c));}
  if(name==='tab'&&ns.includes('text'))return document.createTextNode('	');
  if(name==='line-break')return make('br');
  if(name==='table'&&ns.includes('table')){
   const section=make('section'),t=make('table');const title=attr(n,'name');if(title)section.append(make('h3',title));section.append(t);
   for(const row of tags(n,'table-row').filter(r=>{let x=r.parentElement;while(x&&x!==n&&x.localName!=='table')x=x.parentElement;return x===n;})){
    const r=make('tr');for(const c of row.children){
     if(!['table-cell','covered-table-cell'].includes(c.localName))continue;
     const el=make('td');for(const child of c.childNodes)el.append(odf(child));
     if(!el.textContent.trim()&&!el.querySelector('img'))el.textContent=attr(c,'string-value')??attr(c,'value')??attr(c,'date-value')??attr(c,'time-value')??attr(c,'boolean-value')??'';
     const nc=repeat(c,'number-columns-repeated');
     // Repeated blank cells beyond populated region are not content, but
     // populated cells and their exact column positions must be retained.
     if(nc>256)throw Error('table-column-limit');
     for(let j=0;j<nc;j++){if(++stats.cells>100000)throw Error('table-cell-limit');r.append(el.cloneNode(true));}
    }
    const nr=repeat(row,'number-rows-repeated');if(nr>5000||stats.cells+(nr-1)*r.children.length>100000)throw Error('table-row-limit');
    stats.cells+=(nr-1)*r.children.length;for(let j=0;j<nr;j++)t.append(r.cloneNode(true));
   }return section;
  }
  const map={p:'p',h:'h2',list:'ul','list-item':'li',span:'span',a:'span',section:'section',frame:'div','text-box':'div',page:'article'};
  const out=make(map[name]??'div');for(const c of n.childNodes)out.append(odf(c));return out;
 }
 const documentNode=body.children[0];if(!documentNode)throw Error('empty-odf');
 let pages;if(kind==='odp')pages=tags(documentNode,'page').map(n=>odf(n));else{const article=make('article');for(const n of documentNode.childNodes)article.append(odf(n));pages=[article];}
 if(!pages.length||pages.every(n=>!n.textContent.trim()&&!n.querySelector('img')))throw Error('empty-reading');
 return {pages,label:'OpenDocument 原文閱讀預覽 · 此檔案無法完全重現原樣版面；已讀取可辨內文、表格及原始圖片，未執行公式。'+(stats.partial?' 部分特殊媒體未呈現。':'')};
}
