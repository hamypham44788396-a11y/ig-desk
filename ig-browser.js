import {loadWebMedia} from './web-media.js';

// Serialized by chrome.scripting. Keep DOM lookup and mutation in the same function.
export function instagramComposer({clickCreate = false, items} = {}) {
  const visible = node => node.getClientRects().length > 0;
  const dialog = [...document.querySelectorAll('[role="dialog"],dialog[open]')].filter(visible).at(-1) ||
    (/create new post|tạo bài viết mới/i.test(document.title) ? document.querySelector('main,[role="main"]') : null);
  const local = [...(dialog?.querySelectorAll('input[type="file"]:enabled') ?? [])];
  const dialogIsComposer = /create new post|select from computer|drag photos and videos|tạo bài viết mới|chọn từ máy tính|kéo ảnh và video/i
    .test(dialog?.textContent ?? '');
  const detached = dialogIsComposer && local.length === 0
    ? [...document.querySelectorAll('input[type="file"]:enabled')].filter(input => /image|video/i.test(input.accept))
    : [];
  const matching = local.length ? local : detached;
  const preferred = matching.filter(input => /image|video/i.test(input.accept) && input.multiple);
  const picker = matching.length === 1 ? matching[0] : preferred.length === 1 ? preferred[0] : null;
  if (picker) {
    if (!items) return {state:picker.files.length ? 'occupied' : 'ready',multiple:picker.multiple};
    if (picker.files.length || (items.length > 1 && !picker.multiple)) return {state:'picker_changed'};
    const transfer = new DataTransfer();
    for (const item of items) {
      const bytes = Uint8Array.from(atob(item.base64), char => char.charCodeAt(0));
      transfer.items.add(new File([bytes],item.name,{type:item.mime}));
    }
    picker.files = transfer.files;
    picker.dispatchEvent(new Event('change',{bubbles:true}));
    return {state:'filled'};
  }
  if (items) return {state:'picker_changed'};
  const candidates = pattern => {
    const matches = new Set();
    for (const node of document.querySelectorAll('[aria-label],svg title,a,button,span,[role="button"],[role="link"],[role="menuitem"]')) {
      const action = node.closest('button,a,[role="button"],[role="link"],[role="menuitem"]');
      if (action && visible(action) && pattern.test((node.getAttribute('aria-label') || node.textContent).trim())) matches.add(action);
    }
    return [...matches].filter(action => ![...matches].some(other => other !== action && action.contains(other)));
  };
  // Instagram may show a Create menu before mounting the file input.
  const post = candidates(/^(post|bài viết)$/i)
    .filter(node => dialog?.contains(node) || node.closest('[role="menu"],[role="menuitem"]') ||
      node.closest('a,[role="link"]')?.getAttribute('href') === '/create/select/' ||
      (!dialog && !node.closest('main,[role="main"],article,[role="article"]') &&
       [...node.querySelectorAll('svg[aria-label],img[alt]')].some(icon =>
         /^(post|bài viết)$/i.test(icon.getAttribute('aria-label') || icon.getAttribute('alt') || ''))));
  if (!post.length) {
    // The desktop Create flyout can render plain div rows without menu roles.
    const labels = [...document.querySelectorAll('span,div,a,button,[aria-label],svg title')].filter(node =>
      node.hasAttribute('aria-label') || node.children.length === 0);
    const name = node => (node.getAttribute('aria-label') || node.textContent).trim();
    const matchingLabels = pattern => labels.filter(node =>
      pattern.test(name(node)) && visible(node.closest('a,button,[role="button"],[role="link"]') || node));
    const isPost = /^(post|bài viết)$/i;
    const isLive = /^(live video|phát trực tiếp|video trực tiếp)$/i;
    const isAd = /^(ad|quảng cáo)$/i;
    const live = matchingLabels(isLive);
    const ads = matchingLabels(isAd);
    if (live.length || ads.length) {
      const targets = new Set();
      for (const label of matchingLabels(isPost)) {
        let parent = label.parentElement;
        for (let depth = 0; parent && depth < 7; depth++, parent = parent.parentElement) {
          if (parent.matches('body,main,[role="main"]')) break;
          if ((live.some(node => parent.contains(node)) || ads.some(node => parent.contains(node))) &&
              parent.textContent.trim().length < 160) {
            targets.add(label.closest('a,button,[role="button"],[role="link"]') || label);
            break;
          }
        }
      }
      post.push(...targets);
    }
  }
  if (post.length === 1) { post[0].click(); return {state:'post_clicked'}; }
  if (dialog) return {state:'dialog_open'};
  const create = candidates(/^(create|tạo|tạo mới|new post|bài viết mới)$/i);
  // Responsive navigation can mount several equivalent controls. Prefer the
  // rendered navigation link with an explicit New post icon.
  const iconActions = [...document.querySelectorAll('svg[aria-label],img[alt]')]
    .filter(node => /^(new post|create|tạo|bài viết mới)$/i.test(node.getAttribute('aria-label') || node.getAttribute('alt') || ''))
    .map(node => node.closest('a,button,[role="link"],[role="button"]'))
    .filter(node => node && visible(node));
  const action = iconActions[0] || create[0];
  if (clickCreate && action) { action.click(); return {state:'create_clicked'}; }
  return {state:'waiting'};
}

