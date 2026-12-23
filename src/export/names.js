import {$} from '../util.js';
import {t} from '../lang.js';

/* Names of the exported files: <project>-<artboard>.png, without the project's part while it has no name; ZIPs are
   named after the project. Letters of every script stay (an Arabic or Japanese name is a valid file name), the
   Turkish ones lose their marks; the rest becomes a dash. */
const MAP={ç:'c',ğ:'g',ı:'i',ö:'o',ş:'s',ü:'u',â:'a',î:'i',û:'u'};
const slug=(s,none='artboard')=>String(s).replace(/İ/g,'i').toLowerCase().normalize('NFC').replace(/[çğıöşüâîû]/g,c=>MAP[c])
  .replace(/[^\p{L}\p{N}\p{M}]+/gu,'-').replace(/^-|-$/g,'')||none;
const projectName=()=>{const n=($('#projName').textContent||'').trim();return n&&n!==t('Adsız proje')?slug(n,''):'';};
const fileName=(...parts)=>[projectName(),...parts].filter(Boolean).map(p=>slug(p,'')).filter(Boolean).filter((p,i,a)=>p!==a[i-1]).join('-')||'mockup';
// a name per item of a batch: the second "hero" is hero-2
function uniqueNames(){const used=new Set();return name=>{let n=name,i=2;while(used.has(n))n=name+'-'+i++;used.add(n);return n;};}

export {fileName,slug,uniqueNames};
