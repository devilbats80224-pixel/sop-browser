import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const context={window:{}};vm.createContext(context);vm.runInContext(readFileSync(new URL('../web/local-reader.js',import.meta.url),'utf8'),context);
const local=context.window.SopLocal;
test('native picker only starts at an existing directory handle with unchanged read mode',()=>{
 const handle={kind:'directory',entries(){return [];}};
 assert.equal(local.directoryPickerOptions().mode,'read');
 assert.deepEqual(Object.keys(local.directoryPickerOptions()),['mode']);
 const options=local.directoryPickerOptions(handle);
 assert.equal(options.mode,'read');assert.equal(options.startIn,handle);
 assert.throws(()=>local.directoryPickerOptions({kind:'file'}));
});
test('fallback reports only identical browser relative root names, never an inferred absolute path',()=>{
 const files=(...paths)=>paths.map(webkitRelativePath=>({webkitRelativePath}));
 assert.equal(local.folderRootName(files('資料夾/機型/a.pdf','資料夾/b.txt')),'資料夾');
 for(const group of [[],files('a.pdf'),files('', 'root/a.pdf'),files('one/a','two/b'),files('/Users/me/a'),files('C:/data/a'),files('a\\b/c'),files('../a')])assert.equal(local.folderRootName(group),null);
});