export async function openUploadTab(previousId) {
  for (let recovery = 0; recovery < 2; recovery++) {
  try {
  const existing = previousId === undefined ? null : await chrome.tabs.get(previousId).catch(() => null);
  const tab = existing?.url?.startsWith('https://www.instagram.com/')
    ? await chrome.tabs.update(existing.id,{active:true})
    : await chrome.tabs.create({url:'https://www.instagram.com/',active:true});
  for (let attempt = 0; attempt < 40; attempt++) {
    const current = await chrome.tabs.get(tab.id);
    if (current.url?.startsWith('https://www.instagram.com/accounts/login')) throw Error('Đăng nhập Instagram trong profile này trước khi tiếp tục.');
    if (current.status === 'complete' && current.url?.startsWith('https://www.instagram.com/')) {
      return tab.id;
    }
    await new Promise(resolve => setTimeout(resolve,250));
  }
  throw Error('Tab Instagram chưa tải xong. Bấm Tiếp tục lô để thử lại.');
  } catch (error) {
    if (recovery || !/No tab with id|tab.*closed|Invalid tab/i.test(error.message)) throw error;
    previousId = undefined;
  }
  }
}

export async function ensureComposer(tabId) {
  const target = {tabId};
  let probe;
  let clicked = false;
  for (let attempt = 0; attempt < 28; attempt++) {
    [probe] = await chrome.scripting.executeScript({target,func:instagramComposer,args:[{clickCreate:!clicked}]});
    const state = probe?.result?.state;
    if (state === 'ready' || state === 'occupied') break;
    if (state === 'create_clicked' || state === 'post_clicked') clicked = true;
    if (state === 'waiting' && attempt === 14) clicked = false;
    await new Promise(resolve => setTimeout(resolve,350));
  }
  if (probe?.result?.state === 'occupied') throw Error('Trình soạn đã có media từ trước. IG Desk giữ nguyên bài đang soạn.');
  if (probe?.result?.state !== 'ready') throw Error('Instagram chưa mở bộ chọn media sau khi thử Tạo → Bài viết.');
  return probe;
}

export async function prepareInBrowser(draft, uploadId) {
  if (!draft.complete || !draft.media.length) throw Error('Chọn bản nháp đã đọc đủ media.');
  const tab = await chrome.tabs.get(uploadId).catch(() => null);
  if (!tab) throw Error('No tab with id: ' + uploadId);
  const probe = await ensureComposer(tab.id);
  if (draft.media.length > 1 && !probe.result.multiple) throw Error('Instagram đã mở trình soạn nhưng tài khoản này chỉ có bộ chọn một tệp.');
  const items = await loadWebMedia(draft.media);
  const [result] = await chrome.scripting.executeScript({
    target:{tabId:tab.id,documentIds:[probe.documentId]},func:instagramComposer,args:[{items}],
  });
  if (result?.result?.state !== 'filled') throw Error('Hộp Tạo bài đã thay đổi hoặc đang có media.');
  return {tabId:tab.id,documentIds:[probe.documentId]};
}

export function instagramCropRatio(media) {
  // Instagram uses one crop for the album. Use the first item as the cover.
  const {width,height} = media[0] ?? {};
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return 'original';
  const ratio = width / height;
  for (const [label,preset] of [['1:1',1],['4:5',4/5],['16:9',16/9]]) {
    if (Math.abs(ratio/preset-1) <= 0.005) return label;
  }
  return 'original';
}

