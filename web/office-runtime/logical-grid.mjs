// Compact, exact source runs. A repeated empty or populated source cell is
// represented by its logical span, not millions of eagerly cloned DOM nodes.
export function logicalRuns(items,countOf){
 const runs=[];let total=0;
 for(const item of items){const count=countOf(item);if(!Number.isSafeInteger(count)||count<1||!Number.isSafeInteger(total+count))throw Error('invalid-grid-repeat');runs.push({start:total,end:total+count,item});total+=count;}
 return {runs,total,at(index){if(!Number.isSafeInteger(index)||index<0||index>=total)return undefined;let lo=0,hi=runs.length;while(lo<hi){const mid=Math.floor((lo+hi)/2);if(runs[mid].end<=index)lo=mid+1;else hi=mid;}return runs[lo].item;}};
}
// Window dimensions are a rendering choice only; every logical coordinate
// remains available via native scroll/range navigation, never omitted.
export function gridWindow(total,start,extent){
 if(!Number.isSafeInteger(total)||total<1||!Number.isSafeInteger(start)||start<0||start>=total||!Number.isSafeInteger(extent)||extent<1)throw Error('invalid-grid-window');
 return {start,end:start+Math.min(extent,total-start)};
}
