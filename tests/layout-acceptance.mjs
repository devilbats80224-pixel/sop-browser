// Behavior checks, independent of CSS pixel-perfect implementation details.
const right=r=>r.x+r.width,bottom=r=>r.y+r.height;
const valid=r=>r&&[r.x,r.y,r.width,r.height].every(Number.isFinite)&&r.width>0&&r.height>0;
const inside=(a,b)=>Math.floor(a.x)>=Math.floor(b.x)&&Math.floor(a.y)>=Math.floor(b.y)&&Math.ceil(right(a))<=Math.ceil(right(b))&&Math.ceil(bottom(a))<=Math.ceil(bottom(b));
export function actualControlCovered(frame,target,{targetCoverage=.9,frameCoverage=.8}={}){
 if(!valid(frame)||!valid(target))return false;
 const area=Math.max(0,Math.min(right(frame),right(target))-Math.max(frame.x,target.x))*Math.max(0,Math.min(bottom(frame),bottom(target))-Math.max(frame.y,target.y));
 return area/(target.width*target.height)>=targetCoverage&&area/(frame.width*frame.height)>=frameCoverage;
}
export function readingLayout(g){
 const reasons=[];if(!valid(g?.toolbar)||!valid(g?.body)||!valid(g?.viewport))return {ok:false,reasons:['Reading toolbar or page unavailable']};
 const {toolbar,body,viewport}=g,controls=(g.controls||[]).filter(valid);
 if(!inside(toolbar,viewport)||!inside(body,viewport)||g.scrollWidth>viewport.width)reasons.push('Toolbar or reading area extends beyond viewport');
 if(Math.floor(body.y)<Math.floor(bottom(toolbar)))reasons.push('Toolbar overlaps document content');
 if(toolbar.height>=body.height||body.width<toolbar.width*.9)reasons.push('Reading area is unnecessarily squeezed');
 if(!controls.length||controls.some(x=>!inside(x,toolbar)))reasons.push('Toolbar control is hidden or clipped');
 if(controls.length&&Math.max(...controls.map(x=>x.y))>=Math.min(...controls.map(bottom)))reasons.push('Toolbar controls occupy multiple vertical rows');
 return {ok:reasons.length===0,reasons};
}
export function imageContextReadable(g){
 if(!g?.loaded||![g.imageWidth,g.imageHeight,g.naturalWidth,g.naturalHeight,g.figureWidth,g.containerWidth,g.scrollWidth].every(x=>Number.isFinite(x)&&x>0))return false;
 const aspect=g.imageWidth/g.imageHeight,expected=g.naturalWidth/g.naturalHeight;
 // Aspect is an actual image fidelity property; no exact rendered size is demanded.
 if(Math.abs(aspect/expected-1)>.025)return false;
 // Use the available figure rather than a fixed width, height or device scale.
 // A deliberately larger image is fine when its own scroller exposes it.
 if(g.imageWidth<Math.min(g.figureWidth,g.naturalWidth)*.85)return false;
 if(Math.ceil(g.imageWidth)>Math.ceil(g.containerWidth)&&!(g.scrollable&&Math.ceil(g.scrollWidth)>=Math.ceil(g.imageWidth)))return false;
 return true;
}
