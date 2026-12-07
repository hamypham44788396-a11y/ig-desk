import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const importSource = s => import('data:text/javascript;base64,'+Buffer.from(s).toString('base64'));
const browser = await importSource((await readFile(new URL('./ig-browser.js',import.meta.url),'utf8')).replace("import {loadWebMedia} from './web-media.js';",'const loadWebMedia = async () => [];'));
let creates=0, updates=0;
globalThis.chrome={tabs:{get:async id=>({id,url:'https://www.instagram.com/',status:'complete'}),update:async()=>{updates++;throw Error('No tab with id: 1437874295');},create:async()=>({id:++creates,url:'https://www.instagram.com/'})}};
assert.equal(await browser.openUploadTab(1437874295),1);
assert.equal(creates,1);
let broken=true, sent=0;
chrome.scripting={executeScript:async ({func,args})=>{
  if(func.name==='instagramComposer') {
    if(broken){broken=false;throw Error('No tab with id: 1437874295');}
    return [{documentId:'doc',result:{state:args[0].items?'filled':'ready',multiple:true}}];
  }
  return [{result:args[0].verify?'shared':args[0].submit?'submitted':'ready'}];
}};
assert.equal(await browser.publishInBrowser({complete:true,media:[{kind:'image'}],caption:'test'},1437874295,async()=>{sent++;}),2);
assert.equal(sent,1);
chrome.scripting.executeScript=async ({func,args})=>func.name==='instagramComposer'
  ? [{documentId:'doc',result:{state:args[0].items?'filled':'ready',multiple:true}}]
  : args[0].verify ? Promise.reject(Error('No tab with id after submit')) : [{result:args[0].submit?'submitted':'ready'}];
await assert.rejects(browser.publishInBrowser({complete:true,media:[{}],caption:'test'},2,async()=>{sent++;}),/No tab/);
assert.equal(creates,2,'must not create a new tab and resubmit after submission');
console.log('PASS closed tab recovery; one submit; no retry after submission');
const picker={accept:'image/jpeg,video/mp4',multiple:true,files:[]};
const other={accept:'image/jpeg',multiple:false,files:[]};
const composer={textContent:'Create new post',getClientRects:()=>[{}],querySelectorAll:()=>[other,picker]};
globalThis.document={title:'Create new post • Instagram',querySelector:()=>composer,querySelectorAll:()=>[]};
assert.deepEqual(browser.instagramComposer(),{state:'ready',multiple:true});
composer.querySelectorAll=()=>[];
document.querySelectorAll=selector=>selector.includes('input[type="file"]')?[picker]:[];
assert.deepEqual(browser.instagramComposer(),{state:'ready',multiple:true});
console.log('PASS full-page composer; multiple file inputs; detached media input');
let directClicks=0;
const directPost={textContent:'Post',getClientRects:()=>[{}],getAttribute:()=>null,contains:()=>false,
  closest:selector=>selector==='button,a,[role="button"],[role="link"],[role="menuitem"]'?directPost:null,
  querySelectorAll:()=>[{getAttribute:()=> 'Post'}],click:()=>directClicks++};
globalThis.document={title:'Instagram',querySelectorAll:selector=>selector.startsWith('[aria-label]')?[directPost]:[]};
assert.equal(browser.instagramComposer({clickCreate:true}).state,'post_clicked');
assert.equal(directClicks,1,'direct sidebar Post with # URL must open composer');
console.log('PASS direct sidebar Post without Create menu');