export function advanceInstagramPost({caption, cropRatio = 'original', cropRun, captionIntervalMs = 250, submit = false, verify = false}) {
  const visible = node => node.getClientRects().length > 0;
  const dialogs = [...document.querySelectorAll('[role="dialog"],dialog[open]')].filter(visible);
  if (!dialogs.length && /create new post|tạo bài viết mới/i.test(document.title)) {
    const main = document.querySelector('main,[role="main"]');
    if (main && visible(main)) dialogs.push(main);
  }
  const success = /^(?:your (?:post|reel) has been shared\.?|(?:post|reel) shared\.?|bài viết của bạn đã được chia sẻ\.?|thước phim của bạn đã được chia sẻ\.?|đã chia sẻ bài viết\.?)$/i;
  const alerts = [...document.querySelectorAll('[role="alert"],[role="status"],[aria-live]'),
    ...dialogs.flatMap(dialog => [...dialog.querySelectorAll('h1,h2,h3,span,div,[role="heading"]')]
      .filter(node => node.children.length === 0))];
  const receipt = alerts.find(node => visible(node) && success.test(node.textContent.trim()));
  if (verify) return receipt ? 'shared' : 'waiting';
  if (receipt) return 'previous_receipt';
  const dialog = dialogs.at(-1);
  if (!dialog) return 'waiting';
  const controls = pattern => [...dialog.querySelectorAll('button,[role="button"]')].filter(button =>
    visible(button) && !button.disabled && button.getAttribute('aria-disabled') !== 'true' &&
    pattern.test((button.getAttribute('aria-label') || button.textContent).trim()))
    .filter((button,index,all) => !all.some(other => other !== button && button.contains(other)));
  const share = controls(/^(share|chia sẻ)$/i);
  const fields = [...dialog.querySelectorAll('textarea,[contenteditable="true"],[contenteditable="plaintext-only"]')]
    .filter(field => visible(field) && /caption|chú thích/i.test([
      field.getAttribute('aria-label'),field.getAttribute('aria-placeholder'),
      field.getAttribute('placeholder'),field.getAttribute('data-placeholder'),
      ...((field.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean).map(id => document.getElementById(id)?.textContent)),
    ].filter(Boolean).join(' ')));
  if (share.length === 1 && fields.length === 1) {
    const field = fields[0];
    const value = () => field instanceof HTMLTextAreaElement ? field.value : field.innerText;
    if (submit) {
      if (value().replaceAll('\r','').trim() !== caption.replaceAll('\r','').trim()) return 'caption_changed';
      share[0].click();
      return 'submitted';
    }
    if (value().replaceAll('\r','').trim() !== caption.replaceAll('\r','').trim()) {
      const normalize = text => text.replaceAll('\r','').trim();
      let progress = globalThis.__igDeskCaption;
      if (progress?.run !== cropRun || progress?.field !== field || progress?.caption !== caption) {
        // Never erase existing user text to start paced input.
        if (normalize(value())) return 'caption_changed';
        progress = globalThis.__igDeskCaption = {run:cropRun,field,caption,index:0,expected:'',lastAt:0,
          parts:[...new Intl.Segmenter('vi',{granularity:'grapheme'}).segment(caption)].map(part=>part.segment)};
      }
      if (normalize(value()) !== normalize(progress.expected)) return 'caption_input_failed';
      if (progress.index >= progress.parts.length) return 'caption_input_failed';
      const interval = Number.isFinite(captionIntervalMs) ? Math.max(100,captionIntervalMs) : 250;
      if (progress.index && Date.now()-progress.lastAt < interval) return 'caption_typing';
      const character = progress.parts[progress.index];
      field.focus();
      if (field instanceof HTMLTextAreaElement) {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(field,progress.expected+character);
        field.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:character}));
      } else {
        const selection = window.getSelection();
        const range = document.createRange();
        range.selectNodeContents(field);
        range.collapse(false);
        selection.removeAllRanges();
        selection.addRange(range);
        const clipboardData = new DataTransfer();
        clipboardData.setData('text/plain',character);
        const handled = !field.dispatchEvent(new ClipboardEvent('paste',{
          bubbles:true,cancelable:true,composed:true,clipboardData,
        }));
        if (!handled && !document.execCommand('insertText',false,character)) return 'caption_input_failed';
      }
      progress.expected += character;
      progress.index++;
      progress.lastAt = Date.now();
      return 'caption_typing';
    }
    return 'ready';
  }
  if (submit) return 'composer_changed';
  const stage = dialog.querySelector('h1,h2,[role="heading"]')?.textContent.trim() || dialog.getAttribute('aria-label') || '';
  if (/^(crop|cắt|cắt ảnh|cắt video)$/i.test(stage)) {
    const crop = globalThis.__igDeskCrop;
    const matches = pattern => {
      const buttons = new Set();
      for (const node of dialog.querySelectorAll('button,[role="button"],[aria-label],svg title,span,div')) {
        if (!pattern.test((node.getAttribute('aria-label') || node.textContent).trim())) continue;
        const button = node.closest('button,[role="button"]');
        if (button && visible(button) && !button.disabled && button.getAttribute('aria-disabled') !== 'true') buttons.add(button);
      }
      return [...buttons].filter(button => ![...buttons].some(other => other !== button && button.contains(other)));
    };
    if (crop?.run !== cropRun || crop?.dialog !== dialog || !crop.applied) {
      const original = matches(/^(original|gốc|ảnh gốc|kích thước gốc|tỷ lệ gốc|nguyên bản)$/i);
      const square = matches(/^1\s*:\s*1$/);
      if (original.length || square.length) {
        const preferred = cropRatio === '4:5' ? matches(/^4\s*:\s*5$/)
          : cropRatio === '16:9' ? matches(/^16\s*:\s*9$/)
          : cropRatio === '1:1' ? square : original;
        const options = preferred.length ? preferred : original;
        if (options.length !== 1) return 'crop_waiting';
        options[0].click();
        globalThis.__igDeskCrop = {dialog,run:cropRun,applied:true};
        return 'crop_selected';
      }
      const trigger = matches(/^(select crop|chọn kiểu cắt|chọn vùng cắt|chọn cắt|chọn tỷ lệ|chọn tỷ lệ khung hình)$/i);
      if (trigger.length === 1 && !(crop?.run === cropRun && crop?.dialog === dialog)) {
        trigger[0].click();
        globalThis.__igDeskCrop = {dialog,run:cropRun,applied:false};
      }
      return 'crop_waiting';
    }
  }
  const next = controls(/^(next|tiếp|tiếp theo)$/i);
  if (next.length === 1) {
    const last = globalThis.__igDeskNext;
    if (!last || last.button !== next[0] || last.stage !== stage) {
      globalThis.__igDeskNext = {button:next[0],stage};
      next[0].click();
    }
  }
  return 'waiting';
}

