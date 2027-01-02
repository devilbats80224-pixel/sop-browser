import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {test} from 'node:test';
import {Blob} from 'node:buffer';
import {localPdfRange} from '../web/local-pdf-range.mjs';
const program=readFileSync(new URL('../web/mobile-pdf.mjs',import.meta.url),'utf8')
 .replace(/^import[^\n]+\n/gmu,'')
 .replace(/^GlobalWorkerOptions[^\n]+\n/mu,'')
 .replace('export async function mountPdf','async function mountPdf')+'\nmountPdf;';

async function harness({decode=()=>Promise.resolve()}={}){
 const widgets=[],channels=[],cbs=new Map();let clock=0,id=0;
 function element(tag){
  const o={tag,dataset:{},events:{},children:[],parentNode:null,hidden:false,clientWidth:360,clientHeight:640,
   style:{setProperty(name,value){this[name]=String(value);}},offsetTop:0,classList:{toggle(){}},
   append(...nodes){for(const node of nodes)this.insertBefore(node,null);},
   prepend(node){this.insertBefore(node,this.children[0]??null);},
   insertBefore(node,anchor){
    if(anchor===node)return node;
    if(anchor!==null&&!this.children.includes(anchor))throw Error('Not a child of this element');
    if(node.parentNode)node.remove();
    this.children.splice(anchor===null?this.children.length:this.children.indexOf(anchor),0,node);
    node.parentNode=this;node.removed=false;return node;
   },
   setAttribute(k,v){this[k]=String(v);},
   toggleAttribute(k,force=!Object.hasOwn(this,k)){
    if(force)this.setAttribute(k,'');
    else this.removeAttribute(k);
    return force;
   },
   removeAttribute(k){delete this[k];},
   complete:tag==='img',naturalWidth:tag==='img'?500:0,naturalHeight:tag==='img'?800:0,
   decode,addEventListener(type,cb){this.events[type]=cb;},
   dispatchEvent(event){this.events[event.type]?.call(this,event);return true;},
   remove(){if(this.parentNode){const children=this.parentNode.children;children.splice(children.indexOf(this),1);this.parentNode=null;}this.removed=true;},
   contentWindow:{postMessage(packet){o.open=packet;}}};widgets.push(o);return o;
 }
 const getDocument=()=>({destroy:async()=>{},promise:Promise.resolve({numPages:3,getPage:async()=>({getViewport:()=>({width:500,height:800}),
  render:()=>({promise:Promise.resolve(),cancel(){}})})})});
 class Channel{
  constructor(){this.port1={close(){this.closed=true;},postMessage(p){this.lastRequest=p;}};this.port2={};channels.push(this.port1);}
 }
 const observations=[];
 class ResizeObserver{
  constructor(cb){this.cb=cb;observations.push(this);}
  observe(target){this.target=target;this.cb();}
  disconnect(){this.disconnected=true;}
 }
 class PDFDataRangeTransport{constructor(length,initialData,progressiveDone){this.length=length;this.initialData=initialData;this.progressiveDone=progressiveDone;}}
 const context={ResizeObserver,Event,document:{createElement:element},getDocument,localPdfRange,PDFDataRangeTransport,devicePixelRatio:1,crypto:globalThis.crypto,MessageChannel:Channel,Blob,
  URL:{createObjectURL:()=> 'blob:test',revokeObjectURL(){}},location:{origin:'https://test.invalid'},
  setTimeout(fn,ms){cbs.set(++id,{at:clock+ms,fn});return id;},
  clearTimeout(key){cbs.delete(key);}};
 const advance=ms=>{clock+=ms;for(const [key,t] of [...cbs])if(t.at<=clock&&cbs.delete(key))t.fn();};
 const panel=element('panel');
 const mount=vm.runInNewContext(program,context);
 await mount(panel,{file:new Blob(['%PDF-']),translate:{href:'https://test.invalid/sop-pdf.html',origin:'https://test.invalid'}});
 const find=(tag,label)=>widgets.find(w=>w.tag===tag&&(!label||(w.textContent===label||w['aria-label']===label)));
 const png=page=>({data:{type:'sop:preview:v1',page,blob:new Blob(['mock'],{type:'image/png'})}});
 const handshake=()=>{const frame=widgets.filter(w=>w.tag==='iframe').at(-1);const port=channels.at(-1);frame.events.load();
  port.onmessage({data:{type:'sop:ready:v1',nonce:frame.open.nonce}});return {frame,port};};
 find('button','翻成中文').onclick();
 return {find,advance,handshake,png,channels,panel,observations};
}

