import {readInstagram} from './reader.js';
import {fetchInstagramEmbed, readInstagramNativeMedia} from './instagram-embed.js';
import {buildClipboardContent, exportGoogleDocs} from './docs-export.js';
import {copyResult} from './clipboard.js';
import {buildMediaPackage, readMediaPackage} from './media-json.js';
import {connectDesk, storeBatch} from './desk.js';

const $ = id => document.getElementById(id);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
let stopping = false;
let completedBatch;
const openDesk = connectDesk($);
let savedScan;
function showMediaPreview() {
  if (!$('mediaPreview').open || !completedBatch) return;
  const post = completedBatch.posts[Number($('previewPost').value)];
  if (!post) return;
  const items = readMediaPackage(JSON.parse(JSON.stringify(buildMediaPackage(post))));
  const results = items.map(item => {
    const box = document.createElement('p');
    box.textContent = item.position + ' · ' + (item.kind === 'image' ? 'Ảnh' : 'Video');
    if (item.kind !== 'image') return box;
    const image = document.createElement('img');
    image.alt = 'Ảnh ' + item.position;
    image.style.maxWidth = '100%';
    image.referrerPolicy = 'no-referrer';
    image.loading = 'lazy';
    image.onload = () => { box.firstChild.textContent += ' · ' + image.naturalWidth + ' × ' + image.naturalHeight; };
    image.onerror = () => { box.firstChild.textContent += ' · Không mở được link ảnh'; };
    image.src = item.url;
    box.append(document.createElement('br'),image);
    return box;
  });
  $('previewImages').replaceChildren(...(results.length ? results : ['Bài này chưa có media.']));
}
$('mediaPreview').ontoggle = showMediaPreview;
$('previewPost').onchange = showMediaPreview;
function loadLinks(report) {
  const profile = new URL(report.url);
  if (profile.origin !== 'https://www.instagram.com' || !/^\/[\w.]{1,30}\/?$/.test(profile.pathname) ||
    report.kind !== 'RESEARCH_PROFILE' || !Array.isArray(report.rows)) throw Error('Cần JSON quét profile của Instagram Reader.');
  const urls = [...new Set(report.rows.map(row => {
    const url = new URL(row.url);
    if (url.origin !== profile.origin || url.username || url.password ||
      !/^\/(p|reel|tv)\/[\w-]{1,32}\/?$/.test(url.pathname)) throw Error('Danh sách có URL bài không hợp lệ.');
    return url.origin + url.pathname.replace(/\/$/, '') + '/';
  }))];
  if (urls.length < 1 || urls.length > 500) throw Error('Danh sách cần từ 1 đến 500 bài.');
  savedScan = {profile: profile.origin + profile.pathname.replace(/\/$/, '').toLowerCase() + '/', urls};
  $('profile').value = savedScan.profile;
  $('count').value = urls.length;
  $('status').textContent = 'Đã nhận ' + urls.length + ' link. Bấm Quét cả lô để đọc nội dung và xuất Docs.';
}
try {
  const handoff = sessionStorage.getItem('instagram-reader-scan');
  if (handoff) loadLinks(JSON.parse(handoff));
} catch (error) { $('status').textContent = error.message; }
$('savedLinks').onchange = async () => {
  const file = $('savedLinks').files[0];
  if (!file) return;
  try { loadLinks(JSON.parse(await file.text())); }
  catch (error) { $('status').textContent = error.message; }
};
$('stop').onclick = () => { stopping = true; $('stop').disabled = true; };

$('copy').onclick = async () => {
  const result = await copyResult(buildClipboardContent(completedBatch.posts));
  $('docsStatus').textContent = result === 'selected' ? 'Đã chọn nội dung. Nhấn Ctrl+C để copy.' :
    result === 'plain' ? 'Đã copy văn bản và link media.' : 'Đã copy toàn bộ nội dung đã đọc.';
};

$('docs').onclick = async () => {
  $('docs').disabled = $('start').disabled = true;
  $('docsStatus').textContent = 'Đang xuất Google Docs…';
  try {
    $('docsLink').href = await exportGoogleDocs(completedBatch.profile, completedBatch.posts);
    $('docsLink').hidden = false;
    $('docsStatus').textContent = 'Đã xuất tài liệu theo định dạng FB Desk.';
  } catch (error) {
    $('docsStatus').textContent = error.message;
    $('docs').disabled = false;
  } finally {
    $('start').disabled = false;
  }
};

