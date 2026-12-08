// Automatic cloud sync (ui/projects.js, docs/uyelik.md §5 step 4), end to end (local Supabase + storage Worker + the
// studio on 5177): a project saved once, then every edit goes up on its own a few seconds later (version + 1, the top
// bar's state: Kaydedilecek → Bulutta); offline, the edit waits (state Çevrimdışı, nothing saved) and goes up when the
// connection is back; edits during an upload are saved next; a change made elsewhere (the row's version moved on)
// brings the conflict dialog once, and "Benimkini kaydet" saves on top.
// node tools/accounts/test-sync.mjs [studio URL]   (the "accounts" preview on 5177; starts the Worker unless it runs)
import {spawn} from 'node:child_process';
import {chromium} from 'playwright';
import {createClient} from '@supabase/supabase-js';
import {NODE_OPTS,STUDIO_URL,local,signInAt} from './local.mjs';

const L=local(),STUDIO=process.argv[2]||STUDIO_URL,W=process.env.STORAGE_URL||'http://127.0.0.1:8787';
const admin=createClient(L.url,L.service,NODE_OPTS);
let fails=0;const ok=(c,m)=>{console.log((c?'  ok   ':'  FAIL ')+m);if(!c)fails++;};
let worker=null;
async function up(){try{return (await fetch(W+'/ping')).ok;}catch(e){return false;}}
if(!(await up())){
  worker=spawn('npx',['wrangler','dev','-c','services/storage/wrangler.toml','--local','--port','8787'],{stdio:'ignore',env:Object.assign({},process.env,{WRANGLER_SEND_METRICS:'false'})});
  for(let i=0;!(await up());i++){if(i>90)throw new Error('Worker did not start');await new Promise(r=>setTimeout(r,500));}
}
const email=`sync-${Date.now()}@shotlight.test`,password='test-'+crypto.randomUUID();
const {data:created}=await admin.auth.admin.createUser({email,password,email_confirm:true});
const uid=created.user.id;
const b=await chromium.launch({args:['--use-angle=metal']});
const row=async()=>(await admin.from('projects').select('*').eq('owner',uid).is('deleted_at',null)).data[0];
try{
  const ctx=await b.newContext({locale:'tr-TR',viewport:{width:1280,height:800}}),p=await ctx.newPage();
  const errs=[];p.on('pageerror',e=>errs.push(e.message));
  await p.addInitScript(()=>{window.__noPhotoPreview=true;});
  await signInAt(p,email,password,STUDIO);
  await p.waitForSelector('#home [data-a="blank"]',{timeout:15000});await p.click('#home [data-a="blank"]');await p.click('#wlBlank');await p.waitForSelector('#home',{state:'detached'});
  await p.evaluate(()=>{const app=window.__app;if(!app('hasBoard')())app('addBoard')();});await p.waitForTimeout(800);
  const state=()=>p.evaluate(()=>{const e=document.querySelector('#syncState');return e.hidden?'':e.dataset.s;});
  const waitState=async(s,ms=15000)=>{for(let t=0;t<ms;t+=200){if(await state()===s)return true;await p.waitForTimeout(200);}return false;};
  const nudge=d=>p.evaluate(d=>{const app=window.__app,st=app('state');st.devices[0].px+=d;app('applyTransform')();},d);
  ok(await state()==='','no cloud project yet: no sync state');
  await p.click('#appMenuBtn');await p.click('#cloudSaveBtn');await p.waitForSelector('#pdName');await p.fill('#pdName','Eşitleme');await p.keyboard.press('Enter');
  ok(await waitState('saved'),'saved once: the state says Bulutta');
  ok((await row()).version===1,'version 1');

  console.log('an edit goes up on its own');
  await nudge(2);
  ok(await waitState('pending',3000),'after an edit: Kaydedilecek');
  ok(await waitState('saved',15000),'a few seconds later: Bulutta');
  ok((await row()).version===2,'version 2 without saving by hand');

  console.log('offline');
  await ctx.setOffline(true);await p.evaluate(()=>window.dispatchEvent(new Event('offline')));
  await nudge(2);
  ok(await waitState('offline',15000),'offline: the state says Çevrimdışı');
  await p.waitForTimeout(6000);
  ok((await row()).version===2,'nothing saved while offline (version 2)');
  ok(await p.evaluate(()=>document.querySelector('#syncState').title.length>10),'the state explains itself (title)');
  await ctx.setOffline(false);await p.evaluate(()=>window.dispatchEvent(new Event('online')));
  ok(await waitState('saved',20000),'back online: saved');
  ok((await row()).version===3,'version 3 with the offline edit');

  console.log('a change made elsewhere');
  await admin.from('projects').update({version:9}).eq('id',(await row()).id);
  await nudge(2);
  await p.waitForSelector('[role="alertdialog"]',{timeout:20000}).catch(()=>{});
  ok(await p.isVisible('[role="alertdialog"]'),'the conflict dialog opens');
  await p.click('[role="alertdialog"] button:has-text("Benimkini kaydet")');
  const okSaved=await waitState('saved',20000),v10=(await row()).version;
  ok(okSaved&&v10===10,'"Benimkini kaydet" saves on top (version 10; got '+v10+', state '+(await state())+')');
  ok(!errs.length,'no page errors'+(errs.length?': '+errs.join(' | '):''));
}finally{await b.close();await admin.auth.admin.deleteUser(uid);if(worker)worker.kill();}
console.log(fails?'\n'+fails+' failed':'\nall passed');process.exit(fails?1:0);
