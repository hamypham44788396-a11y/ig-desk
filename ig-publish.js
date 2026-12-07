const jobsKey = 'instagramPublishingJobs';
const authKey = 'instagramPublishingAuth';
const alarm = 'instagram-publish';
const api = 'https://graph.instagram.com/v27.0';

async function graph(token, path, body) {
  let response;
  try {
    response = await fetch(api + '/' + path, {
    method: body ? 'POST' : 'GET',
    headers: {Authorization:'Bearer ' + token, ...(body && {'Content-Type':'application/json'})},
    body: body && JSON.stringify(body), signal:AbortSignal.timeout(20000),
    });
  } catch (error) {
    const action = path.endsWith('/media_publish') ? 'gửi đăng' : body ? 'chuẩn bị media' : 'kiểm tra tài khoản hoặc trạng thái';
    throw Error('Instagram API · '+action+' · '+(error.name === 'TimeoutError' ? 'hết thời gian chờ.' : 'không kết nối được graph.instagram.com.'));
  }
  const json = await response.json().catch(() => null);
  if (!json) throw Error('Instagram API trả dữ liệu không đọc được · HTTP '+response.status);
  if (!response.ok || json.error) throw Error('Instagram API: HTTP ' + response.status + (json.error?.code ? ' · mã ' + json.error.code : ''));
  return json;
}

export async function connectPublisher(token) {
  if (!token || /\s/.test(token)) throw Error('Cần access token Instagram hợp lệ.');
  const me = await graph(token,'me?fields=user_id,username');
  if (!/^\d+$/.test(me.user_id ?? '') || !me.username || (typeof me.user_id === 'number' && !Number.isSafeInteger(me.user_id))) {
    throw Error('Chưa xác định được tài khoản Instagram.');
  }
  const auth = {id:String(me.user_id), username:me.username, token};
  await chrome.storage.local.set({[authKey]:auth});
  return auth.username;
}

export async function publisherStatus() {
  const stored = await chrome.storage.local.get([jobsKey,authKey]);
  return {username:stored[authKey]?.username,jobs:stored[jobsKey] ?? []};
}

export async function scheduleDraft(draft, when) {
  await scheduleBatch([{draft, when}]);
}

function jobInput(draft, when) {
  if (!draft.complete || !draft.media.length || draft.media.length > 20) throw Error('Cần bản nháp đọc đủ và có từ 1 đến 20 mục media.');
  if (!Number.isFinite(when) || draft.caption.length > 2200) throw Error('Kiểm tra thời điểm hoặc caption (tối đa 2200 ký tự).');
  const media = draft.media.map(item => {
    const url = new URL(item.url);
    if (!['image','video'].includes(item.kind) || url.protocol !== 'https:' || url.username || url.password ||
        url.port || !/(?:^|\.)(cdninstagram\.com|fbcdn\.net)$/.test(url.hostname)) throw Error('URL media không hợp lệ.');
    return {kind:item.kind, url:url.href};
  });
  return {source:draft.url,caption:draft.caption,media,when};
}

export async function scheduleBatch(entries) {
  const inputs = entries.map(({draft,when}) => jobInput(draft,when));
  return navigator.locks.request(jobsKey, async () => {
    const saved = await chrome.storage.local.get([jobsKey,authKey]);
    const auth = saved[authKey];
    if (!auth) throw Error('Kết nối tài khoản Instagram trước.');
    const jobs = saved[jobsKey] ?? [];
    const shortcode = url => new URL(url).pathname.split('/').filter(Boolean).at(-1);
    const seen = new Set(jobs.filter(job => job.account === auth.id && !['failed','cancelled'].includes(job.state))
      .map(job => shortcode(job.source)));
    let added = 0;
    for (const input of inputs) {
      const code = shortcode(input.source);
      if (seen.has(code)) continue;
      seen.add(code);
      jobs.push({...input,id:crypto.randomUUID(),account:auth.id,username:auth.username,state:'queued',children:[],cursor:0});
      added++;
    }
    if (!added) throw Error('Các bài đã có lượt đăng hoặc lịch trên tài khoản này.');
    await chrome.storage.local.set({[jobsKey]:jobs});
    await ensurePublishAlarm();
    return {added,skipped:inputs.length-added};
  });
}

