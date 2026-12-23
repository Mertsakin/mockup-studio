import {formatOf,offer,renderExport,scales,stillSize,webpOk} from '../export/export.js';
import {fileName,slug,uniqueNames} from '../export/names.js';
import {busy,isCancel,paint} from './busy.js';
import {MODS,modOf} from '../lights/mods.js';
import {TYPES,typeName} from '../state/constants.js';
import {hasAnim} from '../state/anim.js';
import {selItem,state} from '../state/state.js';
import {activate,activeBoard,addBoard,doc,duplicateBoard,ensureBoard,hasBoard,onBoards,removeBoard,renameBoard} from './boards.js';
import {renderDome} from './dome.js';
import {setGizmoMode,showGizmo} from './gizmo.js';
import {hydrateIcons,icon} from './icons.js';
import {removeItem,selectItem} from './items.js';
import {openMenu as openCtxMenu,openSelectionMenu} from './context-menu.js';
import {isMulti,selection,toggle} from './selection.js';
import {onSyncUI,syncAll} from './sync.js';
import {boardScreen} from './layout.js';
import {present} from './present.js';
import {saveAsTemplate} from './template-gallery.js';
import {toast} from './toast.js';
import {onUi,setUi,ui} from './ui-state.js';
import {fitAll} from './workspace.js';
import {LANG,LOCALE,setLang,t} from '../lang.js';
import {$,$$} from '../util.js';

/* Editor shell: inspector that follows the selection (board / device / light / 2D item), layer tree, tools, menus, theme,
   templates tab and "export all boards". The panels themselves (devices-panel, lights-panel, controls…) keep
   binding their controls by id; this module only arranges and switches them. */
hydrateIcons();
state.showDome=true;  // the light map now lives in the inspector

const DEV_ICON={phone:'smartphone',foldable:'smartphone-2',widefold:'smartphone-2',tablet:'tablet',laptop:'laptop',monitor:'monitor',browser:'window-frame',page:'display',custom:'gallery-wide',model:'box'};
const LIGHT_ICON={sun:'sun',overcast:'sun-fog',window:'sun-fog',bulb:'lightbulb'};
const typing=t=>t&&(/^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName)||t.isContentEditable);
function labels(list,base){const n={},seen={};list.forEach(x=>{const b=base(x);n[b]=(n[b]||0)+1;});
  return list.map(x=>{const b=base(x);seen[b]=(seen[b]||0)+1;return n[b]>1?b+' '+seen[b]:b;});}
const devNames=list=>labels(list,d=>t(typeName(d)));
const lightNames=list=>labels(list,L=>L.mod==='custom'?t('Işık'):t(modOf(L.mod).n));

/* ---------- inspector ---------- */
const insp={board:$('#inspBoard'),device:$('#inspDevice'),light:$('#inspLight'),item:$('#inspItem'),multi:$('#inspMulti'),music:$('#inspMusic')};
let lastDevIcon='';
function syncInspector(){
  if((ui.kind==='light'&&!state.lights.length)||(ui.kind==='item'&&!selItem())||(ui.kind==='device'&&!state.devices.length)||(ui.kind==='multi'&&!isMulti())||(ui.kind==='music'&&!((ui.musicSeq?doc.music:state.music)||[]).some(m=>m.id===ui.music))){setUi({kind:'board'});return;}
  // no artboard: an empty state with a way to make one
  const none=!hasBoard();$('#inspEmpty').hidden=!none;$('#exportMenuBtn').disabled=none||document.documentElement.classList.contains('wl-on');
  for(const k in insp)insp[k].hidden=none||k!==ui.kind;
  const dome=$('#dome'),slot=ui.kind==='light'?$('#domeSlotLight'):$('#domeSlotBoard');if(dome.parentNode!==slot)slot.appendChild(dome);
  const b=activeBoard();if(b&&document.activeElement!==$('#boardName'))$('#boardName').value=b.name;
  const d=state.devices.find(x=>x.id===state.selected);
  if(d&&DEV_ICON[d.type]!==lastDevIcon){lastDevIcon=DEV_ICON[d.type];$('#devIcon').innerHTML=icon(lastDevIcon);}
  const i=state.lights.findIndex(l=>l.id===state.selLight);if(i>=0)$('#lightTitle').textContent=lightNames(state.lights)[i];
  renderDome();
}
$('#boardName').addEventListener('change',e=>renameBoard(doc.active,e.target.value));
// rename the active artboard: its name field in the inspector (F2, the ⋯ menu)
function renameActive(){if(!hasBoard())return;if(ui.kind!=='board')setUi({kind:'board'});const i=$('#boardName');i.focus();i.select();}
$('#boardName').addEventListener('keydown',e=>{if(e.key==='Enter'||e.key==='Escape'){if(e.key==='Escape')e.target.value=activeBoard().name;e.target.blur();}});

