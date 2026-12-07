export async function copyResult({plain, html}) {
  if (html && typeof ClipboardItem === 'function' && navigator.clipboard?.write) {
    try {
      await navigator.clipboard.write([new ClipboardItem({
        'text/html': new Blob([html], {type:'text/html'}),
        'text/plain': new Blob([plain], {type:'text/plain'}),
      })]);
      return 'rich';
    } catch {
      // Some Chrome profiles accept plain text only.
    }
  }
  try {
    await navigator.clipboard.writeText(plain);
    return 'plain';
  } catch {
    const field = document.createElement('textarea');
    field.value = plain;
    field.setAttribute('aria-label', 'Nội dung đã quét');
    field.style.width = '100%';
    field.rows = 8;
    document.body.prepend(field);
    field.focus();
    field.select();
    try {
      if (document.execCommand('copy')) {
        field.remove();
        return 'plain';
      }
    } catch {}
    return 'selected';
  }
}
