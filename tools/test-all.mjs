// Every test that needs no accounts, with its own dev server: npm test [suite …]
//   JOBS=3 suites at a time; a Mac uses its graphics card (GPU=0: software rendering, as in CI, minutes instead of
//   seconds for the sequence suites); the regress suite's pictures are always software. Logs in renders/tests/<suite>.log
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';

const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),LOGS=path.join(ROOT,'renders','tests');
const SUITES={
  check:['npx','eslint','.'],
  build:['npx','vite','build','--outDir',path.join(LOGS,'dist'),'--emptyOutDir','--logLevel','warn'],
  regress:['node','tools/regress/test-regress.mjs','URL'],
  i18n:['node','tools/i18n/test-ui-lang.mjs','URL'],
  export:['node','tools/export/test-export.mjs','URL'],
  text:['node','tools/text/test-text-fx.mjs','URL'],
  timeline:['node','tools/timeline/test-keys.mjs','URL'],
  recents:['node','tools/welcome/test-recents.mjs','URL'],
  locale:['node','tools/i18n/test-store-locale.mjs','URL'],
  sequence:['node','tools/sequence/test-sequence.mjs','URL'],
  present:['node','tools/sequence/test-present.mjs','URL'],
};
const names=process.argv.slice(2);
for(const n of names)if(!SUITES[n]){console.error('Unknown suite '+n+'. Suites: '+Object.keys(SUITES).join(', '));process.exit(2);}
const queue=names.length?names:Object.keys(SUITES);
fs.mkdirSync(LOGS,{recursive:true});
const server=await createServer({root:ROOT,logLevel:'error',server:{port:0,strictPort:false,hmr:false}});
await server.listen();
const url=server.resolvedUrls.local[0],failed=[];
const env=Object.assign({},process.env);delete env.NODE_ENV;  // vite's server sets it to development, which would make the build a development one
if(env.GPU===undefined&&process.platform==='darwin')env.GPU='1';if(env.GPU==='0')delete env.GPU;
const run=n=>new Promise(res=>{
  const t=Date.now(),log=path.join(LOGS,n+'.log'),[cmd,...args]=SUITES[n].map(a=>a==='URL'?url:a),fd=fs.openSync(log,'w');
  const p=spawn(cmd,args,{cwd:ROOT,env,stdio:['ignore',fd,fd]});
  p.on('exit',code=>{fs.closeSync(fd);console.log((code===0?'ok    ':'FAIL  ')+n.padEnd(10)+Math.round((Date.now()-t)/1000)+' s');
    if(code!==0){failed.push(n);console.log(fs.readFileSync(log,'utf8').split('\n').filter(l=>/FAIL|error/i.test(l)).slice(0,12).join('\n')||'      see '+log);}
    res();});
});
await Promise.all(Array.from({length:Math.max(1,+process.env.JOBS||3)},async()=>{while(queue.length)await run(queue.shift());}));
await server.close();
console.log(failed.length?'\nfailed: '+failed.join(', '):'\nall suites passed');process.exit(failed.length?1:0);
