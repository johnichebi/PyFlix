export function triggerUrlDownload(url: string, filename?: string | null): void {
  if (typeof document === 'undefined') return;
  const a = document.createElement('a');
  a.href = url;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.referrerPolicy = 'no-referrer';
  a.download = filename || '';
  document.body.appendChild(a);
  a.click();
  a.remove();
}
