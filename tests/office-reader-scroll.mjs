// The real reader loads the next ordered source items when the viewport
// reaches the continuation. Tests must actually scroll before selecting a
// source item outside the initial viewport; no source/semantic assertion is
// relaxed and completion cannot be inferred from a missing continuation.
export async function revealOfficeItem(page,scope,reader,target){
 while(!await target.count()){
  const more=scope.getByRole('button',{name:'載入後續內容',exact:true});
  await Promise.race([target.waitFor({state:'attached'}),more.waitFor()]);
  if(await target.count())break;
  const state=await more.evaluateAll(nodes=>nodes[0]?{text:nodes[0].textContent,failed:nodes[0].dataset.readingFailed}:null);
  if(!state){await target.waitFor({state:'attached'});break;}
  if(state.failed)throw Error('Reader reported an actual source rendering failure: '+state.text);
  // Scroll the reader rather than chasing the moving observer sentinel.
  await reader.evaluate(e=>{e.scrollTop=e.scrollHeight;});
  if(!await page.evaluate(()=>typeof IntersectionObserver==='function')&&await more.count())await more.click();
  await page.waitForFunction(({before})=>{const n=document.querySelector('.document-panel:not([hidden]) .reading-more');return !n||n.textContent!==before;},{before:state.text});
 }
 await target.scrollIntoViewIfNeeded();
}