async function navigate(id, url) {
  const target = new URL(url);
  const postId = path => /^\/(?:[\w.]+\/)?(?:p|reels?|tv)\/([\w-]+)\/?$/.exec(path)?.[1];
  const expectedPost = postId(target.pathname);
  await chrome.tabs.update(id, {url});
  const until = Date.now() + 45000;
  while (Date.now() < until) {
    const tab = await chrome.tabs.get(id);
    if (!tab.pendingUrl && tab.status === 'complete' && tab.url !== 'about:blank') {
      const actual = new URL(tab.url);
      if (actual.origin !== 'https://www.instagram.com' || /^\/(accounts|challenge|checkpoint)\//.test(actual.pathname)) {
        throw Error('Instagram yêu cầu đăng nhập hoặc xác minh trong profile Chrome.');
      }
      if (expectedPost ? postId(actual.pathname) === expectedPost :
        actual.pathname.replace(/\/$/,'').toLowerCase() === target.pathname.replace(/\/$/,'').toLowerCase()) return;
    }
    await sleep(250);
  }
  throw Error('Tab chưa tải được đúng URL.');
}

async function inject(tabId, func, ...args) {
  const [frame] = await chrome.scripting.executeScript({target:{tabId},func,args});
  return frame?.result;
}

async function readPost(tab, url, record) {
  await navigate(tab,url);
  const code = new URL(url).pathname.split('/').filter(Boolean).pop();
  let data = await inject(tab,readInstagramNativeMedia,null,code);
  if (!data?.media || typeof data.caption !== 'string') {
    const embedded = await fetchInstagramEmbed(url);
    if (!data?.media && !embedded?.media && embedded?.mediaId) {
      data = await inject(tab,readInstagramNativeMedia,embedded.mediaId,code);
    }
    data = {...(embedded || {}), ...(data || {})};
  }
  if (!data.media?.length || data.declaredMediaCount !== data.media.length || typeof data.caption !== 'string') {
    const dom = await inject(tab,readInstagram,'post',url,1,Date.now()+90000,null,null,data);
    if (!dom?.kind) throw Error(dom?.issue || 'Chưa đọc được bài');
    data = {media:dom.instagramMedia,caption:dom.body,declaredMediaCount:dom.expectedMediaCount,
      captionPartial:dom.captionPartial,mediaPartial:dom.mediaPartial};
  }
  record.expectedMedia = data.declaredMediaCount ?? null;
  record.caption = data.caption ?? '';
  record.captionPartial = Boolean(data.captionPartial) || typeof data.caption !== 'string';
  record.media = data.media ?? [];
  if (/^\/reel\//.test(new URL(url).pathname) && !record.media.some(item => item.kind === 'video')) {
    record.errors.push('Reel chưa có luồng video; ảnh bìa không đủ.');
  }
  if (record.captionPartial) record.errors.push('Chưa xác minh đủ caption');
  if (data.mediaPartial || !record.expectedMedia || record.expectedMedia !== record.media.length) {
    record.errors.push('Chưa xác minh đủ danh sách media');
  }
  record.complete = record.errors.length === 0;
}