/* ---------- layer tree ---------- */
const tree=$('#tree'),expanded=new Set();
function node(o){
  const el=document.createElement('div');el.className='node'+(o.child?' child':' board');el.setAttribute('role','treeitem');el.tabIndex=-1;
  if(o.depth){el.style.setProperty('--depth',o.depth);el.setAttribute('aria-level',String(o.depth+2));}
  el.setAttribute('aria-selected',String(!!o.sel));if(!o.child)el.setAttribute('aria-expanded',String(!!o.open));
  el.innerHTML=(o.child?'':'<button class="tw" type="button" tabindex="-1" aria-label="'+t(o.open?'Daralt':'Genişlet')+'">'+icon(o.open?'alt-arrow-down':'alt-arrow-right',12)+'</button>')+
    (o.dot?'<span class="dot" style="background:'+o.dot+'"></span>':icon(o.icon,14))+'<span class="nm"></span>'+(o.anim?'<span class="anim-mark" title="'+t('Animasyonlu')+'"></span>':'')+'<span class="act"></span>';
  el.querySelector('.nm').textContent=o.name;
  const act=el.querySelector('.act');
  (o.actions||[]).forEach(([ic,label,fn])=>{const b=document.createElement('button');b.type='button';b.tabIndex=-1;b.setAttribute('aria-label',label);b.title=label;b.innerHTML=icon(ic,14);
    b.addEventListener('click',e=>{e.stopPropagation();fn(el);});act.appendChild(b);});
  el.addEventListener('click',e=>{if(e.target.closest('.tw')){o.toggle();return;}o.pick(e);});
  if(o.rename)el.querySelector('.nm').addEventListener('dblclick',e=>{e.stopPropagation();o.rename(el);});
  // right-click: the canvas's menu for devices and items (after selecting the row), the row's own actions otherwise
  el.addEventListener('contextmenu',e=>{e.preventDefault();
    if(o.menu){o.menu(e);return;}
    const acts=o.actions||[];if(acts.length)openCtxMenu(e.clientX,e.clientY,acts.map(([ic,label,fn])=>[ic,label,()=>fn(el)]));});
  return el;
}
function startRename(el,b){
  const nm=el.querySelector('.nm'),inp=document.createElement('input');inp.className='ren';inp.value=b.name;inp.setAttribute('aria-label',t('Artboard adı'));
  nm.replaceWith(inp);inp.focus();inp.select();let done=false;
  const end=ok=>{if(done)return;done=true;if(ok)renameBoard(b.id,inp.value);else renderTree();};
  inp.addEventListener('keydown',e=>{e.stopPropagation();if(e.key==='Enter')end(true);else if(e.key==='Escape')end(false);});
  inp.addEventListener('blur',()=>end(true));
}
function renderTree(){
  const focusedIdx=[...tree.children].indexOf(document.activeElement);
  tree.innerHTML='';
  doc.boards.forEach(b=>{
    const live=b.id===doc.active,open=live||expanded.has(b.id);
    const cam=live?state.scene:b.snap.state.scene||{};
    tree.appendChild(node({name:b.name,icon:'frame',open,sel:live&&ui.kind==='board',anim:hasAnim(cam),
      toggle:()=>{if(live)return;expanded.has(b.id)?expanded.delete(b.id):expanded.add(b.id);renderTree();},
      pick:()=>{activate(b.id);setUi({kind:'board'});},rename:el=>startRename(el,b),
      actions:[['pen-2',t('Yeniden adlandır (F2)'),el=>startRename(el,b)],['copy',t('Kopyasını oluştur'),()=>{duplicateBoard(b.id);fitAll();}],['copy',t('Kopyasını alta oluştur'),()=>{duplicateBoard(b.id,'below');fitAll();}],['gallery-add',t('Şablon olarak kaydet'),()=>{activate(b.id);saveAsTemplate();}],['play',t('Sunumda göster'),()=>present(b.id)],['trash-bin-minimalistic',t('Sil'),()=>removeBoard(b.id)]]}));
    if(!open)return;
    const devs=live?state.devices:b.snap.devices,lights=live?state.lights:b.snap.lights;
    const go=(fn)=>{if(!live)activate(b.id);fn();};
    // 2D items in stacking order: those in front of the devices above them, those behind below the lights
    const items=live?state.items:b.snap.state.items||[];
    // Shift / ⌘ + click in the tree adds to the selection or takes out (the live board only)
    const picked=o=>live&&(isMulti()?selection().includes(o):(o.type?ui.kind==='device'&&state.selected===o.id:ui.kind==='item'&&state.selItem===o.id));
    const multiPick=(e,o)=>{if(live&&e&&(e.shiftKey||e.metaKey||e.ctrlKey)){toggle(o);return true;}return false;};
    // frames show their children under them, indented (topmost first, like the canvas)
    const isRoot=it=>!(it.parent!=null&&items.some(x=>x.id===it.parent&&x.kind==='frame'));
    const itemNode=(it,depth=0)=>{tree.appendChild(node({child:true,depth,name:it.name,icon:it.kind==='text'?'text-square':it.kind==='frame'?'hashtag':'gallery',anim:hasAnim(it)||!!it.fx,sel:picked(it),
      pick:e=>{if(!multiPick(e,it))go(()=>selectItem(it.id));},actions:live?[['trash-bin-minimalistic',t('Sil'),()=>removeItem(it.id)]]:[],
      menu:e=>{go(()=>{if(!picked(it))selectItem(it.id);});openSelectionMenu(e.clientX,e.clientY);}}));
      if(it.kind==='frame')items.filter(x=>x.parent===it.id).reverse().forEach(x=>itemNode(x,depth+1));};
    items.filter(it=>it.front&&isRoot(it)).reverse().forEach(it=>itemNode(it));
    devNames(devs).forEach((n,i)=>{const d=devs[i];
      tree.appendChild(node({child:true,name:n,icon:DEV_ICON[d.type]||'smartphone',anim:hasAnim(d),sel:picked(d),
        pick:e=>{if(!multiPick(e,d))go(()=>{state.selected=d.id;syncAll();setUi({kind:'device'});syncTool();});},
        menu:e=>{go(()=>{if(!picked(d)){state.selected=d.id;syncAll();setUi({kind:'device'});syncTool();}});openSelectionMenu(e.clientX,e.clientY);},
        actions:live?[['trash-bin-minimalistic',t('Sil'),()=>{state.selected=d.id;syncAll();$('#removeDevice').click();}]]:[]}));});
    lightNames(lights).forEach((n,i)=>{const L=lights[i];
      tree.appendChild(node({child:true,name:n,dot:L.color,anim:hasAnim(L),sel:live&&ui.kind==='light'&&state.selLight===L.id,
        pick:()=>go(()=>{state.selLight=L.id;syncAll();setUi({kind:'light'});}),
        actions:live?[['trash-bin-minimalistic',t('Sil'),()=>{state.selLight=L.id;syncAll();$('#removeLight').click();}]]:[]}));});
    items.filter(it=>!it.front&&isRoot(it)).reverse().forEach(it=>itemNode(it));
  });
  if(!doc.boards.length){const p=document.createElement('p');p.className='empty';p.style.margin='4px 8px';p.textContent=t('Artboard yok. + ile ya da A tuşuyla yeni bir artboard ekle.');tree.appendChild(p);return;}
  const items=[...tree.children];(items.find(x=>x.getAttribute('aria-selected')==='true')||items[0]).tabIndex=0;
  if(focusedIdx>=0&&items[focusedIdx])items[focusedIdx].focus();
}
// arrow keys move through the tree, Enter / Space picks, Left / Right collapse / expand
tree.addEventListener('keydown',e=>{
  const items=[...tree.querySelectorAll('.node')],i=items.indexOf(document.activeElement);if(i<0)return;
  const go=j=>{if(items[j]){items.forEach(x=>{x.tabIndex=-1;});items[j].tabIndex=0;items[j].focus();}};
  if(e.key==='ArrowDown'){e.preventDefault();go(i+1);}
  else if(e.key==='ArrowUp'){e.preventDefault();go(i-1);}
  else if(e.key==='Enter'||e.key===' '){e.preventDefault();items[i].click();}
  else if((e.key==='ArrowRight'||e.key==='ArrowLeft')&&items[i].classList.contains('board')){
    const open=items[i].getAttribute('aria-expanded')==='true';if((e.key==='ArrowRight')!==open)items[i].querySelector('.tw').click();}
});

