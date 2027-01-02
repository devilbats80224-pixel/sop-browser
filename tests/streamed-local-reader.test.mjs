import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {webcrypto,createHash} from 'node:crypto';
import vm from 'node:vm';
import {fileURLToPath} from 'node:url';
const context={window:{},crypto:webcrypto,TextDecoder,Blob};
vm.createContext(context);
vm.runInContext(readFileSync(new URL('../web/local-reader.js',import.meta.url),'utf8'),context,{filename:fileURLToPath(new URL('../web/local-reader.js',import.meta.url)),importModuleDynamically:vm.constants.USE_MAIN_CONTEXT_DEFAULT_LOADER});
const reader=context.window.SopLocal;
test('complete valid native text beyond old presentation cap is still eligible, including its last byte',async()=>{
 const text='開始\n'+('晶圓\n'.repeat(310000))+'結尾 END';
 const f=new File([text],'full.txt');assert.ok(f.size>2*1024*1024);
 assert.equal(reader.previewStatus(f,'txt'),'ready');
 const result=await reader.text(f);assert.equal(result.text,text);
 assert.equal(await reader.digest(f),createHash('sha256').update(text).digest('hex'));
});
test('genuine controls and invalid source decoding are still rejected, rather than silently dropping text',async()=>{
 await assert.rejects(()=>reader.text(new File(['開始\u0000結尾'],'bad.txt')),/控制字元/);
 await assert.rejects(()=>reader.text(new File([Uint8Array.from([0xef,0xbb,0xbf,0xff])],'malformed.txt')),/無法讀取純文字/);
});

test('exact file identity uses native stream without whole-file arrayBuffer or arbitrary size refusal',async()=>{
 const block=new Blob([new Uint8Array(1024*1024).fill(0x41)]),file=new File([...Array(129).fill(block),new Blob(['tail'])],'source.pdf');
 assert.equal(reader.previewStatus(file,'pdf'),'ready','actual nonempty file over former 128MiB still eligible');
 // The real file streams byte-for-byte; whole-file allocation is forbidden
 // by this fixture, not simulated as a different hash.
 let reads=0;const stream=file.stream.bind(file);file.arrayBuffer=()=>{throw Error('whole-file arrayBuffer forbidden');};file.stream=()=>{reads++;return stream();};
 const expected=createHash('sha256');for(let i=0;i<129;i++)expected.update(new Uint8Array(1024*1024).fill(0x41));expected.update('tail');
 assert.equal(await reader.digest(file),expected.digest('hex'));assert.equal(reads,1);
});
