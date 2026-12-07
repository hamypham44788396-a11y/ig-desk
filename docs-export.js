import {buildMediaPackage} from './media-json.js';

function researchLines(posts) {
  const lines = [];
  const line = (text, heading) => lines.push({text, heading});
  line('Phần 1 – Bài viết', true);
  for (const post of posts) {
    line('Bài ' + post.number, true);
    line('Mã nguồn: ' + post.url);
    line('Trạng thái caption: ' + (post.caption?.trim() ? 'present' : post.captionPartial ? 'unreadable' : 'no_caption'));
    line('Kiểm tra caption: ' + JSON.stringify({partial:post.captionPartial, evidence:'instagram-reader'}));
    line('Nội dung bài:');
    line(post.caption || '');
    for (const item of post.media) {
      if (item.kind === 'image') lines.push({text:'', image:item.url});
      else line('Video: ' + item.url);
    }
  }
  line('Phần 2 – Bình luận', true);
  for (const post of posts) line('Bình luận bài ' + post.number, true);
  line('Mục lục bài gốc', true);
  for (const post of posts) {
    lines.push({text:'Nguồn bài '+post.number, link:post.url});
    if (post.media.length) line('Media JSON bài '+post.number+': '+JSON.stringify(buildMediaPackage(post)));
    if (post.errors.length) line('Bài '+post.number+' · '+post.errors.join(' · '));
  }
  return lines;
}

export function buildClipboardContent(posts) {
  const lines = researchLines(posts);
  const escape = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;').replaceAll('"', '&quot;');
  const html = lines.map(({text, heading, link, image}) => {
    if (image) return '<p><img src="' + escape(image) + '" width="380" alt=""></p>';
    if (heading) return '<h1>' + escape(text) + '</h1>';
    if (link) return '<p><a href="' + escape(link) + '">' + escape(text) + '</a></p>';
    return '<p>' + escape(text).replaceAll('\n', '<br>') + '</p>';
  }).join('');
  const plain = lines.filter(entry => !entry.image).map(({text, link}) =>
    link ? text + ' — ' + link : text).join('\n');
  return {html, plain};
}

export function buildDocsRequests(posts) {
  const lines = researchLines(posts);
  const styles = [];
  const images = [];
  let text = '';
  for (const entry of lines) {
    const startIndex = text.length + 1;
    text += entry.text + '\n';
    const range = {startIndex,endIndex:startIndex+entry.text.length};
    if (entry.heading) styles.push({updateParagraphStyle:{range,
      paragraphStyle:{namedStyleType:'HEADING_1'},fields:'namedStyleType'}});
    if (entry.link) styles.push({updateTextStyle:{range,textStyle:{link:{url:entry.link}},fields:'link'}});
    if (entry.image) images.push({insertInlineImage:{location:{index:startIndex},uri:entry.image,
      objectSize:{width:{magnitude:280,unit:'PT'}}}});
  }
  return [{insertText:{location:{index:1},text}},...styles,...images.reverse()];
}

export async function exportGoogleDocs(profile, posts) {
  if (!chrome.runtime.getManifest().oauth2?.client_id) throw Error('Cần cấu hình Google OAuth cho extension. Xem README.');
  const auth = await chrome.identity.getAuthToken({interactive:true});
  const token = typeof auth === 'string' ? auth : auth.token;
  if (!token) throw Error('Google chưa cấp quyền xuất Docs.');
  async function request(url, body) {
    let response;
    try {
      response = await fetch(url,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
        body:JSON.stringify(body),signal:AbortSignal.timeout(120000)});
    } catch (error) {
      throw Error('Google Docs API · '+(error.name === 'TimeoutError' ? 'hết thời gian chờ.' : 'không kết nối được docs.googleapis.com.'));
    }
    if (!response.ok) throw Error('Google HTTP '+response.status+' · '+(await response.json().catch(()=>null))?.error?.message);
    return response.json();
  }
  const title = 'Post Research Instagram · '+new URL(profile).pathname.split('/').filter(Boolean)[0];
  const doc = await request('https://docs.googleapis.com/v1/documents',{title});
  const url = 'https://docs.google.com/document/d/'+doc.documentId+'/edit';
  try {
    await request('https://docs.googleapis.com/v1/documents/'+doc.documentId+':batchUpdate',{requests:buildDocsRequests(posts)});
  } catch (error) {
    throw Error(error.message+' · Docs đã tạo: '+url);
  }
  return url;
}
