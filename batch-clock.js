export function makeSchedule(drafts, first, minutes, seconds, random = Math.random) {
  if (!Number.isFinite(first) || !Number.isInteger(minutes) || minutes < 1 ||
      !Number.isInteger(seconds) || seconds < 0 || seconds >= minutes * 60) {
    throw Error('Chọn giờ bắt đầu, khoảng cách tối thiểu 1 phút và sai số nhỏ hơn khoảng cách.');
  }
  let when = first;
  return drafts.map((draft,index) => {
    if (index) when += (minutes * 60 + Math.floor(random() * (2 * seconds + 1)) - seconds) * 1000;
    return {draft,when};
  });
}