export async function cancelScheduled(id) {
  return navigator.locks.request(jobsKey, async () => {
    const saved = await chrome.storage.local.get(jobsKey);
    const jobs = saved[jobsKey] ?? [];
    const job = jobs.find(item => item.id === id);
    if (job?.state !== 'queued') throw Error('Lịch này đã bắt đầu xử lý.');
    job.state = 'cancelled';
    await chrome.storage.local.set({[jobsKey]:jobs});
  });
}

export async function ensurePublishAlarm() {
  if (!(await chrome.alarms.get(alarm))) await chrome.alarms.create(alarm,{periodInMinutes:1});
}

export async function tickPublish(event) {
  if (event?.name !== alarm) return;
  return navigator.locks.request(jobsKey, async () => {
    const saved = await chrome.storage.local.get([jobsKey,authKey]);
    const jobs = saved[jobsKey] ?? [];
    const auth = saved[authKey];
    if (!auth) return;
    const active = ['queued','preparing','publishing','verifying'];
    const job = jobs.filter(j => j.account === auth.id && j.when <= Date.now() && active.includes(j.state))
      .sort((a,b)=>(a.nextCheck ?? a.when)-(b.nextCheck ?? b.when))
      .find(j => (j.nextCheck ?? 0) <= Date.now());
    if (!job) return;
    const persist = () => chrome.storage.local.set({[jobsKey]:jobs});
    try {
      await advance(job, auth.token, persist);
    } catch (error) {
      job.error = error.message;
      job.state = job.state === 'publishing' || job.state === 'verifying' ? 'uncertain' : 'failed';
    }
    await persist();
  });
}

async function advance(job, token, persist) {
  const call = (path, body) => graph(token,path,body);
  if (job.state === 'publishing') {
    const check = await call(job.container + '?fields=status_code');
    if (check.status_code === 'PUBLISHED') job.state = 'published';
    else job.state = 'uncertain';
    return;
  }
  if (job.state === 'verifying') {
    const result = await call(job.mediaId + '?fields=permalink');
    job.permalink = result.permalink ?? null;
    job.state = 'published';
    return;
  }
  if (job.state === 'queued') { job.state = 'preparing'; job.startedAt = Date.now(); }
  if (Date.now() - job.startedAt > 60 * 60 * 1000) throw Error('Instagram chưa xử lý xong media sau một giờ.');
  const carousel = job.media.length > 1;
  if (!job.container) {
    const item = job.media[job.cursor];
    if (carousel && job.waitingChild) {
      const check = await call(job.waitingChild+'?fields=status_code');
      if (check.status_code === 'FINISHED') {
        job.children.push(job.waitingChild);
        job.cursor++;
        job.waitingChild = null;
      } else if (['ERROR','EXPIRED'].includes(check.status_code)) throw Error('Instagram từ chối mục album '+(job.cursor+1)+'.');
      job.nextCheck = Date.now()+55000;
      return;
    }
    const payload = item ? {
      [item.kind === 'video' ? 'video_url' : 'image_url']:item.url,
      ...(item.kind === 'video' ? {media_type:carousel ? 'VIDEO' : 'REELS'} : {}),
      ...(carousel ? {is_carousel_item:true} : {caption:job.caption}),
    } : {media_type:'CAROUSEL',children:job.children.join(','),caption:job.caption};
    const created = await call(job.account+'/media',payload);
    if (!/^\d+$/.test(created.id ?? '')) throw Error('Instagram không trả mã container.');
    if (carousel && item) job.waitingChild = created.id;
    else job.container = created.id;
    job.nextCheck = Date.now()+55000;
    return;
  }
  const check = await call(job.container+'?fields=status_code');
  if (['ERROR','EXPIRED'].includes(check.status_code)) throw Error('Instagram từ chối media. Kiểm tra định dạng và hạn của link.');
  if (check.status_code !== 'FINISHED') {job.nextCheck = Date.now()+55000; return;}
  job.state = 'publishing';
  await persist();
  const sent = await call(job.account+'/media_publish',{creation_id:job.container});
  if (!/^\d+$/.test(sent.id ?? '')) throw Error('Instagram chưa trả mã bài. Cần đối soát trước khi gửi lại.');
  job.mediaId = sent.id;
  job.state = 'verifying';
  job.nextCheck = Date.now();
}
