import {chromium,webkit} from 'playwright';import assert from 'node:assert/strict';import {mkdir,writeFile,readFile} from 'node:fs/promises';import {createHash} from 'node:crypto';import {join,resolve} from 'node:path';import {createServer} from 'node:http';
import {actualControlCovered,imageContextReadable} from './layout-acceptance.mjs';
const out=process.env.SOP_CAPTURE_DIR;assert.ok(out);await mkdir(out);const hash=b=>createHash('sha256').update(b).digest('hex'),receipt=JSON.parse(await readFile('illustrated-sop/capture.json')),guide={...receipt.currentGuide,pairs:receipt.folderUiUpdate.pairs,singleMobile:receipt.folderUiUpdate.singleMobile,marks:[...receipt.currentGuide.marks.filter(m=>!receipt.folderUiUpdate.replacedHistoricalMarks.includes(m.class)),...receipt.folderUiUpdate.marks.filter(m=>!receipt.mobileFilesLocationUpdate.replacedFolderMarks.includes(m.class)),...receipt.mobileFilesLocationUpdate.marks.filter(m=>!receipt.confirmedMobilePathUpdate.replacedMobileMarks.includes(m.class)),...receipt.confirmedMobilePathUpdate.marks]},source={html:hash(await readFile('illustrated-sop/index.html')),css:hash(await readFile('illustrated-sop/style.css'))},captures=[],checks=[];
// Replace only the source-derived coordinates belonging to the six new actual
// folder captures. All unrelated historical marks keep their exact receipts.
const markPrefixes={
 '01-select-desktop.png':'guide-folder-ui-0',
 '01-select-mobile.png':'guide-folder-ui-1',
 'native-desktop-path-settings.png':'guide-folder-ui-2',
 'native-desktop-remember-reopen.png':'guide-folder-ui-4',
 'webkit-remember-name.png':'guide-confirmed-mobile-0',
 'webkit-reselect-name.png':'guide-confirmed-mobile-1',
};
const updatedMarks=receipt.simplifiedLibraryUpdate.active.flatMap(q=>q.controls.map((control,i)=>({class:markPrefixes[q.file]+'-'+i,control})));
assert.equal(updatedMarks.length,15);
const replacedMarks=new Set(updatedMarks.map(m=>m.class));assert.equal(replacedMarks.size,updatedMarks.length);
assert.ok(updatedMarks.every(m=>guide.marks.some(prior=>prior.class===m.class)),'Replacement must correspond to one exact existing guide mark');
guide.marks=[...guide.marks.filter(m=>!replacedMarks.has(m.class)),...updatedMarks];
guide.marks.push(
 {class:'legacy-office-desktop-mark',control:{x:49.8,y:136.032,width:65.16,height:21.06}},
 {class:'legacy-office-mobile-mark',control:{x:49.92,y:155.044,width:64.155,height:17.264}},
 {class:'local-epub-desktop-mark',control:{x:140,y:417,width:202,height:40}},
 {class:'local-epub-mobile-mark',control:{x:20,y:462,width:202,height:40}},
 {class:'local-numbers-desktop-mark',control:{x:140.5,y:325.734375,width:305.171875,height:38.59375}},
 {class:'local-numbers-mobile-mark',control:{x:20.5,y:361.734375,width:305.171875,height:38.59375}}
);
const actualNew=receipt.stepwiseGuideUpdate.currentLibrary.captures;
const newFiles=new Set(actualNew.map(q=>q.file));
const numberedMarks=receipt.stepwiseGuideUpdate.annotations.filter(q=>newFiles.has(q.file)||q.class.startsWith('stepwise-')).map(q=>({class:q.class,control:q.control}));
const numberedNames=new Set(numberedMarks.map(q=>q.class));
guide.marks=[...guide.marks.filter(q=>!numberedNames.has(q.class)),...numberedMarks].filter(q=>!q.class.startsWith("stepwise-native-picker-"));

const scope=receipt.realPathSearchCorrection,retiredScope=new Set(scope.retiredMarks);
guide.marks=[...guide.marks.filter(q=>!retiredScope.has(q.class)),...scope.marks.map(q=>({class:q.class,control:q.control}))];
guide.singleDesktop=scope.singleDesktop;
const topic=receipt.desktopTopicUpdate,retiredTopic=new Set(topic.retiredMarks);guide.marks=[...guide.marks.filter(q=>!retiredTopic.has(q.class)),...topic.marks];

