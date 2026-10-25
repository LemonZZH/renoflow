import {cp, mkdir, readdir, access, readFile} from 'node:fs/promises';
import path from 'node:path';
const app=JSON.parse(await readFile('app.json','utf8'));
for(const page of app.pages)for(const ext of ['ts','wxml','json'])await access(`${page}.${ext}`);
await mkdir('dist',{recursive:true});
for (const file of ['app.json','app.wxss','sitemap.json']) await cp(file,path.join('dist',file));
async function copy(dir){for(const entry of await readdir(dir,{withFileTypes:true})){const src=path.join(dir,entry.name);if(entry.isDirectory())await copy(src);else if(/\.(wxml|wxss|json)$/.test(src)){const dest=path.join('dist',src);await mkdir(path.dirname(dest),{recursive:true});await cp(src,dest)}}}
await copy('pages');await copy('components');
for(const page of app.pages)await access(`dist/${page}.js`);
console.log(`Mini Program: ${app.pages.length} pages compiled and checked in dist/`);
