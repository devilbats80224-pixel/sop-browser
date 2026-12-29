import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const html=readFileSync(new URL('../web/index.html',import.meta.url),'utf8');
const app=readFileSync(new URL('../web/app.js',import.meta.url),'utf8');
test('one visible folder picker, direct files, search before optional settings',()=>{
 assert.doesNotMatch(html,/id="(?:folder-more|open-current-folder)"/);
 assert.match(html,/<button id="pick-files"[^>]*>/);
 assert.ok(html.indexOf('id="query"')<html.indexOf('id="sop-storage"'));
 const settings=html.slice(html.indexOf('id="sop-storage"'),html.indexOf('</details>',html.indexOf('id="sop-storage"')));
 assert.match(settings,/id="mobile-folder-location"/);
 assert.match(settings,/id="sop-storage-summary"/);
 assert.match(app,/chooseLocalFolder\(canStartInCurrentFolder\(\)\?state\.root:null\)/);
 assert.match(app,/\$\('refresh'\)\.hidden=[^;]+/);
 assert.doesNotMatch(app,/refresh'\)\.onclick=.*pick-folder/);
});