export async function publishInBrowser(draft, tabId, beforeSubmit) {
  let target;
  for (let attempt = 0; attempt < 2; attempt++) {
    try { target = await prepareInBrowser(draft,tabId); break; }
    catch (error) {
      if (attempt || !/No tab with id|tab.*closed|Invalid tab|chưa mở bộ chọn media/i.test(error.message)) throw error;
      tabId = await openUploadTab();
    }
  }
  const cropRatio = instagramCropRatio(draft.media);
  const cropRun = crypto.randomUUID();
  let waitingForCrop = false;
  const run = async args => {
    const [execution] = await chrome.scripting.executeScript({target,func:advanceInstagramPost,args:[{caption:draft.caption,cropRatio,cropRun,...args}]});
    return execution?.result;
  };
  const wait = async (seconds,args,expected) => {
    const deadline = Date.now()+seconds*1000;
    while (Date.now() < deadline) {
      const state = await run(args);
      if (state === 'crop_waiting') waitingForCrop = true;
      if (state === 'crop_selected') waitingForCrop = false;
      if (state === expected) return true;
      if (state === 'previous_receipt') throw Error('Instagram còn thông báo chia sẻ của một bài trước.');
      if (state === 'caption_changed') throw Error('Caption đang soạn khác bản nháp. Giữ nguyên để kiểm tra.');
      if (state === 'caption_input_failed') throw Error('Instagram chưa giữ được caption sau khi nhập. Giữ nguyên bài đang soạn để kiểm tra.');
      await new Promise(resolve => setTimeout(resolve,250));
    }
    return false;
  };
  if (!await wait(75 + Array.from(draft.caption).length * 0.5,{},'ready')) throw Error(waitingForCrop ? 'Chưa chọn được tỷ lệ tại bước Cắt. IG Desk dừng ở bản nháp.' : 'Chưa tìm thấy bước điền caption và nút Chia sẻ.');
  await beforeSubmit();
  if (await run({submit:true}) !== 'submitted') throw Error('Hộp soạn thay đổi tại bước Chia sẻ. Cần đối soát.');
  if (!await wait(120,{verify:true},'shared')) throw Error('Instagram chưa xác nhận đã chia sẻ. Cần đối soát.');
  return target.tabId;
}
