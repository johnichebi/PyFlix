export type SubtitleLanguage = {
  code: string;
  label: string;
};

export const SUBTITLE_LANGUAGES: SubtitleLanguage[] = [
  { code: 'en', label: 'English' },
  { code: 'es', label: 'Spanish' },
  { code: 'fr', label: 'French' },
  { code: 'pt', label: 'Portuguese' },
  { code: 'ar', label: 'Arabic' },
  { code: 'de', label: 'German' },
  { code: 'ja', label: 'Japanese' },
  { code: 'ru', label: 'Russian' }
];

export const SUBTITLE_DOWNLOAD_MIME_TYPE = 'text/x-srt';

const LANG_STORAGE_KEY = 'pyflix_web_subtitle_language_v1';
const NOTICE_STORAGE_KEY = 'pyflix_web_subtitle_notice_dismissed_v1';
const INCLUDE_STORAGE_KEY = 'pyflix_web_subtitle_include_v1';

export function isSubtitleNoticeDismissed(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return localStorage.getItem(NOTICE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function shouldIncludeSubtitle(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return localStorage.getItem(INCLUDE_STORAGE_KEY) !== '0';
  } catch {
    return true;
  }
}

export function dismissSubtitleNotice(includeSubtitle: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(NOTICE_STORAGE_KEY, '1');
    localStorage.setItem(INCLUDE_STORAGE_KEY, includeSubtitle ? '1' : '0');
  } catch {
    return;
  }
}

export function getStoredSubtitleLanguage(): string {
  if (typeof window === 'undefined') return 'en';
  try {
    const stored = localStorage.getItem(LANG_STORAGE_KEY);
    return stored && SUBTITLE_LANGUAGES.some((l) => l.code === stored) ? stored : 'en';
  } catch {
    return 'en';
  }
}

export function setStoredSubtitleLanguage(code: string): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(LANG_STORAGE_KEY, code);
  } catch {
    // storage unavailable; keep in-memory state only
  }
}

export function subtitleApiUrl(opts: {
  title: string;
  type: 'series' | 'movie';
  season?: number;
  episode?: number;
  year?: string | null;
  filename?: string | null;
  lang?: string;
}): string {
  const qs = new URLSearchParams();
  qs.set('title', opts.title);
  qs.set('type', opts.type);
  if (opts.season) qs.set('season', String(opts.season));
  if (opts.episode) qs.set('episode', String(opts.episode));
  if (opts.year && /^\d{4}$/.test(opts.year)) qs.set('year', opts.year);
  if (opts.filename) qs.set('filename', opts.filename);
  qs.set('lang', opts.lang || 'en');
  return `/api/subtitles?${qs.toString()}`;
}

function filenameFromDisposition(header: string | null): string | null {
  if (!header) return null;
  const star = header.match(/filename\*\s*=\s*(?:UTF-8'')?([^;]+)/i);
  if (star) {
    try {
      return decodeURIComponent(star[1].trim().replace(/^"|"$/g, ''));
    } catch {
      return star[1].trim().replace(/^"|"$/g, '');
    }
  }
  const plain = header.match(/filename\s*=\s*"([^"]+)"/i) || header.match(/filename\s*=\s*([^;]+)/i);
  return plain ? plain[1].trim() : null;
}

export type SubtitleDownloadResult =
  | { ok: true; filename: string }
  | { ok: false; error: string };

export async function downloadSubtitle(opts: {
  title: string;
  type: 'series' | 'movie';
  season?: number;
  episode?: number;
  year?: string | null;
  filename?: string | null;
  lang?: string;
}): Promise<SubtitleDownloadResult> {
  try {
    const res = await fetch(subtitleApiUrl(opts));
    if (!res.ok) {
      let message = `Subtitle lookup failed (HTTP ${res.status})`;
      try {
        const data = (await res.json()) as { error?: string };
        if (data?.error) message = data.error;
      } catch {
        // keep default message
      }
      return { ok: false, error: message };
    }

    const blob = new Blob([await res.blob()], {
      type: `${SUBTITLE_DOWNLOAD_MIME_TYPE};charset=utf-8`
    });
    const fallbackName = opts.filename
      ? opts.filename.replace(/\.(mp4|mkv|webm|m4v|mov)$/i, '') + `.${opts.lang || 'en'}.srt`
      : `subtitle.${opts.lang || 'en'}.srt`;
    const filename = filenameFromDisposition(res.headers.get('content-disposition')) || fallbackName;

    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
    return { ok: true, filename };
  } catch {
    return { ok: false, error: 'Could not reach the subtitle service. Try again.' };
  }
}
