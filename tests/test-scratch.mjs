import {execFileSync} from 'node:child_process';
import {lstat, mkdtemp, realpath, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname, isAbsolute, join} from 'node:path';

function diskIdentity(path) {
 const plist=execFileSync('/usr/sbin/diskutil',['info','-plist',path]);
 const val=key=>execFileSync('/usr/bin/plutil',['-extract',key,'raw','-o','-','-'],{input:plist,encoding:'utf8'}).trim();
 return {uuid:val('VolumeUUID'),internal:val('Internal')==='true'};
}

export async function scratchRoot({platform=process.platform,env=process.env,systemTmp=tmpdir(),identity=diskIdentity,canonical=realpath,metadata=lstat}={}) {
 if(platform!=='darwin'||(env.GITHUB_ACTIONS==='true'&&env.RUNNER_ENVIRONMENT==='github-hosted')) return systemTmp;
 const root=env.SOP_TEST_EXTERNAL_ROOT,uuid=env.SOP_TEST_EXTERNAL_UUID;
 if(!root||!isAbsolute(root)||!/^\/Volumes\/[^/]+\/.+/.test(root)||!uuid||!/^([0-9a-f]{8}-)([0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(uuid))throw new Error('Configure an existing external SOP test scratch directory and its volume UUID');
 if(await canonical(root)!==root)throw new Error('SOP external test scratch path is not canonical');
 const volume='/Volumes/'+root.split('/')[2];
 if(await canonical(volume)!==volume)throw new Error('SOP external volume path is not canonical');
 const disk=identity(volume);
 const diskRoot=await metadata(volume),dir=await metadata(root);
 if(disk.internal||!dir.isDirectory()||disk.uuid.toLowerCase()!==uuid.toLowerCase()||diskRoot.dev!==dir.dev)throw new Error('SOP external test scratch volume verification failed');
 return root;
}

export async function makeScratch(prefix,options) {
 if(!/^sop-[a-z]+-$/.test(prefix))throw new Error('Invalid SOP test scratch prefix');
 const root=await realpath(await scratchRoot(options));
 const external=(options?.platform??process.platform)==='darwin'&&root.startsWith('/Volumes/');
 const inspect=options?.inspect??lstat;
 const pinned=await inspect(root);
 const path=await (options?.create??mkdtemp)(join(root,prefix));
 const created=await inspect(path);
 const after=await inspect(root);
 if(!created.isDirectory()||created.dev!==pinned.dev||after.dev!==pinned.dev||after.ino!==pinned.ino||
    await realpath(await scratchRoot(options))!==root||await realpath(path)!==path)throw new Error('SOP scratch mount changed during creation; subtree not adopted');
 let restore=()=>{},stops=[],finished,interrupted=false;
 const running=new Map();
 const stopOnce=stop=>{
  if(!running.has(stop)){const call=Promise.resolve().then(stop);running.set(stop,call);}
  return running.get(stop);
 };
 const handlers={SIGINT:()=>interrupt(130),SIGTERM:()=>interrupt(143)};
 const detach=()=>Object.entries(handlers).forEach(([name,fn])=>process.removeListener(name,fn));
 function shutdown(){
  return finished??=(async()=>{
   const results=[];
   for(const stop of stops)try{await stopOnce(stop);}catch(error){results.push(error);}
   restore();detach();
   if(results.length)throw new AggregateError(results,'SOP test shutdown not confirmed; scratch retained');
   if(interrupted)return; // An in-flight browser launch could still own this subtree.
   if(await realpath(path)!==path||dirname(path)!==root)throw new Error('SOP test scratch path changed; retained');
   const current=await lstat(path);
   if(!current.isDirectory()||current.dev!==created.dev||current.ino!==created.ino)throw new Error('SOP test scratch identity changed; retained');
   if(await realpath(await scratchRoot(options))!==root||(await lstat(root)).dev!==pinned.dev||(await lstat(root)).ino!==pinned.ino)throw new Error('SOP test scratch mount changed; retained');
   await rm(path,{recursive:true});
  })();
 }
 function interrupt(code){
  interrupted=true;
  // Bounded external-only interruption; no deletion on uncertain launch or shutdown.
  const deadline=setTimeout(()=>process.exit(code),options?.signalTests?options?.signalDeadlineMs??4000:4000);
  // Start independent owners even if a previously started close never resolves.
  const independent=Promise.allSettled(stops.map(stopOnce));
  void Promise.allSettled([independent,shutdown()]).finally(()=>{clearTimeout(deadline);process.exit(code);});
 }
 return {path,identity:{dev:created.dev,ino:created.ino},prepare(...callbacks){stops=callbacks;if(external||options?.signalTests)for(const [name,fn] of Object.entries(handlers))process.on(name,fn);},routeChildren(){
  if(!external)return;
  const names=['TMPDIR','TMP','TEMP'];
  const values=names.map(n=>process.env[n]);
  for(const n of names)process.env[n]=path;
  restore=()=>names.forEach((n,i)=>{if(values[i]===undefined)delete process.env[n];else process.env[n]=values[i];});
 },close(...callbacks) {
  if(callbacks.length&&!finished)stops=callbacks;
  return shutdown();
 }};
}

export function useScratch(scratch) {
 // Each browser script is a standalone Node process; Playwright and Python inherit these.
 scratch.routeChildren();
 return scratch.path;
}

export async function closeServer(server){
 if(!server?.listening)return;
 server.closeAllConnections?.();
 await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));
}
export async function closeChild(child){
 if(!child?.pid||child.exitCode!==null||child.signalCode!==null)return;
 const {once}=await import('node:events');
 const exit=once(child,'exit');
 child.kill();
 await exit;
}
