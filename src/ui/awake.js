/* Exports keep their pace in a background tab. A hidden tab gets no animation frames and its timers fire once a second
   (once a minute after a while): a batch stood still, and a photo render, which yields after every tile, spent its time
   budget waiting. While an export runs and the tab is hidden, short timeouts go through a worker, whose timers are not
   held back. The page's own setTimeout is wrapped, for as long as the export runs, rather than each call: the
   denoiser's library (tfjs) polls the GPU with its own.
   const sleep = keepAwake(); … sleep(); */
const SHORT=60;  // ms: longer ones are not part of a render loop
let users=0,worker=null,next=-1,real=null;
const waiting=new Map();
function start(){
  if(worker)return worker;
  const url=URL.createObjectURL(new Blob(['onmessage=e=>setTimeout(()=>postMessage(e.data[0]),e.data[1])'],{type:'text/javascript'}));
  worker=new Worker(url);URL.revokeObjectURL(url);
  worker.onmessage=e=>{const f=waiting.get(e.data);if(f){waiting.delete(e.data);f();}};
  return worker;
}
function keepAwake(){
  if(!users++){
    try{start();}catch(e){users--;return ()=>{};}  // no workers here: the export is slow in the background, as before
    real={set:window.setTimeout,clear:window.clearTimeout};
    window.setTimeout=(f,ms=0,...a)=>{
      if(!document.hidden||typeof f!=='function'||ms>SHORT)return real.set.call(window,f,ms,...a);
      const id=next--;waiting.set(id,()=>f(...a));worker.postMessage([id,ms]);return id;};
    window.clearTimeout=id=>{if(id<0)waiting.delete(id);else real.clear.call(window,id);};
  }
  let on=true;
  return ()=>{if(!on)return;on=false;if(--users)return;
    window.setTimeout=real.set;window.clearTimeout=real.clear;
    if(!waiting.size){worker.terminate();worker=null;}};  // what is still waiting fires, the worker then stays for the next export
}
// two frames (what was just changed is on screen), or a moment where no frames come: a hidden tab
const paint=()=>new Promise(r=>{
  if(document.hidden){setTimeout(r,0);return;}
  const t=setTimeout(r,400);requestAnimationFrame(()=>requestAnimationFrame(()=>{clearTimeout(t);r();}));
});

export {keepAwake,paint};
