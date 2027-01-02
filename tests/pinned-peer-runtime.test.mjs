import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {writeFile,readFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {makeScratch,useScratch} from './test-scratch.mjs';
import {peerRuntimeRoot,peerOrigin,peerTestOrigin,parsePeerRuntime,stagePeerRuntime,readPinnedPeerRuntime,routePinnedPeerRuntime} from './pinned-peer-runtime.mjs';
const bytes=Buffer.from('verified shared runtime payload');
const sha=createHash('sha256').update(bytes).digest('hex'),name=sha+'.js',url=peerRuntimeRoot+name;
const manifest={commit:'a'.repeat(40),shared_runtime_assets:{[name]:{sha256:sha,bytes:bytes.length}}};

test('real receiver shared assets are staged once and byte-pinned before browser use',async()=>{
 const scratch=await makeScratch('sop-peer-'),root=useScratch(scratch);
 try{
  const manifestPath=join(root,'peer-build.json'),producer=join(root,'peer');
  await writeFile(manifestPath,JSON.stringify(manifest));
  const calls=[];
  const receipt=await stagePeerRuntime(manifestPath,producer,{fetchAsset:async (request,options)=>{
   calls.push([request,options]);return new Response(bytes);
  }});
  assert.deepEqual(receipt,{count:1,bytes:bytes.length});
  assert.deepEqual(calls,[[url,{redirect:'error',credentials:'omit',referrerPolicy:'no-referrer'}]]);
  const map=await readPinnedPeerRuntime(manifestPath,producer,{required:true});
  assert.equal(map.size,1);
  const decisions=[],outside=[],localOrigin='http://127.0.0.1:4321';
  const route=(u,method='GET',body=null)=>({
   request:()=>({url:()=>u,method:()=>method,postData:()=>body}),
   continue:()=>decisions.push(['local']),
   abort:()=>decisions.push(['abort']),
   fulfill:x=>decisions.push(['static',x])
  });
  await routePinnedPeerRuntime(map,route(url),{localOrigin,outside});
  assert.equal(decisions[0][0],'static');
  assert.equal(decisions[0][1].headers['access-control-allow-origin'],'*');
  assert.deepEqual(await readFile(decisions[0][1].path),bytes);
  await routePinnedPeerRuntime(map,route(localOrigin+'/sop-browser/index.html'),{localOrigin,outside});
  for(const args of [[url,'POST','private text'],[url,'GET','private'],[url+'?source=private'],[peerRuntimeRoot+'unlisted.js'],['https://example.com/']]){
   await routePinnedPeerRuntime(map,route(...args),{localOrigin,outside});
  }
  assert.deepEqual(decisions.slice(1),[['local'],...Array.from({length:5},()=>['abort'])]);
  assert.deepEqual(outside,['POST','GET','GET','GET','GET']);
  assert.equal(peerTestOrigin(map,localOrigin),peerOrigin);
  assert.equal(peerTestOrigin(new Map(),localOrigin),localOrigin);
  const localFetches=[];
  await routePinnedPeerRuntime(map,route(peerOrigin+'/offline-manual-translator/sop-pdf.html'),{localOrigin,outside,fetchLocal:async (path,options)=>{
   localFetches.push([path,options]);return new Response(bytes,{headers:{'content-type':'text/html'}});
  }});
  assert.deepEqual(localFetches,[[localOrigin+'/offline-manual-translator/sop-pdf.html',{redirect:'error',credentials:'omit',referrerPolicy:'no-referrer'}]]);
  assert.equal(decisions.at(-1)[1].headers['content-type'],'text/html');
  assert.deepEqual(decisions.at(-1)[1].body,bytes);
  const nested='/sop-browser/local-digest-runtime/sha2.js',seen=[];
  const opts={localOrigin,outside,fetchLocal:async path=>{seen.push(path);return new Response(bytes,{headers:{'content-type':'text/javascript'}});}};
  await routePinnedPeerRuntime(map,route(peerOrigin+nested),opts);
  assert.deepEqual(seen,[localOrigin+nested]);assert.deepEqual(decisions.at(-1)[1].body,bytes);
  for(const [path,method] of [[nested+'?private=x','GET'],['/sop-browser/local-digest-runtime/other.js','GET'],[nested,'POST']])await routePinnedPeerRuntime(map,route(peerOrigin+path,method),opts);
  assert.deepEqual(seen,[localOrigin+nested]);assert.deepEqual(decisions.slice(-3),[['abort'],['abort'],['abort']]);
  await writeFile(join(producer,'assets','runtime',name),Buffer.alloc(bytes.length));
  await assert.rejects(readPinnedPeerRuntime(manifestPath,producer,{required:true}),/SHA differs/);
  await assert.rejects(readPinnedPeerRuntime(join(root,'absent.json'),producer,{required:true}),{code:'ENOENT'});
 }finally{await scratch.close();}
});
test('historic inline receiver still runs, malformed or foreign or missing shared bytes do not',async()=>{
 assert.equal(parsePeerRuntime({commit:'a'.repeat(40)}).size,0);
 for(const broken of [null,{},[],{'https://foreign.test/a.js':{sha256:sha,bytes:bytes.length}},{[name]:{sha256:'b'.repeat(64),bytes:bytes.length}}]){
  assert.throws(()=>parsePeerRuntime({...manifest,shared_runtime_assets:broken}));
 }
 const scratch=await makeScratch('sop-peer-'),root=useScratch(scratch);
 try{
  const manifestPath=join(root,'peer-build.json'),producer=join(root,'peer');
  await writeFile(manifestPath,JSON.stringify(manifest));await mkdir(producer);
  await assert.rejects(readPinnedPeerRuntime(manifestPath,producer,{required:true}),{code:'ENOENT'});
  await assert.rejects(stagePeerRuntime(manifestPath,producer,{fetchAsset:async()=>new Response(Buffer.alloc(bytes.length))}),/SHA differs/);
  assert.equal((await readPinnedPeerRuntime(join(root,'absent.json'),producer)).size,0);
 }finally{await scratch.close();}
});
