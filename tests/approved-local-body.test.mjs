import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {webcrypto} from 'node:crypto';
const app=readFileSync(new URL('../web/app.js',import.meta.url),'utf8');
const pdf=readFileSync(new URL('../web/mobile-pdf.mjs',import.meta.url),'utf8');
const section=(code,start,end)=>code.slice(code.indexOf(start),code.indexOf(end));
const match=section(app,'const searchLabels=','function toggle(id)');
const opener=section(app,'function openDoc(entry','function syncPreview()');
const preview=section(pdf,'function approvedLocalPdfNavigation','export async function mountPdf');
const name='untitled.pdf', day=123456;
const file=new File(['%PDF-SYNTHETIC-only'],name,{lastModified:day,type:'application/pdf'});
const changed=new File(['%PDF-SYNTHETIC-diff'],name,{lastModified:day,type:'application/pdf'});
const sourceDigest=Buffer.from(await webcrypto.subtle.digest('SHA-256',await file.arrayBuffer())).toString('hex');
const rows=[
 {id:'target',kind:'pdf',name:'Local appendix',path:'Etch/Local appendix.pdf'},
 {id:'ordinary',kind:'pdf',name:'Element 42',path:'Etch/Element 42.pdf'},
 {id:'other',kind:'pdf',name:'Original equipment',path:'Film/Original equipment.pdf'}
];
const approved={sourceDigest,pageCount:4,pages:[{page:3,terms:['高纖無塵布','耗材','耗材']},{page:4,terms:['備用清單']}]};
function harness(cryptoImpl=webcrypto){
 const state={picked:true,docs:rows,byId:new Map(rows.map(r=>[r.id,r])),mode:'all',selectedFolder:'Etch',kind:'',localFiles:new Map([['target',file]]),open:new Map(),active:null};
 let query='高纖無塵布', release, navigation=[];
 const nodes=new Map();
 function make(){return {dataset:{},isConnected:true,append(){}};}
 const makeReader=(panel,f=file,count=4)=>{
  Object.assign(panel,runInNewContext(preview+
   '\napprovedLocalPdfNavigation(f,()=>({numPages:count}),()=>true,async page=>{navigation.push(page);})',
   {f,count,navigation}));
 };
 const vm={state,File,Blob,crypto:cryptoImpl,read:()=>[],save(){},make,$:(id)=>id==='query'?{value:query}:nodes.get(id),
  syncPreview(){},notice(){},SopLocal:{isText:()=>false,digest:async(f)=>Buffer.from(await cryptoImpl.subtle.digest('SHA-256',await f.arrayBuffer())).toString('hex')}, makePanel:async (_entry,panel)=>{
   const f=state.localFiles.get(_entry.id);
   await new Promise(r=>{release=r;});makeReader(panel,f);
  }};
 nodes.set('frames',make());
 function installReady(){const panel=make();makeReader(panel);state.open.set('target',{entry:rows[0],panel,localSourceFile:file,ready:Promise.resolve()});return panel}
 let api; try{api=runInNewContext(match+opener+
  '\n({visible:()=>Array.from(visibleDocs(),r=>r.id), ingress:typeof activateApprovedLocalTerms==="function"?activateApprovedLocalTerms:null, anchor:typeof approvedLocalBodyAnchor==="function"?approvedLocalBodyAnchor:null, open:typeof openApprovedLocalBodyResult==="function"?openApprovedLocalBodyResult:null, nextEpoch:()=>++approvedSearchEpoch})',vm);
 }catch(error){throw new Error('app seam must execute '+error.message)}
 return {...api, state,navigation,installReady,release:()=>release?.(),query:value=>{query=value;}};
}
test('only positive verified local pages match opted-in terms; defaults and ordinary metadata unchanged',async()=>{
 const h=harness();assert.deepEqual(Array.from(h.visible()),[]);
 assert.equal(typeof h.ingress,'function');h.installReady();
 assert.equal(await h.ingress(rows[0],approved),true);
 assert.deepEqual(Array.from(h.visible()),['target']); assert.equal(h.anchor(rows[0]).page,3);
 h.state.selectedFolder='Film';assert.deepEqual(Array.from(h.visible()),[]);
 h.state.selectedFolder='Etch';h.query('高纖無塵布 備用清單');assert.deepEqual(Array.from(h.visible()),[]);
 h.query('Element 42');assert.deepEqual(Array.from(h.visible()),['ordinary']);assert.equal(h.anchor(rows[1]),null);
});
test('same name/size/time replacement, forged packet count, duplicate and out-of-range pages fail safely',async()=>{
 const h=harness();h.installReady();assert.equal(file.size,changed.size);
 for(const override of [{pageCount:2},{pages:[{page:0,terms:['高纖無塵布']}]},
  {pages:[{page:5,terms:['高纖無塵布']}]},{pages:[{page:3,terms:['高纖無塵布']},{page:3,terms:['備用清單']}]},
  {sourceDigest:'a'.repeat(64)},{pages:[{page:3,text:'unapproved body'}]}]){
  assert.equal(await h.ingress(rows[0],{...approved,...override}),false);
 }
 assert.equal(await h.ingress(rows[0],approved),true);h.visible();
 const anchor=h.anchor(rows[0]);h.state.localFiles.set('target',changed);
 assert.equal(await h.open(rows[0],anchor,'高纖無塵布'),false);assert.deepEqual(h.navigation,[]);
 assert.equal(await h.ingress(rows[0],approved),false);
});
test('native go uses the approved page after mount, never forged anchor or stale query/folder',async()=>{
 const h=harness();h.installReady();assert.equal(await h.ingress(rows[0],approved),true);
 h.visible();const anchor=h.anchor(rows[0]);
 assert.equal(await h.open(rows[0],{id:anchor.id,page:3},'高纖無塵布'),false);
 h.state.open.clear();const live=h.open(rows[0],anchor,'高纖無塵布');h.release();
 assert.equal(await live,true);assert.deepEqual(h.navigation,[3]);
 h.state.open.clear();const stale=h.open(rows[0],anchor,'高纖無塵布');h.query('備用清單');h.release();
 assert.equal(await stale,false);assert.deepEqual(h.navigation,[3]);
 h.query('高纖無塵布');h.state.selectedFolder='Film';assert.equal(await h.open(rows[0],anchor,'高纖無塵布'),false);
});
test('a pending approval must not win after a folder/query epoch change or a newer import',async()=>{
 const pending=[];
 const h=harness({subtle:{digest(...args){return new Promise((ok,no)=>pending.push(()=>webcrypto.subtle.digest(...args).then(ok,no)));}}});
 h.installReady();
 const awaitPending=async count=>{for(let i=0;i<6&&pending.length<count;i++)await new Promise(r=>setTimeout(r,0));assert.equal(pending.length,count)};
 const invalid=h.ingress(rows[0],approved);await awaitPending(1);h.nextEpoch();
 await pending.pop()();assert.equal(await invalid,false);
 const first=h.ingress(rows[0],approved);
 const second=h.ingress(rows[0],{...approved,pages:[{page:4,terms:['高纖無塵布']}]});
 await awaitPending(2);
 await pending.pop()();assert.equal(await second,true);
 await pending.pop()();assert.equal(await first,false);
 assert.deepEqual(Array.from(h.visible()),['target']);assert.equal(h.anchor(rows[0]).page,4);
});

test('verified actual body packets retain every page and long source term rather than old arbitrary caps',async()=>{
 const h=harness();const panel=h.installReady(); // Existing approved scope remains exact.
 panel.pdfApprovedSourceCount=()=>161;
 const terms=Array.from({length:162},(_,i)=>'source term '+i+' '+('A'.repeat(110)));
 const packet={sourceDigest,pageCount:161,pages:Array.from({length:161},(_,i)=>({page:i+1,terms:i===160?terms:['ordinary']}))};
 assert.equal(await h.ingress(rows[0],packet),true);h.query('source term 161');assert.deepEqual(Array.from(h.visible()),['target']);assert.equal(h.anchor(rows[0]).page,161);
});
