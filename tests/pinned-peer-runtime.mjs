import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createReadStream,createWriteStream} from 'node:fs';
import {mkdir,readFile,rename,unlink} from 'node:fs/promises';
import {join} from 'node:path';
import {pipeline} from 'node:stream/promises';
import {Readable} from 'node:stream';
import {pathToFileURL} from 'node:url';
import {sourceReaderAssets} from './local-reader-assets.mjs';
const localReaderPaths=new Set(sourceReaderAssets.map(name=>'/sop-browser/'+name));

// Only immutable, exact shared static assets from the real published peer.
// Requests are fulfilled locally; no browser request leaves the isolated test.
export const peerRuntimeRoot='https://devilbats80224-pixel.github.io/offline-manual-translator/assets/runtime/';
export const peerOrigin=new URL(peerRuntimeRoot).origin;
export const peerTestOrigin=(records,localOrigin)=>records.size?peerOrigin:localOrigin;
export function parsePeerRuntime(manifest){
 const list=manifest.shared_runtime_assets;
 if(list===undefined)return new Map(); // historical self-contained receiver
 assert.ok(list&&typeof list==='object'&&!Array.isArray(list)&&Object.keys(list).length,'Invalid peer runtime manifest');
 assert.match(manifest.commit,/^[a-f0-9]{40}$/u);
 return new Map(Object.entries(list).map(([name,row])=>{
  assert.match(name,/^[a-f0-9]{64}\.(?:bin|js)$/u);
  assert.ok(row&&Object.keys(row).sort().join(',')==='bytes,sha256'&&row.sha256===name.slice(0,64)&&Number.isSafeInteger(row.bytes)&&row.bytes>0,'Invalid peer runtime asset identity');
  return [peerRuntimeRoot+name,Object.freeze({name,...row})];
 }));
}
async function verifyStatic(path,record){
 const hash=createHash('sha256');let bytes=0;
 for await(const chunk of createReadStream(path)){hash.update(chunk);bytes+=chunk.length;}
 assert.equal(bytes,record.bytes,'Published runtime byte length differs from manifest');
 assert.equal(hash.digest('hex'),record.sha256,'Published runtime SHA differs from manifest');
}
const staticPath=(producer,record)=>join(producer,'assets','runtime',record.name);
export async function stagePeerRuntime(manifestPath,producer,{fetchAsset=fetch}={}){
 const records=parsePeerRuntime(JSON.parse(await readFile(manifestPath,'utf8')));
 if(!records.size)return {count:0,bytes:0};
 await mkdir(join(producer,'assets','runtime'),{recursive:true});
 for(const [url,record] of records){
  const path=staticPath(producer,record),temp=path+'.part';
  const response=await fetchAsset(url,{redirect:'error',credentials:'omit',referrerPolicy:'no-referrer'});
  assert.ok(response.ok&&response.body,'Published peer runtime asset unavailable: '+record.name);
  try{
   await pipeline(Readable.fromWeb(response.body),createWriteStream(temp,{flags:'wx'}));
   await verifyStatic(temp,record);await rename(temp,path);
  }catch(error){await unlink(temp).catch(()=>{});throw error;}
 }
 return {count:records.size,bytes:[...records.values()].reduce((n,row)=>n+row.bytes,0)};
}
export async function readPinnedPeerRuntime(manifestPath,producer,{required=false}={}){
 let manifest;
 try{manifest=JSON.parse(await readFile(manifestPath,'utf8'));}catch(error){if(error.code==='ENOENT'&&!required)return new Map();throw error;}
 const records=parsePeerRuntime(manifest);
 return new Map(await Promise.all([...records].map(async([url,row])=>{
  const path=staticPath(producer,row);await verifyStatic(path,row);
  return [url,Object.freeze({path,contentType:row.name.endsWith('.js')?'application/javascript; charset=utf-8':'application/octet-stream'})];
 })));
}
export async function routePinnedPeerRuntime(records,route,{localOrigin,outside,fetchLocal=fetch}){
 const req=route.request(),url=req.url(),method=req.method(),safe=method==='GET'&&req.postData()===null;
 const record=safe?records.get(url):null;
 if(record)return route.fulfill({status:200,path:record.path,headers:{'content-type':record.contentType,'access-control-allow-origin':'*'}});
 if(safe&&url.startsWith(localOrigin+'/'))return route.continue();
 // Shared script SRI has its genuine SAME-ORIGIN requirement. Present the
 // two exact staged peers at their public origin, but forward only their
 // local fixture paths to our isolated loopback server; never route.fetch.
 if(records.size&&safe&&url.startsWith(peerOrigin+'/')){
  const parsed=new URL(url),path=parsed.pathname;
  const exactReader=localReaderPaths.has(path)&&!parsed.search&&!parsed.hash;
  if(!exactReader&&!/^\/(?:sop-browser|offline-manual-translator)\/(?:[a-z0-9.-]+)?$/u.test(path)){outside.push(method);return route.abort();}
  const response=await fetchLocal(localOrigin+path,{redirect:'error',credentials:'omit',referrerPolicy:'no-referrer'});
  return route.fulfill({status:response.status,body:Buffer.from(await response.arrayBuffer()),headers:{'content-type':response.headers.get('content-type')??'application/octet-stream'}});
 }
 outside.push(method);return route.abort();
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [manifest,producer]=process.argv.slice(2);assert.ok(manifest&&producer);
 console.log(JSON.stringify(await stagePeerRuntime(manifest,producer)));
}