test('valid ACK without PNG becomes actionable while preserving original and accepting late output',async()=>{
 const h=await harness(),{frame,port}=h.handshake();
 h.advance(91_000);
 assert.equal(h.find('canvas').hidden,false);
 assert.match(h.find('p').textContent,/還沒收到.*原文/u);
 assert.equal(h.find('button','重試翻譯').hidden,false);
 assert.ok(!frame.removed&&!port.closed,'acknowledged healthy work is not cancelled by a clock');
 await port.onmessage(h.png(1));
 assert.equal(h.find('img').hidden,false);
 assert.equal(h.find('button','重試翻譯').hidden,true);
});

test('explicit retry replaces only that bridge and ignores stale old page or old port',async()=>{
 const h=await harness(),old=h.handshake().port;
 h.advance(91_000);h.find('button','重試翻譯').onclick();
 const fresh=h.handshake().port;
 assert.equal(old.closed,true);
 assert.notEqual(fresh,old);
 old.onmessage(h.png(1));await fresh.onmessage(h.png(2));
 assert.equal(h.find('img'),undefined);
 await h.find('button','下一頁').onclick();
 assert.equal(fresh.lastRequest.page,1,'page jumps do not interrupt the pending request');
 await fresh.onmessage(h.png(1));
 assert.equal(fresh.lastRequest.page,2);
 await fresh.onmessage(h.png(2));
 assert.equal(fresh.lastRequest.page,3);
 assert.equal(h.find('img').hidden,false);
});

test('closing a queued translation leaves no retry work or stale output',async()=>{
 const h=await harness(),{port}=h.handshake();
 h.panel.pdfCleanup();
 h.advance(91_000);await port.onmessage(h.png(1));
 assert.equal(port.closed,true);
 assert.equal(h.observations[0].target.className,'pdf-stage');
 assert.equal(h.observations[0].disconnected,true);
 assert.equal(h.find('img'),undefined);
});

test('finished draft reports the exact warned pages and never equates an absent signal with review',async()=>{
 const h=await harness(),{port}=h.handshake();
 const a=h.png(1);a.data.note='至少 2 段保留英文';await port.onmessage(a);
 await port.onmessage(h.png(2));
 const c=h.png(3);c.data.note='至少 1 段保留英文';await port.onmessage(c);
 const status=h.find('p').textContent;
 assert.match(status,/已取得全冊 3 頁/u);
 assert.match(status,/第 1 頁（至少 2 段）、第 3 頁（至少 1 段）/u);
 assert.match(status,/未列出的頁面不代表已驗證譯文/u);
 assert.match(status,/這次使用離線快捷翻譯，未連網查詞/u);
});

test('no reported warning is not displayed as a verified translation',async()=>{
 const h=await harness(),{port}=h.handshake();
 for(let n=1;n<=3;n++)await port.onmessage(h.png(n));
 assert.match(h.find('p').textContent,/沒有收到逐頁殘留英文標記，不能據此判定沒有漏翻/u);
});


test('advertises a translated page only after successful image decode',async()=>{
 let resolve;const gate=new Promise(r=>{resolve=r;});
 const h=await harness({decode:()=>gate}),{port}=h.handshake();
 const receipt=port.onmessage(h.png(1));
 assert.equal(port.lastRequest.page,1);
 assert.equal(h.find('div').dataset.translatedPage,undefined);
 assert.match(h.find('p').textContent,/0 \/ 3.*原文/u);
 resolve();await receipt;
 assert.equal(port.lastRequest.page,2);
 assert.match(h.find('p').textContent,/1 \/ 3/u);
});

