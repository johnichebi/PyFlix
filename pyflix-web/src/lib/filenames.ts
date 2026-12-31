const MAX_BASE_LENGTH = 120;

export function sanitizeBase(raw: string, fallback = 'PyFlix Video'): string {
  const cleaned = (raw || '')
    .replace(/[^a-zA-Z0-9._ -]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s_-]+|[.\s_-]+$/g, '')
    .slice(0, MAX_BASE_LENGTH)
    .replace(/[.\s_-]+$/g, '')
    .trim();
  return cleaned || fallback;
}

export function cleanTitleForSearch(raw: string): string {
  return (raw || '')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\s*Episode\s*\d+.*$/i, '')
    .replace(/\s+S\d{1,2}E\d{1,3}.*$/i, '')
    .replace(/[_\s]+(?:360p|480p|540p|720p|1080p|1440p|2160p|4k).*$/i, '')
    .replace(/_+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function buildVideoFilename(opts: {
  title: string;
  season?: number | null;
  episode?: number | null;
  year?: string | null;
  quality?: string | null;
  codec?: string | null;
  extension?: string | null;
}): string {
  const title = sanitizeBase(cleanTitleForSearch(opts.title) || opts.title, 'PyFlix Video');
  const parts: string[] = [title];

  if (opts.season && opts.episode) {
    parts.push(`S${pad2(opts.season)}E${pad2(opts.episode)}`);
  } else if (opts.year && /^\d{4}$/.test(opts.year)) {
    parts.push(opts.year);
  }

  const quality = opts.quality ? sanitizeBase(opts.quality, '') : '';
  if (quality && quality.toLowerCase() !== 'unknown') parts.push(quality);

  const codec = opts.codec ? sanitizeBase(opts.codec, '') : '';
  if (codec && codec.toLowerCase() !== 'unknown') parts.push(codec.toUpperCase());

  const rawExt = (opts.extension || 'mp4').replace(/^\./, '').toLowerCase();
  const ext = /^(mp4|mkv|webm|m4v|mov)$/.test(rawExt) ? rawExt : 'mp4';
  return `${sanitizeBase(parts.join(' '), 'PyFlix Video')}.${ext}`;
}

export function buildSubtitleFilename(videoFilename: string, lang: string): string {
  const stem = (videoFilename || '')
    .replace(/\.(mp4|mkv|webm|m4v|mov|srt|vtt)$/i, '');
  const base = sanitizeBase(stem, 'PyFlix Video');
  const tag = (lang || 'en').toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'en';
  return `${base}.${tag}.srt`;
}