/* ---------- tools ---------- */
function syncTool(){
  $$('#dock [data-tool]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.tool===ui.tool)));
  if(ui.tool==='move'||ui.tool==='rotate'){setGizmoMode(ui.tool==='move'?'translate':'rotate');showGizmo(ui.kind==='device');}
  else showGizmo(false);
}
function setTool(t){setUi({tool:t});syncTool();}
// the insert tools (Metin, Çerçeve: insert.js) need an artboard to click on
$$('#dock [data-tool]').forEach(b=>b.addEventListener('click',()=>{if(b.dataset.tool==='text'||b.dataset.tool==='frame')ensureBoard();setTool(b.dataset.tool);}));

/* ---------- menus ---------- */
let openEl=null,openBtn=null;
function closeMenu(refocus){if(!openEl)return;openEl.hidden=true;const b=openBtn;if(b)b.setAttribute('aria-expanded','false');openEl=openBtn=null;if(refocus&&b)b.focus({preventScroll:true});}
// items: [icon, label, fn] or null (separator); opts.under: below the button (inspector), default above (dock)
function openMenu(menu,btn,items,opts){
  if(openEl===menu&&openBtn===btn){closeMenu();return;}closeMenu();
  if(items){menu.innerHTML='';items.forEach(it=>{
    if(!it){const s=document.createElement('div');s.className='msep';menu.appendChild(s);return;}
    const b=document.createElement('button');b.type='button';b.className='mi';b.setAttribute('role','menuitem');b.innerHTML=icon(it[0])+'<span></span>';b.lastChild.textContent=it[1];
    b.addEventListener('click',()=>{closeMenu();it[2]();});menu.appendChild(b);});}
  menu.hidden=false;openEl=menu;openBtn=btn;btn.setAttribute('aria-expanded','true');
  if(menu.parentNode===$('#stagearea')||menu.parentNode===$('#inspector')){
    const r=btn.getBoundingClientRect(),pr=menu.offsetParent.getBoundingClientRect();
    menu.style.left=Math.max(8,Math.min(r.left-pr.left,pr.width-menu.offsetWidth-8))+'px';
    if(opts&&opts.under){menu.style.top=(r.bottom-pr.top+4)+'px';menu.style.bottom='auto';}else{menu.style.top='auto';menu.style.bottom=(pr.bottom-r.top+8)+'px';}
  }
  const first=menu.querySelector('.mi,select,button');if(first)first.focus({preventScroll:true});
}
document.addEventListener('pointerdown',e=>{if(openEl&&!openEl.contains(e.target)&&!(openBtn&&openBtn.contains(e.target)))closeMenu();});
// arrow keys inside menus
document.addEventListener('keydown',e=>{
  if(!openEl||!openEl.contains(document.activeElement))return;
  const items=[...openEl.querySelectorAll('.mi')],i=items.indexOf(document.activeElement);
  if(e.key==='ArrowDown'&&items.length){e.preventDefault();items[(i+1)%items.length].focus();}
  else if(e.key==='ArrowUp'&&items.length){e.preventDefault();items[(i-1+items.length)%items.length].focus();}
});
$('#appMenuBtn').addEventListener('click',e=>{e.stopPropagation();openMenu($('#appMenu'),e.currentTarget);});
$('#appMenu').addEventListener('click',e=>{if(e.target.closest('.mi'))closeMenu();});
$('#exportMenuBtn').addEventListener('click',e=>{e.stopPropagation();syncExport();openMenu($('#exportMenu'),e.currentTarget);});
// the inspector menu needs a positioned parent
const inspMenu=$('#addMenu').cloneNode(false);inspMenu.id='inspMenu';$('#inspector').style.position='relative';$('#inspector').appendChild(inspMenu);
$('#boardMore').addEventListener('click',e=>{e.stopPropagation();openMenu($('#inspMenu'),e.currentTarget,[
  ['pen-2',t('Yeniden adlandır'),renameActive],
  ['copy',t('Kopyasını oluştur'),()=>{duplicateBoard();fitAll();}],
  ['copy',t('Kopyasını alta oluştur'),()=>{duplicateBoard(null,'below');fitAll();}],
  ['gallery-add',t('Şablon olarak kaydet'),saveAsTemplate],
  ['play',t('Sunumda göster'),()=>present()],
  ['trash-bin-minimalistic',t('Artboardı sil'),()=>removeBoard(doc.active)]],{under:true});});

// dock: add device / light
$('#dock [data-add="device"]').addEventListener('click',e=>{e.stopPropagation();openMenu($('#addMenu'),e.currentTarget,
  Object.entries(TYPES).map(([k,n])=>[DEV_ICON[k]||'smartphone',t(n),()=>{ensureBoard();$('#addType').value=k;$('#addDevice').click();setUi({kind:'device'});syncTool();}])
    // a GLB / glTF file of the user's own (assets.js loads it into the library and places it)
    .concat([['box',t('3B model (GLB)…'),()=>{ensureBoard();$('#modelAdd').click();}],null,['widget',t('Hazır kompozisyonlar…'),()=>{selectTab('tpl');}]]));});
$('#dock [data-add="light"]').addEventListener('click',e=>{e.stopPropagation();openMenu($('#addMenu'),e.currentTarget,
  MODS.filter(m=>m.k!=='custom').map(m=>[LIGHT_ICON[m.k]||'sun-2',t(m.n),()=>{ensureBoard();const n=state.lights.length;$('#addLight').click();
    if(state.lights.length>n){const b=$('#modGrid [data-mod="'+m.k+'"]');if(b)b.click();setUi({kind:'light'});}}]));});
const newBoard=()=>{addBoard();setUi({kind:'board'});fitAll();};
// a new text item, edited in place right away (the layout of a new board settles first)
$('#addBoardBtn').addEventListener('click',newBoard);$('#addBoardDock').addEventListener('click',newBoard);$('#emptyAddBoard').addEventListener('click',newBoard);

/* ---------- export popover ---------- */
// rough wall-clock time of one export (CLAUDE.md "Hız", M1 Pro): the path tracer's 30 s budget + preparation +
// OIDN, which grows with the pixel count and runs twice with depth of field
function exportEta(w){
  if(state.quality!=='photo')return t('birkaç saniye');
  const oidn=w<=1080?4:w<=1920?7:25,s=33+oidn*(state.dof&&state.dof.on?2:1);
  return s<55?t('yaklaşık {n} sn',{n:Math.round(s/5)*5}):t('yaklaşık {n} dk',{n:(Math.round(s/30)/2).toLocaleString(LOCALE)});
}
function syncExport(){
  const b=activeBoard();if(!b){$('#exportNote').textContent=t('Artboard yok');$('#exportBoards').hidden=true;return;}
  // the sizes as they come out (a 4:5 board "3840 wide" is 3072 x 3840: the long edge is the limit)
  for(const o of $('#size').options){const [a,c]=stillSize(+o.value);o.textContent=a+' × '+c+' px';}
  const sc=$('#artScale'),ks=scales();sc.innerHTML='';ks.forEach(k=>sc.appendChild(new Option(state.customW*k+' × '+state.customH*k+' px'+(k>1?' ('+k+'×)':''),k)));
  sc.value=String(ks.includes(state.artScale)?state.artScale:1);
  $('#format').querySelector('[value=webp]').hidden=!webpOk();$('#format').value=state.format==='webp'&&!webpOk()?'png':state.format;
  const [w,h]=stillSize();  // the output file (the board on the canvas is always the largest size)
  // the live view draws at the screen's real pixel density: when the board is shown larger than the export, the
  // file looks softer than the canvas, so say so
  const s=boardScreen(),live=s?Math.round(s.w*Math.min(window.devicePixelRatio||1,2)):0;
  $('#exportNote').textContent=t('Süre: {t}',{t:exportEta(Math.sqrt(w*h*.8))})+
    (state.quality==='photo'?'. '+t('Fotoğraf: gerçek ışık ve gölge (yol izleme)'):'')+
    (live>w*1.15&&state.ratio!=='custom'&&state.size<3840?' · '+t('Ekranda şu an yaklaşık {n} px genişlikte görünüyor; aynı netlik için en büyük boyutu seç.',{n:live}):'');
  $('#exportBoards').hidden=doc.boards.length<2;
}
['size','format','artScale'].forEach(id=>$('#'+id).addEventListener('change',syncExport));
$('#qualitySeg').addEventListener('click',()=>setTimeout(syncExport,0));
['#export','#exportCopy'].forEach(q=>$(q).addEventListener('click',()=>setTimeout(closeMenu,0)));
// every board with what the menu says (size, format, quality); a custom board keeps its own size, a store board its
// PNG without transparency (stores refuse the other)
$('#exportBoards').addEventListener('click',async()=>{
  const btn=$('#exportBoards'),back=doc.active,files=[],unique=uniqueNames(),as={size:state.size,quality:state.quality};let format=state.format;btn.disabled=true;closeMenu();
  if(format==='png24')format='png';
  const bz=busy(t('Artboardlar hazırlanıyor'));
  try{
    for(let i=0;i<doc.boards.length;i++){
      const b=doc.boards[i];bz.step(i,doc.boards.length,b.name);activate(b.id);
      await paint();
      as.format=state.format==='png24'?'png24':format;
      files.push([unique(slug(b.name))+'.'+formatOf(as.format).ext,await renderExport(bz.progress,as)]);
    }
    let JSZip=null;try{JSZip=(await import('jszip')).default;}catch(e){/* separate files */}
    if(JSZip){const z=new JSZip();files.forEach(([n,bl])=>z.file(n,bl));offer(fileName(t('artboardlar'))+'.zip',await z.generateAsync({type:'blob'}));}
    else files.forEach(([n,bl])=>offer(n,bl));
    toast(t('{n} artboard indirildi',{n:files.length}));
  }catch(e){toast(t(isCancel(e)?'Dışa aktarım durduruldu':'Dışa aktarım tamamlanamadı. Daha küçük bir çözünürlük dene.'));}
  finally{bz.close();activate(back);btn.disabled=false;closeMenu();}
});

/* ---------- left tabs, templates ---------- */
// left tabs: Katmanlar, Varlıklar, Şablonlar
const TABS={layers:['#tabLayers','#paneLayers'],assets:['#tabAssets','#paneAssets'],tpl:['#tabTpl','#paneTpl']};
function selectTab(k){
  for(const t in TABS){const on=t===k;$(TABS[t][0]).setAttribute('aria-selected',String(on));$(TABS[t][1]).hidden=!on;}
}
for(const t in TABS)$(TABS[t][0]).addEventListener('click',()=>selectTab(t));
// the template gallery lives in template-gallery.js

/* ---------- narrow screens: the panels as drawers. One open at a time; the canvas, Esc or the button closes it */
const drawerQ=matchMedia('(max-width:820px)');
function drawer(side){
  const root=document.documentElement,open=side&&!root.classList.contains('drawer-'+side);
  root.classList.toggle('drawer-left',open&&side==='left');root.classList.toggle('drawer-right',open&&side==='right');
  $('#leftDrawerBtn').setAttribute('aria-expanded',String(root.classList.contains('drawer-left')));
  $('#rightDrawerBtn').setAttribute('aria-expanded',String(root.classList.contains('drawer-right')));
}
$('#leftDrawerBtn').addEventListener('click',()=>drawer('left'));
$('#rightDrawerBtn').addEventListener('click',()=>drawer('right'));
$('#stagearea').addEventListener('pointerdown',()=>{if(drawerQ.matches)drawer(null);},true);
window.addEventListener('keydown',e=>{if(e.key==='Escape'&&drawerQ.matches&&/drawer-/.test(document.documentElement.className))drawer(null);});
drawerQ.addEventListener('change',()=>drawer(null));

/* ---------- theme ---------- */
const THEME_KEY='mockup-studio-theme';
function applyTheme(t){if(t==='light'||t==='dark')document.documentElement.dataset.theme=t;else delete document.documentElement.dataset.theme;
  $$('#themeSeg button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.theme===(t||'system'))));}
let theme='system';try{theme=localStorage.getItem(THEME_KEY)||'system';}catch(e){/* private mode */}
applyTheme(theme);
$$('#themeSeg button').forEach(b=>b.addEventListener('click',()=>{applyTheme(b.dataset.theme);try{localStorage.setItem(THEME_KEY,b.dataset.theme);}catch(e){/* ignore */}}));
// the UI language (src/lang.js): the choice is kept in this browser and the page reloads in it
$$('#langSeg button').forEach(b=>{b.setAttribute('aria-pressed',String(b.dataset.lang===LANG));b.addEventListener('click',()=>setLang(b.dataset.lang));});

/* ---------- keys ---------- */
const TOOL_KEYS={v:'select',w:'move',e:'rotate',o:'orbit',h:'hand'};
addEventListener('keydown',e=>{
  if(e.key==='Escape'&&openEl){e.preventDefault();closeMenu(true);return;}
  if(typing(e.target)||e.target.id==='domeSvg')return;
  const k=e.key.toLowerCase(),mod=e.metaKey||e.ctrlKey;
  if(mod&&k==='s'){e.preventDefault();$(e.shiftKey?'#saveProjectAs':'#saveProject').click();return;}
  if(mod&&k==='o'){e.preventDefault();$('#openProjectBtn').click();return;}
  if(mod||e.altKey)return;
  if(TOOL_KEYS[k]&&!e.repeat&&!e.shiftKey){setTool(TOOL_KEYS[k]);return;}
  if(k==='a'&&!e.repeat&&!e.shiftKey){newBoard();return;}
  if(e.key==='F2'){e.preventDefault();const f=document.activeElement&&document.activeElement.closest&&document.activeElement.closest('#tree .node.board');
    if(f){const b=doc.boards[[...tree.querySelectorAll('.node.board')].indexOf(f)];if(b){startRename(f,b);return;}}renameActive();return;}
  if(e.key==='Escape'){showGizmo(false);setUi({kind:'board'});return;}
  if(e.key==='Delete'||e.key==='Backspace'){
    if(ui.kind==='device'&&state.devices.length){e.preventDefault();$('#removeDevice').click();}
    else if(ui.kind==='light'){e.preventDefault();$('#removeLight').click();}
    else if(ui.kind==='music'){e.preventDefault();$('#removeMusic').click();}
    // the artboard itself (the last one too: the canvas is then empty; undo brings it back)
    else if(ui.kind==='board'&&hasBoard()){e.preventDefault();removeBoard(doc.active);}
  }
});

/* ---------- wiring ---------- */
const refresh=()=>{syncInspector();renderTree();};
onUi(()=>{refresh();syncTool();});
onSyncUI(refresh);
onBoards(()=>{refresh();syncExport();});
syncTool();
