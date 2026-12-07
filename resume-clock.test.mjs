import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const load=s=>import('data:text/javascript;base64,'+Buffer.from(s).toString('base64'));
const clockSource=await readFile(new URL('./resume-clock.js',import.meta.url),'utf8');
const {reflowPending}=await load(clockSource);
const draft={complete:true,caption:'test',batchId:'x',media:[{}]};
const mk=(i,when,state='Chờ')=>({draft:{...draft,url:`https://www.instagram.com/p/P${i}/`},when,state});
let items=[mk(0,1000),mk(1,241000),mk(2,481000)];
reflowPending(items,{interval:'4',jitter:'45'},1000000,0,()=>0.5);
assert.deepEqual(items.map(x=>x.when),[1000000,1240000,1480000]);
items[0].state='Đã chia sẻ';
reflowPending(items,{interval:4,jitter:45},1100000,1100000);
assert.equal(items[1].when,1340000);
assert.equal(items[2].when,1580000);
const stable=JSON.stringify(items);
reflowPending(items,{interval:4,jitter:45},1100000,1100000,()=>0);
assert.equal(JSON.stringify(items),stable);
assert.throws(()=>reflowPending(items,{interval:0,jitter:0},1));
for(const random of [()=>0,()=>0.999999]) {
 const a=[mk(1,0),mk(2,0),mk(3,0)];reflowPending(a,{interval:4,jitter:45},1000000,999999,random);
 for(let i=1;i<a.length;i++) assert.ok(a[i].when-a[i-1].when>=195000 && a[i].when-a[i-1].when<=285000);
}
console.log('PASS overdue rebase; stable gaps; slow publish spacing; jitter bounds');
// Exercise the real Continue handler through three successful publications.
class El {constructor(){this.value='';this.children=[];} addEventListener(){} setAttribute(){} replaceChildren(...c){this.children=c;} append(...c){this.children.push(...c);} querySelectorAll(){return [];}}
const els=new Map(),el=id=>{if(!els.has(id))els.set(id,new El());return els.get(id);};
globalThis.document={createElement:()=>new El()};
const db={instagramDeskDrafts:{},instagramDeskWebReceipts:{},instagramDeskWebRun:{version:1,status:'paused',settings:{interval:'4',jitter:'0',time:'2026-12-07T20:00'},items:[]}};
for(let i=0;i<3;i++){db.instagramDeskDrafts['post:P'+i]={...draft,url:`https://www.instagram.com/p/P${i}/`};db.instagramDeskWebRun.items.push({id:'post:P'+i,batchId:'x',when:1000+i*240000,state:'Chờ'});}
const savedDrafts=JSON.stringify(db.instagramDeskDrafts);
let now=1000000, timer;const realNow=Date.now;Date.now=()=>now;
globalThis.setTimeout=(fn,delay)=>{timer={fn,delay};return 1;};globalThis.clearTimeout=()=>{timer=null;};
Object.defineProperty(globalThis,'navigator',{value:{locks:{request:async(k,fn)=>fn()}},configurable:true});
globalThis.chrome={runtime:{getManifest:()=>({name:'IG Desk Web'})},tabs:{update:async()=>{}},storage:{local:{get:async keys=>Object.fromEntries((Array.isArray(keys)?keys:[keys]).map(k=>[k,structuredClone(db[k])])),set:async obj=>Object.assign(db,structuredClone(obj))},onChanged:{addListener(){}}}};
globalThis.publishTimes=[];
let source=(await readFile(new URL('./desk.js',import.meta.url),'utf8')).replace(/^import .*$/mg,'');
source=clockSource.replace('export function','function')+'\nconst openUploadTab=async()=>77; const publishInBrowser=async(d,t,submit)=>{await submit();globalThis.publishTimes.push(Date.now());return t;};\n'+source;
const {connectDesk}=await load(source);connectDesk(el);
for(let i=0;i<40;i++)await Promise.resolve();
await el('runBatch').onclick();
for(let i=0;i<40;i++)await Promise.resolve();
assert.equal(publishTimes.length,1);assert.equal(timer.delay,240000);
for(let i=0;i<2;i++){const t=timer;timer=null;now+=t.delay;await t.fn();for(let j=0;j<40;j++)await Promise.resolve();}
assert.deepEqual(publishTimes,[1000000,1240000,1480000]);
assert.equal(db.instagramDeskWebRun.status,'complete');
assert.equal(db.instagramDeskWebRun.items.filter(x=>x.state==='Đã chia sẻ').length,3);
assert.equal(Object.keys(db.instagramDeskDrafts).length,3);
Date.now=realNow;
console.log('PASS real Continue handler -> three publish callbacks at four-minute gaps -> complete; drafts retained');
