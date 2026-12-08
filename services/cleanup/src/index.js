/* The nightly clean-up (docs/uyelik.md §5). Runs on the cron trigger (wrangler.toml) with the Supabase service role key
   (a secret; nowhere else): RLS does not apply to it, so it works only through the service-role functions of
   supabase/migrations/ and plain reads.
   1. Projects in the trash for longer than TRASH_DAYS: their R2 folder u/<owner>/p/<id>/ is emptied, then the row goes
      (purge_project; project_media by cascade).
   2. Media no project uses, older than ORPHAN_AGE (orphan_media): the R2 object u/<owner>/m/<hash> goes, then the row
      and its bytes on the owner's storage count (forget_media).
   3. Stray project folders: files under u/<owner>/p/<id>/ whose project row is gone (deleted for good from the trash
      in the studio, or a save that never finished), older than STRAY_HOURS.
   4. Users who are gone (no profile row: an account deletion that removed the rows but not all the files): their whole
      prefix u/<owner>/, when nothing in it is newer than STRAY_HOURS.
   Every step deletes the files before the rows: a failure half way leaves a row that the next night tries again, never
   a file nobody can find. One JSON log line per run.
   Local tests only: POST /run and GET /keys?prefix= answer when RUN_TOKEN is set (wrangler dev --var) and the request
   carries it; deployed without RUN_TOKEN, the Worker answers 404 to everything. */
// a number from the environment, 0 included (a missing or empty one: the default)
const num=(v,d)=>v===undefined||v===null||v===''||!Number.isFinite(+v)?d:+v;
const json=(o,status=200)=>new Response(JSON.stringify(o),{status,headers:{'Content-Type':'application/json'}});

async function rest(env,path,init={}){
  const key=env.SUPABASE_SERVICE_ROLE_KEY;
  const r=await fetch(env.SUPABASE_URL+'/rest/v1/'+path,Object.assign({},init,{headers:Object.assign({apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},init.headers||{})}));
  if(!r.ok)throw new Error(path+': '+r.status+' '+(await r.text()).slice(0,200));
  const t=await r.text();return t?JSON.parse(t):null;
}
const rpc=(env,name,args)=>rest(env,'rpc/'+name,{method:'POST',body:JSON.stringify(args||{})});

async function deletePrefix(env,prefix){
  let n=0,cursor;
  do{const l=await env.BUCKET.list({prefix,cursor});if(l.objects.length){await env.BUCKET.delete(l.objects.map(o=>o.key));n+=l.objects.length;}cursor=l.truncated?l.cursor:undefined;}while(cursor);
  return n;
}

async function run(env){
  const out={projects:0,projectFiles:0,media:0,bytes:0,strays:0,strayFiles:0,users:0,userFiles:0},t0=Date.now();
  // 1. the trash
  for(const p of await rpc(env,'purgeable_projects',{p_older_than:num(env.TRASH_DAYS,30)+' days'})||[]){
    out.projectFiles+=await deletePrefix(env,`u/${p.owner}/p/${p.id}/`);
    await rpc(env,'purge_project',{p_id:p.id});out.projects++;
  }
  // 2. unused media
  for(const m of await rpc(env,'orphan_media',{p_older_than:env.ORPHAN_AGE||'1 day'})||[]){
    await env.BUCKET.delete(`u/${m.owner}/m/${m.hash}`);
    await rpc(env,'forget_media',{p_owner:m.owner,p_hash:m.hash});out.media++;out.bytes+=+m.bytes||0;
  }
  // 3. project folders without a project
  const since=Date.now()-num(env.STRAY_HOURS,24)*3600e3,folders=new Map(),users=new Map();  // "<owner>/<id>" / owner -> newest upload
  let cursor;
  do{
    const l=await env.BUCKET.list({prefix:'u/',cursor});
    for(const o of l.objects){const t=+new Date(o.uploaded),u=/^u\/([0-9a-f-]{36})\//.exec(o.key);if(u)users.set(u[1],Math.max(users.get(u[1])||0,t));
      const m=/^u\/([0-9a-f-]{36})\/p\/([0-9a-f-]{36})\//.exec(o.key);if(!m)continue;
      const k=m[1]+'/'+m[2];folders.set(k,Math.max(folders.get(k)||0,t));}
    cursor=l.truncated?l.cursor:undefined;
  }while(cursor);
  // 4 first (a gone user's folders go with the whole prefix)
  const owners=[...users.keys()],alive=new Set();
  for(let i=0;i<owners.length;i+=100)((await rest(env,'profiles?select=id&id=in.('+owners.slice(i,i+100).join(',')+')'))||[]).forEach(r=>alive.add(r.id));
  for(const [o,t] of users){if(alive.has(o)||t>since)continue;out.userFiles+=await deletePrefix(env,`u/${o}/`);out.users++;
    for(const k of [...folders.keys()])if(k.startsWith(o+'/'))folders.delete(k);}
  const ids=[...new Set([...folders.keys()].map(k=>k.split('/')[1]))];
  const have=new Set();
  for(let i=0;i<ids.length;i+=100){
    const rows=await rest(env,'projects?select=id&id=in.('+ids.slice(i,i+100).join(',')+')');
    (rows||[]).forEach(r=>have.add(r.id));
  }
  for(const [k,t] of folders){const [owner,id]=k.split('/');if(have.has(id)||t>since)continue;
    out.strayFiles+=await deletePrefix(env,`u/${owner}/p/${id}/`);out.strays++;}
  console.log(JSON.stringify(Object.assign({cleanup:true,ms:Date.now()-t0},out)));
  return out;
}

export default {
  async scheduled(event,env,ctx){ctx.waitUntil(run(env));},
  async fetch(req,env){
    if(!env.RUN_TOKEN||req.headers.get('Authorization')!=='Bearer '+env.RUN_TOKEN)return new Response('Not found',{status:404});
    const url=new URL(req.url);
    if(req.method==='POST'&&url.pathname==='/run'){try{return json(await run(env));}catch(e){return json({error:String(e.message||e)},500);}}
    if(req.method==='GET'&&url.pathname==='/keys'){const keys=[];let cursor;const prefix=url.searchParams.get('prefix')||'u/';
      do{const l=await env.BUCKET.list({prefix,cursor});l.objects.forEach(o=>keys.push(o.key));cursor=l.truncated?l.cursor:undefined;}while(cursor);return json({keys});}
    return new Response('Not found',{status:404});
  }
};
export {run};
