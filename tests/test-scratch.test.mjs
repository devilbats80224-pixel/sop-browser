import test from 'node:test';
import assert from 'node:assert/strict';
import {lstat,rm} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {once} from 'node:events';
import {makeScratch,scratchRoot} from './test-scratch.mjs';
const root='/Volumes/fixture/owned';
const uuid='12345678-1234-1234-1234-123456789012';
const base={platform:'darwin',env:{SOP_TEST_EXTERNAL_ROOT:root,SOP_TEST_EXTERNAL_UUID:uuid,TMPDIR:'/tmp'},identity:()=>({uuid,internal:false}),canonical:async x=>x,metadata:async()=>({dev:10,isDirectory:()=>true}),systemTmp:'/runner/tmp'};
test('local Mac fails closed for missing, wrong volume, symlink and underlying device',async()=>{
 await assert.rejects(scratchRoot({...base,env:{TMPDIR:'/tmp'}}),/Configure/);
 await assert.rejects(scratchRoot({...base,identity:()=>({uuid:'wrong',internal:false})}),/verification/);
 await assert.rejects(scratchRoot({...base,identity:()=>({uuid,internal:true})}),/verification/);
 await assert.rejects(scratchRoot({...base,canonical:async()=>'/tmp'}),/canonical/);
 await assert.rejects(scratchRoot({...base,metadata:async p=>({dev:p===root?11:10,isDirectory:()=>true})}),/verification/);
 assert.equal(await scratchRoot(base),root);
 assert.equal(await scratchRoot({...base,env:{GITHUB_ACTIONS:'true',RUNNER_ENVIRONMENT:'github-hosted'}}),'/runner/tmp');
 await assert.rejects(scratchRoot({...base,env:{GITHUB_ACTIONS:'true',RUNNER_ENVIRONMENT:'self-hosted'}}),/Configure/);
});
test('only owned child removed after successful closure; failed browser close retains it without skipping server close',async()=>{
 const opts={platform:'linux',systemTmp:fileURLToPath(new URL('.',import.meta.url))};
 const first=await makeScratch('sop-test-',opts);
 const second=await makeScratch('sop-test-',opts);
 try{
  const closed=[];
  await assert.rejects(first.close(()=>{throw new Error('browser failure');},()=>closed.push('server')),/retained/);
  assert.deepEqual(closed,['server']);assert.ok((await lstat(first.path)).isDirectory());
  await second.close(()=>closed.push('browser'));
  await assert.rejects(lstat(second.path),{code:'ENOENT'});
  assert.ok((await lstat(first.path)).isDirectory());
 }finally{await rm(first.path,{recursive:true,force:true});await rm(second.path,{recursive:true,force:true});}
});

test('late server/child shutdown failure still closes other producers and retains scratch',async()=>{
 const held=await makeScratch('sop-test-',{platform:'linux',systemTmp:fileURLToPath(new URL('.',import.meta.url))});
 const calls=[];
 try{
  await assert.rejects(held.close(()=>calls.push('browser'),
   ()=>{throw new Error('server still open');},()=>calls.push('fixture')),/retained/);
  assert.deepEqual(calls,['browser','fixture']);
  assert.ok((await lstat(held.path)).isDirectory());
 }finally{await rm(held.path,{recursive:true});}
});

test('reject the new child immediately if device changes during allocation',async()=>{
 const opts={platform:'linux',systemTmp:fileURLToPath(new URL('.',import.meta.url))};
 const host=await makeScratch('sop-test-',opts);
 try{
  await assert.rejects(makeScratch('sop-test-',{
   ...opts,create:async()=>host.path,inspect:async p=>{
    const st=await lstat(p);
    return {dev:st.dev+(p===host.path?1:0),ino:st.ino,isDirectory:()=>st.isDirectory()};
   }
  }),/mount changed/);
  assert.ok((await lstat(host.path)).isDirectory());
 }finally{await host.close();}
});

// A child that fails before publishing its owned scratch path is a failure,
// never a reason to leave the test waiting on stdout indefinitely.
const firstChildOutput=(child,done)=>Promise.race([once(child.stdout,'data'),done.then(([code,signal])=>{throw Error(`Child exited before scratch receipt: code=${code}, signal=${signal}`);})]);
test('fixture child exit before stdout is a bounded explicit failure',async()=>{
 const {spawn}=await import('node:child_process');
 const child=spawn(process.execPath,['-e','process.exit(7)'],{stdio:['ignore','pipe','inherit']});
 await assert.rejects(firstChildOutput(child,once(child,'exit')),/Child exited before scratch receipt: code=7/);
});
test('SIGINT/SIGTERM close known owners once and retain unpublished external scratch safely',async()=>{
 const {spawn}=await import('node:child_process');
 const root=fileURLToPath(new URL('.',import.meta.url));
 for(const [signal,status] of [['SIGINT',130],['SIGTERM',143]]){
  const code="import {makeScratch} from './tests/test-scratch.mjs';const s=await makeScratch('sop-test-',{signalTests:true,platform:'linux',systemTmp:process.argv[1]});s.prepare(()=>console.log('closed'));console.log(s.path);setInterval(()=>{},1000);";
  const child=spawn(process.execPath,['--input-type=module','-e',code,root],{cwd:new URL('..',import.meta.url),stdio:['ignore','pipe','inherit']});
  const done=once(child,'exit');
  const [first]=await firstChildOutput(child,done);
  const path=String(first).trim();let later='';child.stdout.on('data',x=>later+=x);
  try{
   assert.ok(path.startsWith(root+'sop-test-'));
   child.kill(signal);
   assert.deepEqual(await done,[status,null]);assert.equal(later.trim(),'closed');
   assert.ok((await lstat(path)).isDirectory());
  }finally{if(path.startsWith(root+'sop-test-'))await rm(path,{recursive:true});}
 }
});

test('a hung first close cannot prevent independent server/child dispatch on signal',async()=>{
 const {spawn}=await import('node:child_process');
 const root=fileURLToPath(new URL('.',import.meta.url));
 const code="import {makeScratch} from './tests/test-scratch.mjs';const s=await makeScratch('sop-test-',{signalTests:true,signalDeadlineMs:150,platform:'linux',systemTmp:process.argv[1]});s.prepare(()=>new Promise(()=>{}),()=>console.log('server-close'),()=>console.log('child-close'));void s.close();console.log(s.path);setInterval(()=>{},1000);";
 const child=spawn(process.execPath,['--input-type=module','-e',code,root],{cwd:new URL('..',import.meta.url),stdio:['ignore','pipe','inherit']});
 const done=once(child,'exit');
 const [first]=await firstChildOutput(child,done);
 const path=String(first).trim();let later='';child.stdout.on('data',x=>later+=x);
 try{
  assert.ok(path.startsWith(root+'sop-test-'));
  child.kill('SIGTERM');assert.deepEqual(await done,[143,null]);
  assert.deepEqual(later.trim().split('\n').sort(),['child-close','server-close']);
  assert.ok((await lstat(path)).isDirectory());
 }finally{if(path.startsWith(root+'sop-test-'))await rm(path,{recursive:true});}
});
