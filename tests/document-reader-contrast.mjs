import assert from 'node:assert/strict';

// WCAG 2.2 1.4.3 contrast for normal text, using the actual rendered text
// color and closest painted opaque background, not the document's DOM visibility.
export async function assertReadableDocumentText(locator,role){
 const proof=await locator.evaluate(el=>{
  const color=getComputedStyle(el).color;
  let background=null;
  for(let node=el;node;node=node.parentElement){
   const paint=getComputedStyle(node).backgroundColor;
   if(paint==='transparent'||/^rgba\(.*,\s*0\)$/u.test(paint))continue;
   background=paint;break;
  }
  return {color,background};
 });
 const luminance=value=>{
  const match=/^rgb\(\s*(\d+),\s*(\d+),\s*(\d+)\)$/u.exec(value||'');
  assert.ok(match,role+' expected actual solid painted color: '+JSON.stringify(proof));
  const [r,g,b]=match.slice(1).map(Number).map(c=>c/255).map(c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4);
  return .2126*r+.7152*g+.0722*b;
 };
 const fg=luminance(proof.color),bg=luminance(proof.background);
 const ratio=(Math.max(fg,bg)+.05)/(Math.min(fg,bg)+.05);
 assert.ok(ratio>=4.5,role+' actual normal-size reader text is not legible: '+JSON.stringify({...proof,contrast:ratio}));
 return {...proof,contrast:ratio};
}
