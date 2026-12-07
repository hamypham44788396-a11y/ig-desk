import {cancelScheduled, connectPublisher, publisherStatus, scheduleBatch, scheduleDraft} from './ig-publish.js';
import {openUploadTab, publishInBrowser, ensureComposer} from './ig-browser.js';
import {makeSchedule} from './batch-clock.js';
import {reflowPending} from './resume-clock.js';

const key = 'instagramDeskDrafts';
const receiptKey = 'instagramDeskWebReceipts';
const webRunKey = 'instagramDeskWebRun';
const getDrafts = async () => Object.fromEntries(
  Object.entries((await chrome.storage.local.get(key))[key] ?? {}).filter(([id])=>id.startsWith('post:'))
);

export function postKey(raw) {
  const url = new URL(raw);
  const match = /^\/(?:p|reel|tv)\/([\w-]+)\/?$/.exec(url.pathname);
  if (url.origin !== 'https://www.instagram.com' || !match) throw Error('Link bài Instagram không hợp lệ.');
  return 'post:' + match[1];
}

async function updateDrafts(update) {
  return navigator.locks.request(key, async () => {
    const stored = await chrome.storage.local.get([key,receiptKey]);
    const drafts = stored[key] ?? {};
    const receipts = stored[receiptKey] ?? {};
    const result = update(drafts,receipts);
    await chrome.storage.local.set({[key]: drafts,[receiptKey]:receipts});
    return result;
  });
}

export async function storeBatch(batch) {
  const posts = batch.posts.filter(post => post.media.length || post.caption.trim());
  if (!posts.length) return 0;
  const batchId = crypto.randomUUID();
  return updateDrafts((drafts,receipts) => {
    for (const [id,draft] of Object.entries(drafts)) {
      if (!id.startsWith('post:')) continue;
      for (const field of ['webSubmittedAt','webConfirmedAt']) {
        if (draft[field]) (receipts[id] ??= {})[field]=draft[field];
      }
      delete drafts[id];
    }
    for (const post of posts) {
      const id = postKey(post.url);
      drafts[id] = {url:post.url,caption:post.caption,media:post.media,complete:post.complete,
        errors:post.errors,addedAt:Date.now(),batchId,...receipts[id]};
    }
    return Object.keys(drafts).filter(id=>id.startsWith('post:')).length;
  });
}

