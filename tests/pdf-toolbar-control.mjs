// Keep the existing desktop controls and exercise the same actions through
// the mobile presentation drawer. Never use force or click hidden originals.
export async function pdfTool(page,role,name){
 const selector=page.getByRole(role,{name,exact:true});
 if(await selector.isVisible())return selector;
 const more=page.locator('#reader-overflow summary');
 const drawer=page.locator('#reader-overflow');
 if(!await more.isVisible())return selector;
 if(await drawer.getAttribute('open')===null)await more.click();
 const item=drawer.getByRole(role,{name,exact:true});
 await item.waitFor();
 return item;
}
export async function closePdfTools(page){
 const drawer=page.locator('#reader-overflow');
 if(await drawer.getAttribute('open')!==null)await page.locator('#reader-overflow summary').click();
}
