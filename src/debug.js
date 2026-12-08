import * as THREE from 'three';

// Dev-only (imported from main.js behind import.meta.env.DEV): lets the render harness reach
// any exported name as window.__app('name'). Never part of a production build. Not the embed player (src/embed/):
// it is a page of its own and would start a second render loop here.
export async function exposeModules(){
  const glob=import.meta.glob(['./**/*.js','!./main.js','!./debug.js','!./boot.js','!./login.js','!./embed/**']),paths=Object.keys(glob);
  const mods=await Promise.all(Object.values(glob).map(load=>load()));
  const byPath=new Map(paths.map((p,i)=>[p.slice(2),mods[i]]));
  mods.push({THREE});
  // 'name', or 'ui/i18n.js:name' when two modules export the same name (the first module found wins otherwise)
  window.__app=name=>{
    const q=name.indexOf(':');if(q>0){const m=byPath.get(name.slice(0,q)),k=name.slice(q+1);if(m&&k in m)return m[k];throw new Error('app(): no '+name);}
    for(const m of mods)if(name in m)return m[name];
    throw new Error('app(): no module exports '+name);
  };
}