const server=createServer(async(req,res)=>{const path=new URL(req.url,'http://127.0.0.1').pathname;if(!/^\/sop\/(?:index\.html|style\.css|images\/[a-z0-9-]+\.png)$/.test(path)){res.writeHead(404).end();return;}try{const b=await readFile(resolve('pages-output'+path));res.writeHead(200,{'Content-Security-Policy':"default-src 'self'; style-src 'self'; img-src 'self'",'Content-Type':path.endsWith('.png')?'image/png':path.endsWith('.css')?'text/css':'text/html'});res.end(b);}catch{res.writeHead(404).end();}});await new Promise(r=>server.listen(0,'127.0.0.1',r));try{
for(const [name,engine] of [['chromium',chromium],['webkit',webkit]]){const browser=await engine.launch();try{for(const width of [320,375,390,430,1280]){const page=await browser.newPage({viewport:{width,height:844},deviceScaleFactor:1,isMobile:width<900,hasTouch:width<900});try{await page.goto('http://127.0.0.1:'+server.address().port+'/sop/index.html');const initial=width<761?'mobile':'desktop';assert.equal(await page.locator('.mode-'+initial).isVisible(),true);assert.equal(await page.locator('.mode-'+(initial==='mobile'?'desktop':'mobile')).isVisible(),false);
for(const mode of ['desktop','mobile']){await page.locator('.'+mode+'-mode-link').click();const active=page.locator('.mode-'+mode),inactive=page.locator('.mode-'+(mode==='desktop'?'mobile':'desktop'));assert.equal(await active.isVisible(),true);assert.equal(await inactive.isVisible(),false);assert.equal(await active.locator('.toc').count(),1);assert.equal(await active.locator('figure.'+(mode==='desktop'?'mobile':'desktop')).count(),0);const rows=await active.locator('figure.'+mode+' .operation-context').all();assert.equal(rows.length,mode==='desktop'?guide.pairs+guide.singleDesktop+topic.captures.length-topic.retired.length+3:guide.pairs+guide.singleMobile+3);
for(const [i,row] of rows.entries()){await row.scrollIntoViewIfNeeded();const r=await row.evaluate(el=>{const img=el.querySelector('img'),q=img.getBoundingClientRect(),figure=img.closest('figure'),ancestors=[el,...(figure&&figure!==el?[figure]:[])],scroller=ancestors.find(a=>['auto','scroll'].includes(getComputedStyle(a).overflowX)&&a.scrollWidth>a.clientWidth)||el;return {imageWidth:q.width,imageHeight:q.height,naturalWidth:img.naturalWidth,naturalHeight:img.naturalHeight,figureWidth:figure?.clientWidth||el.clientWidth,containerWidth:scroller.clientWidth,scrollWidth:scroller.scrollWidth,scrollable:['auto','scroll'].includes(getComputedStyle(scroller).overflowX),file:img.src.split('/').at(-1),loaded:img.complete&&img.naturalWidth>0};});assert.ok(imageContextReadable(r),name+' '+width+' accessible full image context '+i+' '+JSON.stringify(r));if(width===390||width===1280){const png=await row.locator("../..").screenshot({scale:'css'}),file=name+'-'+width+'-'+mode+'-context-'+i+'.png';await writeFile(join(out,file),png);captures.push({file,sha256:hash(png),bytes:png.length});}}
for(const mark of guide.marks){const node=page.locator('.'+mark.class);assert.equal(await node.count(),1);if(!await node.isVisible())continue;const q=await node.evaluate(e=>{const b=e.getBoundingClientRect(),img=e.parentElement.querySelector('img'),i=img.getBoundingClientRect();return {x:b.x-i.x,y:b.y-i.y,w:b.width,h:b.height,sx:i.width/img.naturalWidth,sy:i.height/img.naturalHeight,style:getComputedStyle(e).borderTopColor};});const r=mark.control;assert.ok(actualControlCovered({x:q.x,y:q.y,width:q.w,height:q.h},{x:r.x*q.sx,y:r.y*q.sy,width:r.width*q.sx,height:r.height*q.sy}),mark.class+' source control coverage');const [red,green,blue]=q.style.match(/[\d.]+/g).map(Number);assert.ok(red>green&&red>blue,mark.class+' red frame');}
// Check every actual label against every *other* label and target, not merely
// against its own frame. This detects the iPhone user's overlapping red words.
assert.equal(await page.locator('figure.native-picker').count(),1,'one shared real chooser illustration');
assert.equal(await page.locator('img[src$="sop-native-folder.png"]').count(),0);assert.equal(await page.locator('img[src$="topic-root-native.png"]').count(),1);assert.equal(await page.locator('img[src$="topic-dropdown-open.png"]').count(),1);
const crossCollisions=await page.evaluate(()=>{
 const num=v=>{const n=parseFloat(v);return Number.isFinite(n)?n:0};
 const rect=r=>({x:r.x,y:r.y,r:r.right,d:r.bottom});
 const hit=(a,b)=>Math.min(a.r,b.r)-Math.max(a.x,b.x)>1&&Math.min(a.d,b.d)-Math.max(a.y,b.y)>1;
 return [...document.querySelectorAll('figure')].filter(f=>f.getBoundingClientRect().height>0).flatMap(f=>{
  const img=f.querySelector('img'),ir=rect(img.getBoundingClientRect()),out=[];
  const a=[...f.querySelectorAll('[data-mark]')].map(m=>{
   const q=m.getBoundingClientRect(),s=getComputedStyle(m,'::before'),style=getComputedStyle(m),bw=num(style.borderLeftWidth),bh=num(style.borderTopWidth),w=num(s.width),h=num(s.height);
   const x=q.left+bw+(s.left==='auto'?q.width-bw*2-num(s.right)-w-num(s.marginRight):num(s.left)+num(s.marginLeft));
   const y=q.top+bh+(s.top==='auto'?q.height-bh*2-num(s.bottom)-h-num(s.marginBottom):num(s.top)+num(s.marginTop));
   return {mark:m.className,label:{x,y,r:x+w,d:y+h},frame:rect(q),border:num(s.borderLeftWidth)};
  });
  for(let i=0;i<a.length;i++){const u=a[i];if(u.border!==0)out.push(['label boxed',u.mark]);
   if(u.label.x<ir.x-3||u.label.r>ir.r+3||u.label.y<ir.y-3||u.label.d>ir.d+3)out.push(['label clipped',u.mark]);
   for(let j=0;j<a.length;j++)if(i!==j){if(i<j&&hit(u.label,a[j].label))out.push(['labels overlap',u.mark,a[j].mark]);if(hit(u.label,a[j].frame))out.push(['label covers another target',u.mark,a[j].mark]);}
  }
  return out.map(x=>[img.src.split('/').at(-1),...x]);
 });
});
assert.deepEqual(crossCollisions,[],name+' '+width+' cross-label visual collisions');
for(const figure of await active.locator('figure').all()){
 const result=await figure.evaluate(e=>{const img=e.querySelector('img'),ib=img.getBoundingClientRect(),marks=[...e.querySelectorAll('[data-mark]')].map(m=>{const b=m.getBoundingClientRect(),s=getComputedStyle(m,'::before'),v=parseFloat,a=getComputedStyle(m),bw=v(a.borderLeftWidth)||0,bh=v(a.borderTopWidth)||0,w=v(s.width),h=v(s.height),x=b.left+bw+(s.left==='auto'?b.width-bw*2-v(s.right)-w-(v(s.marginRight)||0):v(s.left)+(v(s.marginLeft)||0)),y=b.top+bh+(s.top==='auto'?b.height-bh*2-v(s.bottom)-h-(v(s.marginBottom)||0):v(s.top)+(v(s.marginTop)||0));return {number:Number(m.dataset.mark),callout:m.dataset.callout,content:s.content,color:s.color,position:s.position,within:x>=ib.left-3&&y>=ib.top-3&&x+w<=ib.right+3&&y+h<=ib.bottom+3,adjacent:(x+w<=b.left+4||x>=b.right-4||y+h<=b.top+4||y>=b.bottom-4)}}),actions=[...e.querySelectorAll('[data-action-number]')].map(m=>Number(m.dataset.actionNumber));return {marks,actions,caption:!!e.querySelector('figcaption .figure-actions'),image:e.querySelector('img')?.naturalWidth??0};});
 assert.ok(result.caption&&result.image>0&&result.marks.length>0);
 assert.deepEqual(result.marks.map(m=>m.number).sort((a,b)=>a-b),result.actions);
 assert.ok(result.marks.every(m=>m.callout.startsWith(m.number+' ')&&/[一-龥]/.test(m.callout)&&m.content==='"'+m.callout+'"'&&(()=>{const [r,g,b]=m.color.match(/[\d.]+/g).map(Number);return r>g&&r>b;})()&&m.position==='absolute'&&m.within&&m.adjacent),JSON.stringify(result));
}
// Actual controls in the clean restored source screenshots, not guessed percentages.
const restored=JSON.parse(await readFile('illustrated-sop/capture.json')).publicTemplate.devices.flatMap(v=>v.evidence??[]).filter(q=>q.file.endsWith('-07-restored.png'));
assert.equal(restored.length,2);
for(const record of restored){
 const device=record.file.startsWith('desktop-')?'desktop':'mobile';if(device!==mode)continue;const row=page.locator('.result-'+device),rects=record.controls,roles=['view','page','slider'];
 assert.equal(await row.locator('.context-mark').count(),rects.length);
 for(const [i,rect] of rects.entries()){
  const observed=await row.locator('.returned-'+roles[i]).evaluate(el=>{const b=el.getBoundingClientRect(),img=el.parentElement.querySelector('img'),q=img.getBoundingClientRect(),badge=getComputedStyle(el,'::before');return {bounds:[b.x-q.x,b.y-q.y,b.width,b.height],scale:q.width/img.naturalWidth,scaleY:q.height/img.naturalHeight,badgeTop:badge.top,badgePosition:badge.position};});
  const wanted=[rect.x*observed.scale,rect.y*observed.scaleY,rect.width*observed.scale,rect.height*observed.scaleY];
  const asRect=([x,y,width,height])=>({x,y,width,height});assert.ok(actualControlCovered(asRect(observed.bounds),asRect(wanted)),name+' '+width+' restored control coverage '+mode+' '+roles[i]+' '+JSON.stringify({observed,wanted}));
  assert.equal(observed.badgePosition,'absolute');assert.ok(parseFloat(observed.badgeTop)>=0,'badge must not cover prior toolbar');
 }
}
for(const img of await active.locator('.mobile .operation-context img').all()){const q=await img.evaluate(img=>{const q=img.getBoundingClientRect(),el=img.parentElement,figure=img.closest('figure'),scroller=[el,figure].filter(Boolean).find(a=>['auto','scroll'].includes(getComputedStyle(a).overflowX)&&a.scrollWidth>a.clientWidth)||el;return {imageWidth:q.width,imageHeight:q.height,naturalWidth:img.naturalWidth,naturalHeight:img.naturalHeight,figureWidth:figure?.clientWidth||el.clientWidth,containerWidth:scroller.clientWidth,scrollWidth:scroller.scrollWidth,scrollable:['auto','scroll'].includes(getComputedStyle(scroller).overflowX),loaded:img.complete&&img.naturalWidth>0};});assert.ok(imageContextReadable(q),JSON.stringify(q));}assert.equal(await page.locator('a[href^="images/"]').count(),0);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width,name+' '+width+' overflow');const nav=active.locator('.toc a').nth(2);if(width===1280)await nav.click();else await nav.tap();assert.ok(new URL(page.url()).hash);assert.equal(await active.isVisible(),true);await page.reload();assert.equal(await active.isVisible(),true);assert.equal(await inactive.isVisible(),false);checks.push({name,width,mode,anchorReload:true,actualTap:width<900,actualDesktopClick:width===1280,overflow:0});}}finally{await page.close();}}}finally{await browser.close();}}
}finally{await new Promise(r=>server.close(r));}
await writeFile(join(out,'capture.json'),JSON.stringify({schema:'sop-actual-static-responsive-guide-v1',source,commit:process.env.GITHUB_SHA,checks,captures,publicPublisherGuide:true,physicalPhone:false},null,2));