let shareClicks=0, inputEvents=0;
globalThis.HTMLTextAreaElement=class {};
globalThis.InputEvent=class {};
globalThis.DataTransfer=class {setData(type,text){this.text=text;} getData(){return this.text;}};
globalThis.ClipboardEvent=class {constructor(type,options){this.type=type;Object.assign(this,options);}};
const shareButton={textContent:'Share',getClientRects:()=>[{}],getAttribute:()=>null,contains:()=>false,click:()=>shareClicks++};
const captionField={innerText:'',getClientRects:()=>[{}],getAttribute:key=>key==='aria-placeholder'?'Add a caption...':null,focus(){},dispatchEvent(event){assert.equal(event.type,'paste','no synthetic duplicate input');inputEvents++;this.innerText+=event.clipboardData.getData('text/plain');return false;}};
const locationField={...captionField,getAttribute:key=>key==='aria-label'?'Add location':null};
const finalDialog={getClientRects:()=>[{}],querySelectorAll:selector=>selector.startsWith('button')?[shareButton]:selector.startsWith('textarea')?[captionField,locationField]:[]};
globalThis.window={getSelection:()=>({removeAllRanges(){},addRange(){}})};
globalThis.document={querySelectorAll:selector=>selector.startsWith('[role="dialog"]')?[finalDialog]:[],createRange:()=>({selectNodeContents(){},collapse(){}}),execCommand:(cmd,ui,text)=>{captionField.innerText+=text;return true;}};
const realNow=Date.now; let now=1000; Date.now=()=>now;
const paced='Tiếng Việt\n👍🏽!';
const parts=[...new Intl.Segmenter('vi',{granularity:'grapheme'}).segment(paced)].map(x=>x.segment);
for (let i=0;i<parts.length;i++) {
  assert.equal(browser.advanceInstagramPost({caption:paced,cropRun:'paced'}),'caption_typing');
  assert.equal(captionField.innerText,parts.slice(0,i+1).join(''));
  assert.equal(shareClicks,0);
  if (i<parts.length-1) {
    assert.equal(browser.advanceInstagramPost({caption:paced,cropRun:'paced'}),'caption_typing');
    assert.equal(inputEvents,i+1,'must not burst when polled too soon');
    assert.equal(browser.advanceInstagramPost({caption:paced,cropRun:'paced',submit:true}),'caption_changed');
  }
  now+=250;
}
assert.equal(browser.advanceInstagramPost({caption:paced,cropRun:'paced'}),'ready');
assert.equal(locationField.innerText,'');
assert.equal(browser.advanceInstagramPost({caption:paced,cropRun:'paced',submit:true}),'submitted');
assert.equal(shareClicks,1);
captionField.innerText='User edit';
assert.equal(browser.advanceInstagramPost({caption:'Different',cropRun:'new'}),'caption_changed');
assert.equal(captionField.innerText,'User edit');
Date.now=realNow;
console.log('PASS paced graphemes; no burst; multiline/emoji; no early Share; user text preserved');

class Element { constructor(){this.value='';this.hidden=false;this.disabled=false;this.children=[];} addEventListener(){} setAttribute(){} replaceChildren(...c){this.children=c;} append(...c){this.children.push(...c);} querySelectorAll(){return [];} }
const elements=new Map(); const el=id=>{if(!elements.has(id))elements.set(id,new Element());return elements.get(id);};
globalThis.document={createElement:()=>new Element()};
const draft={url:'https://www.instagram.com/p/ABC/',caption:'Caption',media:[{kind:'image',url:'https://a.fbcdn.net/a.jpg'}],complete:true,errors:[],batchId:'batch',addedAt:1};
const when=Date.now()-5000;
const db={instagramDeskDrafts:{'post:ABC':draft},instagramDeskWebRun:{version:1,status:'paused',items:[{id:'post:ABC',batchId:'old-scan',when,state:'Dừng ở bước soạn'}],settings:{time:'2026-12-07T20:00',interval:'4',jitter:'72'}}};
const before=JSON.stringify(db.instagramDeskDrafts);
globalThis.chrome={runtime:{getManifest:()=>({name:'IG Desk Web'})},storage:{local:{get:async keys=>Object.fromEntries((Array.isArray(keys)?keys:[keys]).map(k=>[k,structuredClone(db[k])])),set:async obj=>Object.assign(db,structuredClone(obj))},onChanged:{addListener(){}}}};
let source=await readFile(new URL('./desk.js',import.meta.url),'utf8');
source=source.replace(/^import .*$/mg,'');
source=(await readFile(new URL('./resume-clock.js',import.meta.url),'utf8')).replace('export function','function')+'\n'+'const openUploadTab=async()=>77; const publishInBrowser=async()=>{throw Error("picker unavailable");};\n'+source;
const desk=await importSource(source);
desk.connectDesk(el);
for(let i=0;i<30;i++)await Promise.resolve();
assert.equal(el('runBatch').disabled,false);
assert.equal(el('batchInterval').value,'4');
assert.equal(el('batchJitter').value,'72');
assert.equal(el('batchTime').value,'2026-12-07T20:00');
await el('runBatch').onclick();
assert.equal(el('runBatch').disabled,false);
assert.equal(db.instagramDeskWebRun.status,'paused');
assert.ok(db.instagramDeskWebRun.items[0].when>=when,'resume must not keep an overdue timestamp');
assert.equal(JSON.stringify(db.instagramDeskDrafts),before,'failure must preserve all drafts');
assert.match(el('batchStatus').textContent,/picker unavailable/);
console.log('PASS restore clock settings; resume same schedule; picker failure unlocks button; drafts unchanged');
