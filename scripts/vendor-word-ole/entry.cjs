const WordOleExtractor=require('word-extractor/lib/word-ole-extractor.js'),Reader=require('word-extractor/lib/buffer-reader.js');
const Allocation=require('word-extractor/lib/ole-allocation-table.js'),Directory=require('word-extractor/lib/ole-directory-tree.js'),Compound=require('word-extractor/lib/ole-compound-doc.js');
// Legacy OLE parser safety fences, attached only inside one read-only worker.
// Reject cycles, invalid offsets and oversized declared streams before allocation.
Allocation.prototype.getSecIdChain=function(start){const ids=[],seen=new Set();let id=start;while(id>=0){if(!Number.isInteger(id)||id>=this._table.length||seen.has(id)||ids.length>=32768)throw Error('invalid-sector-chain');seen.add(id);ids.push(id);id=this._table[id];}if(id!==-1&&id!==-2)throw Error('invalid-sector-end');return ids;};
const walk=Directory.prototype._buildHierarchy,seenStorage=new WeakSet();
Directory.prototype._buildHierarchy=function(entry){if(!entry||seenStorage.has(entry))throw Error('directory-cycle');seenStorage.add(entry);return walk.call(this,entry);};
Directory.prototype._getChildIds=function(storage){const ids=[],seen=new Set(),pending=storage.storageDirId>=0?[storage.storageDirId]:[];while(pending.length){const id=pending.pop();if(!Number.isInteger(id)||id<0||id>=this._entries.length||seen.has(id)||ids.length>=32768)throw Error('directory-cycle');seen.add(id);ids.push(id);const x=this._entries[id];if(!x||['__proto__','constructor','prototype'].includes(x.name)||x.size<0||x.size>16*1024*1024)throw Error('directory-entry');if(x.left!==-1)pending.push(x.left);if(x.right!==-1)pending.push(x.right);}return ids;};
for(const [method,key] of [['_readSectors','secSize'],['_readShortSectors','shortSecSize']]){
 const old=Compound.prototype[method];Compound.prototype[method]=function(ids){if(!Array.isArray(ids)||ids.some(i=>!Number.isSafeInteger(i)||i<0)||ids.length*this._header[key]>16*1024*1024)throw Error('sector-bounds');return old.call(this,ids);};
}
const oldRead=Reader.prototype.read;
Reader.prototype.read=function(out,offset,length,pos){if(!Number.isSafeInteger(pos)||pos<0||!Number.isSafeInteger(length)||length<0||pos+length>this._buffer.length||offset<0||offset+length>out.length)throw Error('read-bounds');return oldRead.call(this,out,offset,length,pos);};
const extract=WordOleExtractor.prototype.extractWordDocument;
WordOleExtractor.prototype.extractWordDocument=function(doc,b){if(b.length<0x01a6||(b.readUInt16LE(0xA)&0x8100))throw Error('encrypted-or-invalid');let chars=0;for(const p of [0x4c,0x50,0x54,0x5c,0x60,0x64,0x68])chars+=b.readUInt32LE(p);if(chars>2000000)throw Error('reading-limit');return extract.call(this,doc,b);};
const pieces=WordOleExtractor.prototype.writePieces;
WordOleExtractor.prototype.writePieces=function(b,table){let p=b.readUInt32LE(0x1a2),n=0;while(p<table.length&&table[p]===1){if(p+3>table.length||++n>32768)throw Error('piece-table');p+=3+table.readUInt16LE(p+1);}if(p+5>table.length||table[p]!==2)throw Error('piece-table');const size=table.readUInt32LE(p+1);if(size<4||(size-4)%12||size>table.length-(p+5)||size>4+32768*12)throw Error('piece-table');return pieces.call(this,b,table);};
self.onmessage=async e=>{
 try{
  const b=Buffer.from(e.data.bytes);if(b.length<512||b.length>16*1024*1024||b.readUInt32LE(0)!==0xe011cfd0)throw Error();
  const shift=b.readUInt16LE(30),mini=b.readUInt16LE(32);if(![9,12].includes(shift)||mini!==6)throw Error('sector-size');
  const sec=1<<shift,count=Math.floor(b.length/sec)-1;
  if(count<1||[44,64,72].some(p=>b.readUInt32LE(p)>count)||b.readUInt32LE(56)!==4096||b.length%sec!==0)throw Error('invalid-cfb-size');
  const doc=await new WordOleExtractor().extract(new Reader(b));
  const parts=[['頁首',doc.getHeaders?.()],['正文',doc.getBody?.()],['註腳',doc.getFootnotes?.()],['尾註',doc.getEndnotes?.()],['文字方塊',doc.getTextboxes?.()],['頁尾',doc.getFooters?.()]];
  let total=0;const result=[];for(const [label,text] of parts)if(typeof text==='string'&&text.trim()){total+=text.length;if(total>2000000)throw Error();result.push({label,text});}
  if(!result.length)throw Error();self.postMessage({ok:true,result});
 }catch{self.postMessage({ok:false});}
};