test('an undecodable PNG stays an original page and makes retry actionable',async()=>{
 const h=await harness({decode:()=>Promise.reject(Error('synthetic malformed image'))}),{port}=h.handshake();
 await port.onmessage(h.png(1));
 assert.match(h.find('p').textContent,/無法顯示.*0 \/ 3.*原文/u);
 assert.equal(h.find('button','重試翻譯').hidden,false);
 assert.equal(port.lastRequest.page,1);
});

test('a decoded old-port page cannot publish after explicit retry',async()=>{
 const resolvers=[];
 const h=await harness({decode:()=>new Promise(r=>resolvers.push(r))});
 const old=h.handshake().port;
 const stale=old.onmessage(h.png(1));
 h.advance(91_000);h.find('button','重試翻譯').onclick();
 const fresh=h.handshake().port;
 resolvers[0]();await stale;
 assert.match(h.find('p').textContent,/0 \/ 3/u);
 const current=fresh.onmessage(h.png(1));
 resolvers[1]();await current;
 assert.match(h.find('p').textContent,/1 \/ 3/u);
});

test('cold whole-page sender requires trusted capability, current file, and exact terminal result',()=>{
 const full=readFileSync(process.env.SOP_PAGE_FOCUS_APP_SOURCE??new URL('../web/app.js',import.meta.url),'utf8');
 const a=full.includes('const ownsPageFocus=')?full.indexOf('const ownsPageFocus='):full.indexOf("window.addEventListener('message',e=>{");
 let handle,payload,result;
 const source={postMessage(...x){payload=x;}},file={type:'application/pdf'},port1={close(){}};
 const state={active:'e',localFiles:new Map([['e',file]])};
 const s={entry:{id:'e'},id:'c'.repeat(32),file,page:2,panel:{pdfCurrentPage:()=>2},
  frame:{isConnected:true,contentWindow:source},endpoint:{origin:'https://site.test'},pending:{},
  announce(){},finish(x){result=x;this.pending=null;}};
 vm.runInNewContext(full.slice(a,full.indexOf("$('region-back').onclick",a)),{
  Blob,regionSession:s,state,MessageChannel:class {constructor(){this.port1=port1;this.port2={};}},
  window:{addEventListener(type,cb){handle=cb;}}});
 const ready={type:'sop:full-ready:v1',nonce:'a'.repeat(32),pageFocus:'whole-page-focus:v1'};
 handle({source,origin:'https://else.test',data:ready});
 handle({source:{},origin:'https://site.test',data:ready});
 assert.equal(payload,undefined);
 handle({source,origin:'https://site.test',data:ready});
 assert.ok(payload,'Actual sender must accept whole-page-focus capability');
 assert.deepEqual(Object.keys(payload[0]).sort(),['file','id','mode','nonce','page','type']);
 assert.equal(payload[0].file,file);assert.equal(payload[0].page,2);assert.equal(payload[0].mode,'page-focus');
 const blob=new Blob([new Uint8Array(33*1024*1024)],{type:'image/png'});
 assert.ok(blob.size>32*1024*1024,'transport fixture exceeds former byte threshold; current physical image decode remains a separate native proof');
 const preview={type:'sop:page-focus:v1',id:s.id,page:2,phase:'preview',blob,incomplete:false};
 port1.onmessage({data:{...preview,id:'stale'}});port1.onmessage({data:{...preview,page:1}});
 port1.onmessage({data:{...preview,phase:'render'}});
 state.localFiles.set('e',{});port1.onmessage({data:preview});
 assert.equal(result,undefined);
 state.localFiles.set('e',file);port1.onmessage({data:preview});assert.equal(result.blob,blob);
 port1.onmessage({data:{...preview,blob:null}});assert.equal(result.blob,blob);
});
