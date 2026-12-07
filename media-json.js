export function buildMediaPackage(post) {
  return {
    schema: 'ig-reader.media/1',
    sourceUrl: post.url,
    items: post.media.map(({kind, url, width, height}, index) => ({position:index + 1, kind, url, ...(Number.isSafeInteger(width) && width > 0 && Number.isSafeInteger(height) && height > 0 ? {width,height} : {})})),
  };
}

export function readMediaPackage(value) {
  if (value?.schema !== 'ig-reader.media/1' || !Array.isArray(value.items)) {
    throw Error('Media JSON không đúng định dạng.');
  }
  return value.items.map((item, index) => {
    const url = new URL(item.url);
    if (item.position !== index + 1 || !['image','video'].includes(item.kind) ||
        url.protocol !== 'https:' || url.username || url.password || url.port ||
        !/(?:^|\.)(?:cdninstagram\.com|fbcdn\.net)$/.test(url.hostname)) {
      throw Error('Media không hợp lệ ở vị trí ' + (index + 1) + '.');
    }
    return item;
  });
}
