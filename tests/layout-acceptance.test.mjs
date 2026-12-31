import test from 'node:test';
import assert from 'node:assert/strict';
import {actualControlCovered,readingLayout,imageContextReadable} from './layout-acceptance.mjs';
const r=(x,y,width,height)=>({x,y,width,height});
test('reading behavior accepts a reasonably different compact row; rejects hidden, squeezed or overlapping reading',()=>{
 const g={viewport:r(0,0,390,844),toolbar:r(0,1,390,52),body:r(1,53,388,790),controls:[r(6,8,100,36),r(115,12,45,32),r(170,7,42,39)],scrollWidth:390};
 assert.ok(readingLayout(g).ok,'real single row taller than former 45px is still readable');
 for(const bad of [{...g,body:r(1,40,388,790)},{...g,body:r(0,53,150,790)},{...g,scrollWidth:450},{...g,controls:[r(8,5,100,20),r(8,31,100,20)]},{...g,controls:[r(360,8,60,36)]}])assert.equal(readingLayout(bad).ok,false,JSON.stringify(bad));
});
test('source guide frames may vary by relative scale, not point at unrelated controls',()=>{
 const target=r(100,80,220,34);assert.ok(actualControlCovered(r(95,78,230,38),target));assert.equal(actualControlCovered(r(320,80,220,34),target),false);assert.equal(actualControlCovered(r(105,85,20,10),target),false);assert.equal(actualControlCovered(r(0,0,1000,500),target),false);
});
test('actual image uses available figure and can be scrolled without clipping or distortion',()=>{
 const g={loaded:true,imageWidth:350,imageHeight:175,naturalWidth:1280,naturalHeight:640,figureWidth:350,containerWidth:350,scrollWidth:350,scrollable:false};assert.ok(imageContextReadable(g));assert.ok(imageContextReadable({...g,imageWidth:620,imageHeight:310,scrollWidth:620,scrollable:true}));assert.equal(imageContextReadable({...g,imageWidth:80,imageHeight:40}),false);assert.equal(imageContextReadable({...g,imageWidth:620,imageHeight:310,scrollWidth:620,scrollable:false}),false);assert.equal(imageContextReadable({...g,imageHeight:44}),false);
});
test('real Android Chrome fractional viewport geometry is not mistaken for horizontal overflow',()=>{
 const g={viewport:r(0,0,412,783),toolbar:r(0,0,412.19049072265625,42.761905670166016),body:r(0,42.761905670166016,412.19049072265625,740.4761962890625),controls:[r(4,4,13.452381134033203,34),r(378.1845397949219,4,30,34)],scrollWidth:412};
 assert.ok(readingLayout(g).ok,JSON.stringify(readingLayout(g)));
 assert.equal(readingLayout({...g,body:r(0,43,440,740),scrollWidth:440}).ok,false);
 assert.equal(readingLayout({...g,controls:[r(390,4,35,34)]}).ok,false);
});
