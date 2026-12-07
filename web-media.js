export async function loadWebMedia(media) {
  const items = [];
  let total = 0;
  for (const item of media) {
    const url = new URL(item.url);
    if (url.protocol !== 'https:' || url.username || url.password || url.port ||
        !/(?:^|\.)(?:cdninstagram\.com|fbcdn\.net)$/.test(url.hostname)) throw Error('Link media không hợp lệ.');
    const position = items.length + 1;
    let response;
    try {
      response = await fetch(url, {credentials:'omit',redirect:'follow',signal:AbortSignal.timeout(30000)});
    } catch (error) {
      throw Error('Media '+position+' · '+url.hostname+' · '+
        (error.name === 'TimeoutError' ? 'CDN không phản hồi trong 30 giây.' : 'Chrome không kết nối được CDN.'));
    }
    const finalUrl = new URL(response.url || url.href);
    if (finalUrl.protocol !== 'https:' || finalUrl.port || finalUrl.username || finalUrl.password ||
        !/(?:^|\.)(?:cdninstagram\.com|fbcdn\.net)$/.test(finalUrl.hostname)) {
      await response.body?.cancel();
      throw Error('Media '+position+' chuyển hướng ra ngoài CDN Instagram.');
    }
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      const expired = [401,403,404,410].includes(response.status) ? ' Quét lại bài nguồn để lấy link mới.' : '';
      throw Error('Media '+position+' · '+finalUrl.hostname+' · HTTP '+response.status+'.'+expired);
    }
    let mime = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
    const extensions = {'image/jpeg':'jpg','image/png':'png','image/webp':'webp','video/mp4':'mp4'};
    const genericVideo = item.kind === 'video' && (!mime || mime === 'application/octet-stream');
    if (!genericVideo && (!extensions[mime] || !mime.startsWith(item.kind+'/'))) {
      await response.body.cancel();
      throw Error('Định dạng media chưa hỗ trợ.');
    }
    const reader = response.body.getReader();
    const chunks = [];
    try {
      for (;;) {
        const {done,value} = await reader.read();
        if (done) break;
        total += value.length;
        if (total > 24 * 1024 * 1024) throw Error('Lô vượt 24 MB cho lần chuẩn bị trong Chrome.');
        chunks.push(value);
      }
    } finally { await reader.cancel(); }
    if (genericVideo) {
      const header = new Uint8Array(await new Blob(chunks).slice(0,12).arrayBuffer());
      if (header.length < 12 || String.fromCharCode(...header.slice(4,8)) !== 'ftyp') {
        throw Error('Nguồn video không trả về MP4.');
      }
      mime = 'video/mp4';
    }
    const blob = new Blob(chunks, {type:mime});
    if (!blob.size) throw Error('Media rỗng.');
    const base64 = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(',')[1]);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
    items.push({base64,mime,name:String(items.length+1).padStart(2,'0')+'.'+extensions[mime]});
  }
  return items;
}
