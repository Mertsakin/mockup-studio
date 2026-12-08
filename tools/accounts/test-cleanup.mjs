// The nightly clean-up (services/cleanup/) against the local Supabase and the storage Worker's local R2: the storage
// Worker (8787) stores the files as the studio would, the clean-up Worker (8788, same local R2 through --persist-to)
// runs on POST /run (a local-only token). One user with: a project using image A; a project in the trash for 40
// days (its document and image B); image C used by nothing; a project folder whose row is gone (deleted for good).
// After the run: the old trashed project and its files are gone, B and C are gone (rows, files, storage count), A and
// the live project stay, the stray folder is gone; a second run finds nothing.
// node tools/accounts/test-cleanup.mjs   (npx supabase start first; Docker)
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createClient} from '@supabase/supabase-js';
import {NODE_OPTS,local} from './local.mjs';

const L=local(),admin=createClient(L.url,L.service,NODE_OPTS);
const S='http://127.0.0.1:8787',C='http://127.0.0.1:8788',TOKEN='local-'+crypto.randomUUID();
let fails=0;const ok=(c,m)=>{console.log((c?'  ok   ':'  FAIL ')+m);if(!c)fails++;};
const sha=b=>createHash('sha256').update(b).digest('hex');
const rnd=n=>Buffer.from(crypto.getRandomValues(new Uint8Array(n)).buffer);
const env=Object.assign({},process.env,{WRANGLER_SEND_METRICS:'false'});
const procs=[];
async function start(args,url,path){
  const w=spawn('npx',args,{stdio:['ignore','pipe','pipe'],env});procs.push(w);let log='';w.stdout.on('data',d=>{log+=d;});w.stderr.on('data',d=>{log+=d;});
  for(let i=0;;i++){try{const r=await fetch(url+path,{headers:{Authorization:'Bearer '+TOKEN}});if(r.status<500)break;}catch(e){/* not yet */}
    if(i>90){console.error(log);throw new Error('Worker did not start: '+args.join(' '));}await new Promise(r=>setTimeout(r,500));}
}
try{
  await start(['wrangler','dev','-c','services/storage/wrangler.toml','--local','--port','8787'],S,'/ping');
  // the same local R2 as the storage Worker (its state lives next to its config); the service key is the local demo one
  await start(['wrangler','dev','-c','services/cleanup/wrangler.toml','--local','--port','8788','--persist-to','services/storage/.wrangler/state',
    '--var','SUPABASE_URL:'+L.url,'--var','SUPABASE_SERVICE_ROLE_KEY:'+L.service,'--var','RUN_TOKEN:'+TOKEN,'--var','ORPHAN_AGE:0 seconds','--var','STRAY_HOURS:0'],C,'/keys');
  const email=`cl-${Date.now()}@shotlight.test`,password='test-'+crypto.randomUUID();
  const {data:u,error}=await admin.auth.admin.createUser({email,password,email_confirm:true});if(error)throw error;
  const c=createClient(L.url,L.anon,NODE_OPTS),s=await c.auth.signInWithPassword({email,password});if(s.error)throw s.error;
  const call=(path,init={})=>fetch(S+path,Object.assign({},init,{headers:Object.assign({Authorization:'Bearer '+s.data.session.access_token},init.headers||{})}));
  const keys=async prefix=>(await (await fetch(C+'/keys?prefix='+encodeURIComponent(prefix),{headers:{Authorization:'Bearer '+TOKEN}})).json()).keys;
  const put=async b=>{const h=sha(b);const r=await call('/media/'+h,{method:'PUT',headers:{'Content-Type':'image/png'},body:b});if(!r.ok)throw new Error('upload '+r.status);return h;};
  const A=rnd(3000),B=rnd(2000),Cc=rnd(1000);
  const [hA,hB,hC]=[await put(A),await put(B),await put(Cc)];
  // a live project using A, an old trashed one using B, a folder for a project that is deleted for good
  const save=async(name,hashes)=>{const p=(await c.from('projects').insert({name}).select().single()).data;
    const d=Buffer.from(JSON.stringify({v:2,boards:[]}));if(!(await call(`/projects/${p.id}/doc/doc-1.json`,{method:'PUT',body:d})).ok)throw new Error('doc');
    const r=await c.rpc('save_project',{p_id:p.id,p_expected:0,p_doc_key:'doc-1.json',p_hashes:hashes,p_bytes:d.length,p_boards:0});if(r.error)throw r.error;return p;};
  const live=await save('Canlı',[hA]),old=await save('Eski çöp',[hB]),gone=await save('Silinmiş',[]);
  await c.from('projects').update({deleted_at:new Date().toISOString()}).eq('id',old.id);
  await admin.from('projects').update({deleted_at:new Date(Date.now()-40*864e5).toISOString()}).eq('id',old.id);
  await admin.from('projects').delete().eq('id',gone.id);  // deleted for good: its row is gone, its folder stayed
  const before=(await admin.from('profiles').select('storage_bytes').eq('id',u.user.id).single()).data.storage_bytes;
  ok(before===6000,'before: three images counted (6000 bytes)');
  ok((await keys(`u/${u.user.id}/p/${gone.id}/`)).length===1,'the deleted project left its document behind');

  const r=await (await fetch(C+'/run',{method:'POST',headers:{Authorization:'Bearer '+TOKEN}})).json();
  // the local R2 is shared with the other account tests: their users' leftovers are swept too, so at least these
  ok(r.projects>=1&&r.media>=2&&r.strays>=1,'run: the old project, two media and the stray folder at least ('+JSON.stringify(r)+')');
  const rows=(await admin.from('projects').select('id').eq('owner',u.user.id)).data.map(x=>x.id);
  ok(rows.length===1&&rows[0]===live.id,'only the live project row is left');
  ok((await keys(`u/${u.user.id}/p/${old.id}/`)).length===0,'the old trashed project\'s files are gone');
  ok((await keys(`u/${u.user.id}/p/${gone.id}/`)).length===0,'the stray folder is gone');
  ok((await keys(`u/${u.user.id}/p/${live.id}/`)).length===1,'the live project\'s document stays');
  const media=(await admin.from('media').select('hash').eq('owner',u.user.id)).data.map(x=>x.hash);
  ok(media.length===1&&media[0]===hA,'media rows: only A is left');
  const objs=await keys(`u/${u.user.id}/m/`);
  ok(objs.length===1&&objs[0].endsWith(hA),'media files: only A is left');
  ok(!objs.some(k=>k.endsWith(hB)||k.endsWith(hC)),'B (the old project\'s) and C (unused) are gone');
  const after=(await admin.from('profiles').select('storage_bytes').eq('id',u.user.id).single()).data.storage_bytes;
  ok(after===3000,'storage count: 6000 → '+after);
  const again=await (await fetch(C+'/run',{method:'POST',headers:{Authorization:'Bearer '+TOKEN}})).json();
  ok(again.projects===0&&again.media===0&&again.strays===0,'a second run finds nothing');
  ok((await fetch(C+'/run',{method:'POST'})).status===404,'without the token the Worker answers 404');
  const anon=createClient(L.url,L.anon,NODE_OPTS);
  const rp=await c.rpc('purgeable_projects',{});ok(!!rp.error,'a signed-in user cannot call purgeable_projects ('+(rp.error&&rp.error.code)+')');
  const rq=await anon.rpc('purge_project',{p_id:live.id});ok(!!rq.error,'nor can anyone call purge_project');
  // a user who is gone with files left behind (rows deleted, R2 not): the whole prefix goes
  await admin.auth.admin.deleteUser(u.user.id);
  ok((await keys(`u/${u.user.id}/`)).length===2,'a deleted user\'s files are still in R2 (A and the live document)');
  const r3=await (await fetch(C+'/run',{method:'POST',headers:{Authorization:'Bearer '+TOKEN}})).json();
  ok(r3.users>=1&&(await keys(`u/${u.user.id}/`)).length===0,'the next run removes a gone user\'s whole prefix ('+JSON.stringify(r3)+')');
}finally{procs.forEach(p=>p.kill('SIGTERM'));}
console.log(fails?'\n'+fails+' failed':'\nall passed');process.exit(fails?1:0);
