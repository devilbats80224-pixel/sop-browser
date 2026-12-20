import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const source=readFileSync(new URL('../web/app.js',import.meta.url),'utf8');
const block=source.slice(source.indexOf('const searchLabels='),source.indexOf('function toggle(id)'));
assert.ok(block.includes('function visibleDocs()'), 'matcher must come from actual app');
const docs=[
 {id:'longer',name:'ZZ84Q7-310 Setup.pdf',path:'AMAT/Endura/Chamber/ZZ84Q7-310 Setup.pdf',kind:'pdf'},
 {id:'exact',name:'ZZ84Q7-31 Setup.pdf',path:'AMAT/Endura/Chamber/ZZ84Q7-31 Setup.pdf',kind:'pdf'},
 {id:'suffix',name:'ZZ84Q7-31-1 Appendix.pdf',path:'AMAT/Endura/Chamber/ZZ84Q7-31-1 Appendix.pdf',kind:'pdf'},
 {id:'another-format',name:'ZZ84Q7-31 Notes.txt',path:'AMAT/Endura/Notes/ZZ84Q7-31 Notes.txt',kind:'txt'},
 {id:'elsewhere',name:'Etch Setup.pdf',path:'LAM/Etch/Etch Setup.pdf',kind:'pdf'},
];
function hit(query,{folder='',kind='',mode='all',subset=null}={}){
 const state={docs,selectedFolder:folder,kind,mode};
 return Array.from(runInNewContext(block+'\nvisibleDocs()',{
  state, $:()=>({value:query}),read:()=>subset, SopLocal:{isText:k=>k==='txt'}
 }), r=>r.id);
}
test('search the whole exact SKU before longer IDs without dropping them',()=>{
 assert.deepEqual(hit('ｚｚ８４ｑ７－３１',{kind:'pdf'}),['exact','longer','suffix']);
 assert.deepEqual(hit('ZZ84Q7-31',{folder:'AMAT/Endura/Chamber'}),['exact','longer','suffix']);
});
test('partial part, general text, empty query and tied exact hits stable',()=>{
 assert.deepEqual(hit('ZZ84Q7',{kind:'pdf'}),['longer','exact','suffix']);
 assert.deepEqual(hit('ZZ84Q7-31 setup'),['longer','exact']);
 assert.deepEqual(hit('ZZ84Q7-31'),['exact','another-format','longer','suffix']);
 assert.deepEqual(hit(''),['longer','exact','suffix','another-format','elsewhere']);
});
test('existing layer and format scopes and bilingual aliases stay intact',()=>{
 assert.deepEqual(hit('Endura 腔體',{kind:'pdf'}),['longer','exact','suffix']);
 assert.deepEqual(hit('Endura 腔體',{folder:'LAM'}),[]);
 assert.deepEqual(hit('ZZ84Q7-31',{kind:'text'}),['another-format']);
 assert.deepEqual(hit('ZZ84Q7-31',{folder:'LAM'}),[]);
});
test('favorites and recents retain curated ordering even for full part search',()=>{
 for(const mode of ['favorites','recent'])assert.deepEqual(hit('ZZ84Q7-31',{mode,subset:['suffix','longer','exact']}),['suffix','longer','exact']);
});
test('rendered group keeps its folder identity and places the exact SKU first inside the matching folder',()=>{
 const render=source.slice(source.indexOf('function renderFileGroups'),source.indexOf('function render(){'));
 const make=()=>({children:[],dataset:{},append(...nodes){this.children.push(...nodes)}});
 const group=make();
 const ids=hit('ZZ84Q7-31');
 const rows=ids.map(id=>docs.find(x=>x.id===id));
 runInNewContext(render+"\nrenderFileGroups(out,rows,'AMAT/Endura',true,new Set())",{
  out:group, rows, make, byName:(a,b)=>a.localeCompare(b),fileCard:r=>r.id, state:{collapsedGroups:new Set()},
 });
 assert.deepEqual(group.children.map(x=>x.dataset.folder),['AMAT/Endura/Chamber','AMAT/Endura/Notes']);
 assert.deepEqual(group.children[0].children[1].children,['exact','longer','suffix']);
 assert.deepEqual(group.children[1].children[1].children,['another-format']);
});

// Keep local metadata ranking and explicit native PDF search regressions in
// the same existing required Node command without changing the workflow.
await import('./approved-local-body.test.mjs');
await import('./native-local-body.test.mjs');