export function connectDesk(element) {
  let drafts = {};
  const status = element('deskStatus');
  const list = element('drafts');
  let selected;
  let uploadId;
  let opening;
  const caption = element('draftCaption');
  const editor = element('draftEditor');
  const browserMode = chrome.runtime.getManifest().name === 'IG Desk Web';
  element('browserPublishing').hidden = !browserMode;
  element('apiPublishing').hidden = browserMode;
  element('apiConnection').hidden = browserMode;
  element('openUpload').hidden = !browserMode;
  async function openUpload() {
    opening ??= openUploadTab(uploadId).finally(() => { opening = null; });
    uploadId = await opening;
    return uploadId;
  }
  element('openUpload').onclick = async () => {
    try {
      const tabId = await openUpload();
      const probe = await ensureComposer(tabId);
      status.textContent = probe.result.multiple ? 'Đã mở bộ chọn media, hỗ trợ album nhiều tệp.' : 'Đã mở bộ chọn media một tệp.';
      batchStatus.textContent = status.textContent;
    } catch (error) { status.textContent = error.message; }
  };
  element('copyCaption').onclick = async () => {
    try { await navigator.clipboard.writeText(caption.value); status.textContent = 'Đã copy caption.'; }
    catch (error) { status.textContent = error.message; }
  };
  const batchStatus = element('batchStatus');
  const runButton = element('runBatch');
  let agenda = [];
  let timer;
  let current;
  let preparing = false;
  let webRun;
  let restoredRun = false;
  for (const id of ['batchTime','batchInterval','batchJitter']) {
    element(id).addEventListener('change', async () => {
      const settings = {time:element('batchTime').value,interval:element('batchInterval').value,jitter:element('batchJitter').value};
      await chrome.storage.local.set({instagramDeskWebClock:settings});
      if (webRun) {
        webRun.settings = settings;
        await chrome.storage.local.set({[webRunKey]:webRun});
      }
    });
  }
  async function persistWebRun(status = webRun?.status) {
    if (!browserMode || !webRun) return;
    webRun = {
      ...webRun,
      status,
      cursor: current ? agenda.indexOf(current) : webRun.cursor,
      updatedAt: Date.now(),
      items: agenda.map(({draft,when,state,error,gapMs}) => ({
        id: postKey(draft.url), batchId: draft.batchId, when, gapMs, state: state ?? 'Chờ', error,
      })),
    };
    await chrome.storage.local.set({[webRunKey]: webRun});
  }
  function showAgenda() {
    element('batchAgenda').replaceChildren(...agenda.map(({draft,when,state},index) => {
      const row = document.createElement('li');
      row.textContent = new Date(when).toLocaleString('vi-VN') + ' · ' +
        (draft.caption.trim().slice(0,45) || 'Bài ' + (index+1)) + (state ? ' · ' + state : '');
      return row;
    }));
  }
  function stopWeb() {
    clearTimeout(timer);
    current = undefined;
    element('stopBatch').hidden = true;
    runButton.disabled = preparing;
  }
  async function prepareNext() {
    if (!current) return;
    while (current && (current.state === 'Đã chia sẻ' || !current.draft.media?.length || !current.draft.complete)) {
      if (current.state !== 'Đã chia sẻ') current.state = 'Bỏ qua: thiếu bản nháp/media';
      current = agenda[agenda.indexOf(current)+1];
    }
    if (!current) {
      stopWeb();
      await persistWebRun('complete');
      showAgenda();
      batchStatus.textContent = 'Đã xử lý hết các bài có dữ liệu; các bài thiếu vẫn được ghi trong lịch.';
      return;
    }
    const delay = current.when-Date.now();
    if (delay > 0) {
      batchStatus.textContent = 'Đã lưu lịch. Đang chờ tới giờ bài tiếp theo.';
      void persistWebRun('running');
      timer = setTimeout(prepareNext,Math.min(delay,3600000));
      return;
    }
    preparing = true;
    const item = current;
    let submitted = false;
    try {
      const id = postKey(item.draft.url);
      selected = id;
      renderList();
      showDraft();
      item.state = 'Đang soạn';
      showAgenda();
      await persistWebRun('running');
      const tabId = await openUpload();
      const publishedTabId = await publishInBrowser(item.draft,tabId,async () => {
        await updateDrafts((all,receipts) => {
          const draft = all[id];
          if (!draft || draft.batchId !== item.draft.batchId) throw Error('Bản nháp đã đổi lượt quét; lịch cũ dừng để tránh đăng nhầm bài.');
          if (receipts[id]?.webConfirmedAt || receipts[id]?.webSubmittedAt ||
              draft?.webConfirmedAt || draft?.webSubmittedAt) throw Error('Bài đã đăng hoặc đang cần đối soát.');
          item.draft.webSubmittedAt = Date.now();
          draft.webSubmittedAt = item.draft.webSubmittedAt;
          receipts[id] = {...receipts[id],webSubmittedAt:item.draft.webSubmittedAt};
        });
        submitted = true;
        if (drafts[id]) drafts[id].webSubmittedAt = Date.now();
        item.state = 'Đang chờ xác nhận';
        showAgenda();
        await persistWebRun('running');
      });
      const confirmed = Date.now();
      await updateDrafts((all,receipts) => {
        receipts[id] = {...receipts[id],webConfirmedAt:confirmed};
        item.draft.webConfirmedAt = confirmed;
        if (all[id]?.batchId === item.draft.batchId) all[id].webConfirmedAt = confirmed;
      });
      if (drafts[id]) drafts[id].webConfirmedAt = confirmed;
      item.state = 'Đã chia sẻ';
      webRun.lastConfirmedAt = confirmed;
      reflowPending(agenda,webRun.settings,confirmed,confirmed);
      const nextIndex = agenda.indexOf(item)+1;
      current = agenda[nextIndex];
      if (current) {
        batchStatus.textContent = 'Đã chia sẻ. Đang chờ tới giờ bài tiếp theo.';
        await chrome.tabs.update(publishedTabId,{url:'https://www.instagram.com/'}).catch(() => {});
      } else {
        stopWeb();
        batchStatus.textContent = 'Đã đăng hết lô.';
      }
      showAgenda();
      renderList();
      await persistWebRun(current ? 'running' : 'complete');
    } catch (error) {
      item.state = submitted ? 'Cần đối soát' : 'Dừng ở bước soạn';
      item.error = error.message;
      showAgenda();
      stopWeb();
      batchStatus.textContent = error.message;
      webRun.error = error.message;
      await persistWebRun('paused');
    } finally { preparing = false; runButton.disabled = Boolean(current); runButton.textContent = webRun?.status === 'paused' ? 'Tiếp tục lô' : 'Chạy'; }
    if (current) void prepareNext();
  }
  element('stopBatch').onclick = () => {
    if (preparing) { batchStatus.textContent = 'Chờ bước chuẩn bị bài hiện tại hoàn tất.'; return; }
    stopWeb();
    batchStatus.textContent = 'Đã dừng lịch Web.';
    runButton.disabled = false;
    runButton.textContent = 'Tiếp tục lô';
    webRun.error = 'Đã dừng lịch Web.';
    void persistWebRun('paused');
  };
  runButton.onclick = async () => {
    runButton.disabled = true;
    try {
      if (browserMode) drafts = await getDrafts();
      if (browserMode && webRun?.status === 'paused') {
        if (agenda.length !== webRun.items.length) throw Error('Thiếu bản nháp; lịch đã lưu được giữ nguyên.');
        const receipts = (await chrome.storage.local.get(receiptKey))[receiptKey] ?? {};
        for (const item of agenda) {
          const id = postKey(item.draft.url);
          if (drafts[id]?.webConfirmedAt || receipts[id]?.webConfirmedAt) item.state = 'Đã chia sẻ';
        }
        const pending = agenda.find(item => item.state !== 'Đã chia sẻ' && item.draft.complete && item.draft.media?.length);
        if (!pending) throw Error('Lô đã được xác nhận đăng hết.');
        const id = postKey(pending.draft.url);
        const draft = drafts[id];
        if (!draft) throw Error('Chưa có dữ liệu bài này; lịch cũ được giữ nguyên.');
        if (draft.webSubmittedAt || receipts[id]?.webSubmittedAt) throw Error('Bài đã đánh dấu gửi, cần đối soát để tránh đăng trùng. Lịch vẫn được giữ.');
        const confirmedTimes = agenda.map(item=>receipts[postKey(item.draft.url)]?.webConfirmedAt || drafts[postKey(item.draft.url)]?.webConfirmedAt || 0);
        reflowPending(agenda,webRun.settings,Date.now(),Math.max(webRun.lastConfirmedAt || 0,...confirmedTimes));
        uploadId = undefined;
        current = pending;
        current.draft = draft;
        current.state = 'Chờ';
        current.error = null;
        webRun.error = null;
        element('stopBatch').hidden = false;
        await persistWebRun('running');
        showAgenda();
        await prepareNext();
        return;
      }
      const candidates = Object.values(drafts).filter(d => d.complete &&
        d.media.length &&
        (!browserMode || (!d.webConfirmedAt && !d.webSubmittedAt)));
      if (!candidates.length) throw Error('Kho không có bài đủ media đang chờ.');
      const when = element('batchTime').value ? new Date(element('batchTime').value).getTime() : Date.now();
      agenda = makeSchedule(candidates,when,Number(element('batchInterval').value),Number(element('batchJitter').value));
      if (browserMode) {
        current = agenda[0];
        webRun = {version:1,status:'running',cursor:0,createdAt:Date.now(),error:null,settings:{time:element('batchTime').value,interval:element('batchInterval').value,jitter:element('batchJitter').value}};
        element('stopBatch').hidden = false;
        batchStatus.textContent = 'Đã lưu và chạy lịch Web.';
        await persistWebRun('running');
      } else {
        const {added,skipped} = await scheduleBatch(agenda);
        batchStatus.textContent = 'Đã xếp lịch ' + added + ' bài · ' + skipped + ' bài đã có lượt.';
        await refreshQueue();
      }
      if (browserMode) { showAgenda(); await prepareNext(); }
    } catch (error) { batchStatus.textContent = error.message; }
    finally { runButton.disabled = Boolean(current) || preparing; runButton.textContent = webRun?.status === 'paused' ? 'Tiếp tục lô' : 'Chạy'; }
  };
  function publishMessage(message) { status.textContent = message; }
  async function refreshQueue() {
    if (browserMode) return;
    const {username,jobs} = await publisherStatus();
    element('publisherAccount').textContent = username ? 'Đã kết nối @' + username : 'Chưa kết nối tài khoản đăng.';
    const labels = {queued:'Chờ đăng',preparing:'Đang chuẩn bị',publishing:'Đang gửi',verifying:'Đang xác minh',
      published:'Đã đăng',failed:'Lỗi',uncertain:'Cần đối soát',cancelled:'Đã hủy'};
    element('publishQueue').replaceChildren(...jobs.slice().reverse().map(job => {
      const row = document.createElement('li');
      row.textContent = '@' + job.username + ' · ' + new Date(job.when).toLocaleString('vi-VN') + ' · ' + labels[job.state] +
        (job.error ? ' · ' + job.error : '');
      if (job.permalink) {
        const url = new URL(job.permalink);
        if (url.origin === 'https://www.instagram.com') {
          const link = document.createElement('a');
          link.href = url.href;
          link.textContent = ' Mở bài';
          link.target = '_blank';
          link.rel = 'noopener';
          row.append(link);
        }
      }
      if (job.state === 'queued') {
        const cancel = document.createElement('button');
        cancel.textContent = 'Hủy lịch';
        cancel.onclick = async () => {
          try { await cancelScheduled(job.id); await refreshQueue(); }
          catch (error) { publishMessage(error.message); }
        };
        row.append(cancel);
      }
      return row;
    }));
  }
  element('connectPublish').onclick = async () => {
    const input = element('publishToken');
    const token = input.value.trim();
    input.value = '';
    try { await connectPublisher(token); await refreshQueue(); }
    catch (error) { publishMessage(error.message); }
  };
  async function queueDraft(later) {
    try {
      const draft = drafts[selected];
      const when = later ? new Date(element('publishTime').value).getTime() : Date.now();
      if (later && (!Number.isFinite(when) || when <= Date.now())) throw Error('Chọn thời điểm trong tương lai.');
      if (!draft) throw Error('Chọn một bản nháp.');
      await scheduleDraft({...draft,caption:caption.value},when);
      await refreshQueue();
      publishMessage(later ? 'Đã lên lịch.' : 'Đã đưa bài vào hàng đợi.');
    } catch (error) { publishMessage(error.message); }
  }
  element('publishNow').onclick = () => queueDraft(false);
  element('schedulePublish').onclick = () => queueDraft(true);
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.instagramPublishingJobs && !element('deskView').hidden) {
      refreshQueue().catch(error => publishMessage(error.message));
    }
  });
  function showDraft() {
    const draft = drafts[selected];
    editor.hidden = !draft;
    if (!draft) return;
    caption.value = draft.caption;
    element('draftSource').href = draft.url;
    element('draftMedia').replaceChildren(...draft.media.map(({kind, url}, i) => {
      const li = document.createElement('li');
      const link = document.createElement('a');
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = (kind === 'image' ? 'Ảnh ' : 'Video ') + (i + 1);
      li.append(link);
      return li;
    }));
    status.textContent = draft.complete ? '' : 'Nguồn đọc chưa đủ. ' + draft.errors.join(' · ');
  }
  function renderList() {
    const entries = Object.entries(drafts).sort((a,b) => b[1].addedAt-a[1].addedAt);
    if (!drafts[selected]) selected = entries[0]?.[0];
    element('draftCount').textContent = entries.length + ' bản nháp · ' + entries.filter(([,draft]) => draft.complete).length + ' bài đã đọc đủ';
    list.replaceChildren(...entries.map(([id,draft]) => {
      const row = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = (draft.caption.trim().slice(0,64) || id.slice(5)) + ' · ' + draft.media.length + ' media' +
        (draft.complete ? '' : ' · Chưa đủ') +
        (draft.webConfirmedAt ? ' · Đã chia sẻ' : draft.webSubmittedAt ? ' · Cần đối soát' : '');
      button.setAttribute('aria-pressed',String(selected === id));
      button.onclick = () => {
        for (const item of list.querySelectorAll('button[aria-pressed="true"]')) item.setAttribute('aria-pressed','false');
        selected = id;
        button.setAttribute('aria-pressed','true');
        showDraft();
      };
      row.append(button);
      return row;
    }));
  }
  element('saveCaption').onclick = async () => {
    const id = selected;
    const value = caption.value;
    const batchId = drafts[id]?.batchId;
    try {
      const updated = await updateDrafts(all => {
        if (!all[id]) throw Error('Không tìm thấy bản nháp.');
        if (all[id].batchId !== batchId) throw Error('Kho đã có lượt mới. Mở lại bản nháp trước khi sửa.');
        all[id].caption = value;
        return all[id];
      });
      drafts[id] = updated;
      renderList();
      if (selected === id) status.textContent = 'Đã lưu caption.';
    } catch (error) { status.textContent = error.message; }
  };
  async function openDesk() {
    element('readerView').hidden = true;
    element('deskView').hidden = false;
    element('showReader').setAttribute('aria-pressed','false');
    element('showDesk').setAttribute('aria-pressed','true');
    try {
      drafts = await getDrafts();
      renderList();
      showDraft();
      if (!selected) status.textContent = 'Chưa có bản nháp. Lưu một lô từ màn Quét Instagram.';
      if (browserMode && !restoredRun) {
        restoredRun = true;
        await restoreWebRun();
      }
      await refreshQueue();
    } catch (error) { status.textContent = error.message; }
  }
  async function restoreWebRun() {
    const saved = (await chrome.storage.local.get(webRunKey))[webRunKey];
    if (!saved || saved.version !== 1 || !Array.isArray(saved.items) || !saved.items.length) return;
    const items = saved.items.map(item => {
      const draft = drafts[item.id];
      if (!draft || postKey(draft.url) !== item.id) {
        return {...item, draft:{url:'https://www.instagram.com/p/'+item.id.replace(/^post:/,'')+'/',caption:'Bài thiếu dữ liệu '+item.id,media:[],complete:false,batchId:item.batchId}, state:'Bỏ qua: thiếu bản nháp/media'};
      }
      return {...item, draft, state:item.state || 'Chờ'};
    });
    webRun = saved;
    const clockSettings = saved.settings || (await chrome.storage.local.get('instagramDeskWebClock')).instagramDeskWebClock;
    if (clockSettings) {
      element('batchTime').value = clockSettings.time || '';
      element('batchInterval').value = clockSettings.interval;
      element('batchJitter').value = clockSettings.jitter;
    } else if (saved.items[0]?.when) {
      const first = new Date(saved.items[0].when);
      element('batchTime').value = new Date(first.getTime()-first.getTimezoneOffset()*60000).toISOString().slice(0,16);
    }
    if (items.some(item => !item.draft)) {
      agenda = items.filter(item => item.draft).map(({draft,when,state,error}) => ({draft,when,state,error}));
      showAgenda();
      webRun.status = 'paused';
      webRun.error = 'Lịch đã lưu nhưng thiếu dữ liệu một số bài. Không tự chạy để tránh đăng sai nội dung.';
      webRun.updatedAt = Date.now();
      await chrome.storage.local.set({[webRunKey]:webRun});
      runButton.disabled = true;
      batchStatus.textContent = webRun.error;
      return;
    }
    agenda = items.map(({id,batchId,when,state,error,draft,gapMs}) => ({draft,when,state,error,id,batchId,gapMs}));
    showAgenda();
    if (saved.status !== 'running') {
      runButton.disabled = false;
      runButton.textContent = saved.status === 'paused' ? 'Tiếp tục lô' : 'Chạy';
      batchStatus.textContent = saved.status === 'complete' ? 'Lô đã đăng hết.'
        : 'Lịch đã khôi phục theo link bài. Bấm Tiếp tục lô; bài thiếu dữ liệu sẽ được ghi rõ và bỏ qua.';
      return;
    }
    let index = items.findIndex(item => item.state !== 'Đã chia sẻ');
    if (index < 0) {
      webRun.status = 'complete';
      await persistWebRun('complete');
      batchStatus.textContent = 'Lô đã đăng hết.';
      return;
    }
    const active = items[index];
    if (active.state === 'Đang soạn' || active.state === 'Đang chờ xác nhận') {
      const uncertain = active.state === 'Đang chờ xác nhận';
      active.state = uncertain ? 'Cần đối soát sau reload' : 'Cần kiểm tra hộp soạn sau reload';
      active.error = uncertain ? 'Đã đánh dấu gửi trước khi reload; kiểm tra Instagram trước khi tiếp tục để tránh đăng trùng.'
        : 'Lượt bị reload giữa bước soạn; kiểm tra và đóng hộp soạn dang dở trước khi tiếp tục.';
      agenda[index].state = active.state;
      agenda[index].error = active.error;
      current = undefined;
      webRun.error = active.error;
      showAgenda();
      await persistWebRun('paused');
      runButton.disabled = false;
      runButton.textContent = 'Tiếp tục lô';
      batchStatus.textContent = active.error;
      return;
    }
    current = agenda[index];
    if (!current) {
      webRun.status = 'paused';
      webRun.error = 'Không thể khôi phục vị trí bài tiếp theo trong lô.';
      await persistWebRun('paused');
      batchStatus.textContent = webRun.error;
      return;
    }
    element('stopBatch').hidden = false;
    reflowPending(agenda,webRun.settings,Date.now(),webRun.lastConfirmedAt || 0);
    await persistWebRun('running');
    showAgenda();
    runButton.disabled = true;
    batchStatus.textContent = 'Đã khôi phục lô đã lưu; tiếp tục chờ hoặc xử lý bài kế tiếp.';
    void prepareNext();
  }
  element('showDesk').onclick = openDesk;
  element('showReader').onclick = () => {
    element('readerView').hidden = false;
    element('deskView').hidden = true;
    element('showReader').setAttribute('aria-pressed','true');
    element('showDesk').setAttribute('aria-pressed','false');
  };
  if (browserMode) {
    restoredRun = true;
    void (async () => {
      try {
        drafts = await getDrafts();
        renderList();
        showDraft();
        restoredRun = true;
        await restoreWebRun();
      } catch (error) {
        batchStatus.textContent = 'Không khôi phục được lô đã lưu: ' + error.message;
      }
    })();
  }
  return openDesk;
}
