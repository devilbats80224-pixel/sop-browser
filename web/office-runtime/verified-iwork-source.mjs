// Native library container populated using the exact checked original archive
// once. The vendor's normal fromBytes path expands every ZIP member itself;
// avoid doing that a second time after integrity preflight.
import {openLocalZip} from '../local-zip.mjs';
import {IWorkContainer,canonicalIwaName} from './cupertino-files/dist/tsp/package.js';
import {verifyIwaSource} from './iwork-source.mjs';
import {ObjectStore} from './cupertino-files/dist/tsp/store.js';
import {drawableParent} from './cupertino-files/dist/tsd/schema.js';
import {tableInfoOwner} from './cupertino-files/dist/tst/tables.js';
import {SHARED_REFERENCE_EXTRACTORS} from './cupertino-files/dist/tsa/extractors.js';
import {TP_REFERENCE_EXTRACTORS,TP_TYPE} from './cupertino-files/dist/pages/schema.js';
import {PagesDocument} from './cupertino-files/dist/pages/document.js';
import {NumbersDocument} from './cupertino-files/dist/numbers/document.js';
async function members(zip){
 const result=[];
 for(const name of zip.names){const isDirectory=name.endsWith('/'),data=isDirectory?new Uint8Array(0):await zip.readBytes(name);result.push({name,data,isDirectory});}
 return result;
}
export async function verifiedIworkDocument(kind,source){
 if(!['pages','numbers'].includes(kind)||!(source instanceof Blob))throw Error('invalid-iwork-source');
 const container=new IWorkContainer(),archive=await openLocalZip(source);
 const files=archive.names.filter(n=>!n.endsWith('/'));
 const first=files[0]?.split('/')[0];if(first&&files.every(n=>n.startsWith(first+'/')))container.prefix=first+'/';
 const stripped=name=>name.slice(container.prefix.length);
 if(files.some(n=>stripped(n)==='.iwph'||stripped(n).endsWith('/.iwph')))throw Error('encrypted-iwork');
 const nested=files.filter(n=>stripped(n).toLowerCase().endsWith('index.zip'));
 if(nested.length>1)throw Error('ambiguous-iwork-index');
 for(const name of archive.names){
  if(name===nested[0]){container.indexZipEntry=name;
   const inner=await openLocalZip(await archive.readBlob(name));container.inner=await members(inner);
   // The native read-only model only uses non-index outer files and exact
   // inner IWA members; the nested raw archive is not retained a second time.
   container.outer.push({name,data:new Uint8Array(0),isDirectory:false});
  }else{const isDirectory=name.endsWith('/'),data=isDirectory?new Uint8Array(0):await archive.readBytes(name);container.outer.push({name,data,isDirectory});}
 }
 const entries=nested.length?container.inner:container.outer;
 for(const e of entries){if(e.isDirectory||!e.name.endsWith('.iwa'))continue;
  const name=canonicalIwaName(nested.length?e.name:stripped(e.name));if(container.iwaFiles.has(name))throw Error('duplicate-iwork-owner');
  verifyIwaSource(e.data);container.iwaFiles.set(name,e.data);
 }
 if(!container.iwaFiles.size)throw Error('not-modern-iwork');
 const extractors=kind==='pages'?new Map([...SHARED_REFERENCE_EXTRACTORS,...TP_REFERENCE_EXTRACTORS]):SHARED_REFERENCE_EXTRACTORS;
 const store=new ObjectStore(container,{app:kind,referenceExtractors:extractors,containerParentOf:(type,message)=>drawableParent(type,message)??tableInfoOwner(type,message)});
 const docObject=store.findByType(kind==='pages'?TP_TYPE.DOCUMENT:1);if(!docObject)throw Error('missing-iwork-document');
 return {doc:new (kind==='pages'?PagesDocument:NumbersDocument)(container,store,docObject),partial:store.components.some(x=>!!x.loadError)};
}
