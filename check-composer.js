import {advanceInstagramPost,ensureComposer} from './ig-browser.js';
const tabs = document.querySelector('#tab'), drafts = document.querySelector('#draft');
const result = document.querySelector('#result');
document.querySelector('#open').onclick = async () => {
  try {
    const probe = await ensureComposer(Number(tabs.value));
    result.textContent = JSON.stringify(probe.result);
  } catch(error) {result.textContent = error.message;}
};
for (const tab of await chrome.tabs.query({url:'https://www.instagram.com/*'})) {
  tabs.add(new Option(`${tab.id} · ${tab.title}`,String(tab.id)));
}
const data = (await chrome.storage.local.get('instagramDeskDrafts')).instagramDeskDrafts || {};
for (const [id,draft] of Object.entries(data)) drafts.add(new Option(draft.caption.slice(0,90)||id,id));
document.querySelector('#check').onclick = async () => {
  const caption = data[drafts.value]?.caption;
  if (typeof caption !== 'string') return;
  const target = {tabId:Number(tabs.value)}, cropRun = crypto.randomUUID();
  result.textContent = '';
  try {
    // Submit=true is intentionally never passed by this diagnostic.
    for (let i=0;i<Array.from(caption).length+8;i++) {
      const [response] = await chrome.scripting.executeScript({target,func:advanceInstagramPost,args:[{caption,cropRun}]});
      result.textContent += `${i+1}: ${response.result}\n`;
      if (response.result === 'ready' || response.result === 'caption_input_failed') break;
      await new Promise(resolve=>setTimeout(resolve,250));
    }
  } catch(error) {result.textContent += error.message;}
};