$('form').onsubmit = async event => {
  event.preventDefault();
  const u = new URL($('profile').value);
  const match = /^\/([\w.]{1,30})\/?$/.exec(u.pathname);
  if (!['instagram.com','www.instagram.com'].includes(u.hostname) || !match || u.username || u.password) {
    $('status').textContent='Cần link profile Instagram.'; return;
  }
  const profile = 'https://www.instagram.com/'+match[1].toLowerCase()+'/';
  const limit = Number($('count').value);
  const run = crypto.randomUUID();
  const imported = savedScan?.profile === profile && limit <= savedScan.urls.length;
  const summary = {profile,requested:limit,urls:imported ? savedScan.urls.slice(0,limit) : [],posts:[],stopReason:null};
  let tab;
  let readingTab;
  stopping=false; $('start').disabled=true; $('stop').disabled=false; $('results').replaceChildren();
  completedBatch = undefined;
  $('mediaPreview').hidden = true;
  $('mediaPreview').open = false;
  $('previewImages').replaceChildren();
  $('docs').disabled = true;
  $('copy').disabled = true;
  $('docsLink').hidden = true;
  $('docsStatus').textContent = '';
  try {
    if (!imported) {
      $('status').textContent='Đang mở profile…';
      const [active] = await chrome.tabs.query({active:true,currentWindow:true});
      if (active?.url && active.url.split(/[?#]/)[0].replace(/\/$/,'').toLowerCase() === profile.slice(0,-1)) {
        readingTab = active.id;
      } else {
        tab = (await chrome.tabs.create({url:'about:blank',active:false})).id;
        await navigate(tab,profile);
        readingTab = tab;
      }
    }
    let checkpoint=null, lastGrowth=Date.now();
    while (!stopping && summary.urls.length<limit) {
      const result = await inject(readingTab,readInstagram,'profile-tick',profile,limit,Date.now()+15000,checkpoint,run,null);
      if (!result?.rows) throw Error(result?.issue || 'Không đọc được lưới bài');
      if (result.rows.length>summary.urls.length) lastGrowth=Date.now();
      checkpoint=result;
      summary.urls=result.rows.map(row=>row.url);
      const waiting = summary.urls.length && Date.now()-lastGrowth > 4000;
      $('status').textContent='Đã tìm '+summary.urls.length+'/'+limit+' bài.' +
        (waiting ? ' Đang cuộn và chờ Instagram tải thêm…' : '');
      if (!result.partial) break;
      if (result.stopReason || Date.now()-lastGrowth>90000) {
        summary.stopReason=result.stopReason || 'Instagram không tải thêm bài sau 90 giây. Đã giữ các bài tìm được.'; break;
      }
      await sleep(350);
    }
    if (!stopping && summary.urls.length && tab === undefined) {
      tab = (await chrome.tabs.create({url:'about:blank',active:false})).id;
    }
    for (const [i,url] of summary.urls.entries()) {
      if (stopping) break;
      const code = new URL(url).pathname.split('/').filter(Boolean).pop();
      const record={number:i+1,url,complete:false,caption:'',captionPartial:true,media:[],errors:[]};
      summary.posts.push(record);
      $('status').textContent='Đang đọc bài '+(i+1)+'/'+summary.urls.length;
      try {await readPost(tab,url,record);}
      catch(e){record.errors.push(e.message);}
      const line=document.createElement('li');
      line.textContent=code+' · '+(record.complete?'Đủ':'Chưa đủ')+' · '+record.media.length+' media · '+record.errors.join(' · ');
      $('results').append(line);
    }
    if (stopping) summary.stopReason='Người dùng dừng';
  } catch(e) {summary.stopReason=e.message;}
  finally {
    if (tab!==undefined) await chrome.tabs.remove(tab).catch(()=>{});
    const complete=summary.posts.filter(p=>p.complete).length;
    let message='Tìm '+summary.urls.length+'/'+limit+' bài · Đọc đủ '+complete+'/'+limit+'. '+(summary.stopReason || '');
    try {
      const count = await storeBatch(summary);
      message += count ? ' Kho IG Desk đã chuyển sang ' + count + ' bài của lượt này.' : ' Kho IG Desk giữ lượt quét trước.';
      if (count && !$('deskView').hidden) await openDesk();
    } catch (error) { message += ' Chưa cập nhật được kho IG Desk: ' + error.message; }
    if (summary.posts.length) {
      completedBatch = summary;
      $('previewPost').replaceChildren(...summary.posts.map((post,index) => {
        const option = document.createElement('option');
        option.value = String(index);
        option.textContent = 'Bài ' + post.number;
        return option;
      }));
      $('mediaPreview').hidden = false;
      $('docs').disabled = false;
      $('copy').disabled = false;
    }
    $('status').textContent=message; $('start').disabled=false; $('stop').disabled=true;
  }
};

const query = new URLSearchParams(location.search);
if (query.has('profile') && query.has('count')) {
  $('profile').value = query.get('profile');
  $('count').value = query.get('count');
  $('form').requestSubmit();
} else if (!savedScan) {
  chrome.tabs.query({active:true,currentWindow:true}).then(([active]) => {
    const profile = /^https:\/\/www\.instagram\.com\/[\w.]{1,30}\/?(?:[?#].*)?$/.exec(active?.url ?? '');
    if (profile) $('profile').value = active.url.split(/[?#]/)[0];
  }).catch(() => {});
}
