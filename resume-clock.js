// Scheduling only. Does not inspect or change the browser publishing script.
export function reflowPending(items, settings, now, lastConfirmed = 0, random = Math.random) {
  const minutes = Number(settings?.interval), jitter = Number(settings?.jitter);
  if (!Number.isInteger(minutes) || minutes < 1 || !Number.isInteger(jitter) || jitter < 0 || jitter >= minutes*60) {
    throw Error('Khoảng cách phải ít nhất 1 phút; sai số phải nhỏ hơn khoảng cách.');
  }
  const min = (minutes*60-jitter)*1000, max = (minutes*60+jitter)*1000;
  // Save each sampled gap so repeated resumes do not randomize the same item again.
  const originalTimes = items.map(item=>item.when);
  let previous = lastConfirmed;
  for (let i=0;i<items.length;i++) {
    const item=items[i];
    if (item.state === 'Đã chia sẻ' || !item.draft?.complete || !item.draft.media?.length) continue;
    let gap=item.gapMs;
    if (!Number.isFinite(gap) || gap<min || gap>max) {
      const savedGap=i ? originalTimes[i]-originalTimes[i-1] : NaN;
      gap=Number.isFinite(savedGap) && savedGap>=min && savedGap<=max ? savedGap
        : (minutes*60 + Math.floor(random()*(2*jitter+1))-jitter)*1000;
    }
    item.gapMs=gap;
    item.when=Math.max(Number.isFinite(item.when)?item.when:now,now,previous ? previous+gap : now);
    previous=item.when;
  }
}
