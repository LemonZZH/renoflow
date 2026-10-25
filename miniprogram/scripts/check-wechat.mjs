// Optional official compiler check. It does not replace an IDE / device run.
import {existsSync, readdirSync, mkdirSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
const tools=process.env.WECHAT_COMPILER_DIR||'/Applications/wechatwebdevtools.app/Contents/Resources/app.asar.unpacked/node_modules/wcc-exec';
for(const binary of ['wcc','wcsc'])if(!existsSync(path.join(tools,binary)))throw new Error('Set WECHAT_COMPILER_DIR to the official wcc/wcsc directory');
const files=[];
function scan(dir){for(const entry of readdirSync(dir,{withFileTypes:true})){const file=path.join(dir,entry.name);if(entry.isDirectory())scan(file);else files.push(file)}}
scan('dist');mkdirSync('../artifacts',{recursive:true});
for(const [binary,ext] of [['wcc','.wxml'],['wcsc','.wxss']]){
 const result=spawnSync(path.join(tools,binary),[...files.filter(f=>f.endsWith(ext)),'-o',`../artifacts/${binary}-compiled.js`],{encoding:'utf8'});
 if(result.status!==0)throw new Error(result.stderr||result.stdout||`${binary} failed`);
}
console.log('PASS: official WXML/WXSS compiler check; no IDE or device claim');
