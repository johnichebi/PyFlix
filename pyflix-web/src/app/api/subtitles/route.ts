import { NextRequest, NextResponse } from 'next/server';
import {
  buildSubtitleFilename,
  buildVideoFilename,
  cleanTitleForSearch
} from '@/lib/filenames';
import { SUBTITLE_DOWNLOAD_MIME_TYPE, SUBTITLE_LANGUAGES } from '@/lib/subtitles';

const CINEMETA = 'https://v3-cinemeta.strem.io';
const STREMIO_OS = 'https://opensubtitles-v3.strem.io';
const OS_API = 'https://api.opensubtitles.com/api/v1';
const USER_AGENT = 'PyFlix/2.0';

type MediaType = 'series' | 'movie';

type CinemetaMeta = {
  id?: string;
  name?: string;
  year?: string | number;
  releaseInfo?: string;
  type?: string;
};

type StremioSubtitle = {
  id?: string;
  url?: string;
  lang?: string;
  SubEncoding?: string;
  subtitleFileName?: string;
  movieReleaseName?: string;
  releaseGroup?: string;
  season?: number;
  episode?: number;
  fpsMilli?: number;
};

type LangInfo = {
  key: string;
  api: string;
  aliases: string[];
};

const LANG_CONFIG: Record<string, Omit<LangInfo, 'key'>> = {
  en: { api: 'en', aliases: ['eng', 'en'] },
  es: { api: 'es', aliases: ['spa', 'es'] },
  fr: { api: 'fr', aliases: ['fre', 'fra', 'fr'] },
  pt: { api: 'pt', aliases: ['por', 'pob', 'pt', 'pb'] },
  ar: { api: 'ar', aliases: ['ara', 'ar'] },
  de: { api: 'de', aliases: ['ger', 'deu', 'de'] },
  ja: { api: 'ja', aliases: ['jpn', 'ja'] },
  it: { api: 'it', aliases: ['ita', 'it'] },
  ru: { api: 'ru', aliases: ['rus', 'ru'] },
  zh: { api: 'zh', aliases: ['zho', 'chi', 'zht', 'zh'] },
  ko: { api: 'ko', aliases: ['kor', 'ko'] },
  nl: { api: 'nl', aliases: ['dut', 'nld', 'nl'] },
  pl: { api: 'pl', aliases: ['pol', 'pl'] },
  tr: { api: 'tr', aliases: ['tur', 'tr'] }
};

function getLangInfo(input: string): LangInfo {
  const raw = (input || 'en').toLowerCase().trim();
  const two = raw.slice(0, 2);
  const hit = LANG_CONFIG[two];
  if (hit) return { key: two, ...hit };
  const key = raw.replace(/[^a-z0-9-]/g, '') || 'en';
  return { key, api: key, aliases: [raw, two].filter(Boolean) };
}

function normalizeTitle(value: string): string {
  return (value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function scoreTitleMatch(candidate: string, target: string): number {
  const a = normalizeTitle(candidate);
  const b = normalizeTitle(target);
  if (!a || !b) return 0;
  if (a === b) return 10;
  if (a.includes(b) || b.includes(a)) return 6;

  const aTokens = new Set(a.split(' ').filter((t) => t.length > 2));
  const bTokens = new Set(b.split(' ').filter((t) => t.length > 2));
  if (!aTokens.size || !bTokens.size) return 0;
  let common = 0;
  for (const token of aTokens) {
    if (bTokens.has(token)) common++;
  }
  const ratio = common / Math.max(aTokens.size, bTokens.size);
  return ratio >= 0.5 ? Math.round(ratio * 6) : 0;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = 12000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function searchCinemeta(query: string, type: MediaType): Promise<CinemetaMeta[]> {
  try {
    const res = await fetch(
      `${CINEMETA}/catalog/${type}/top/search=${encodeURIComponent(query)}.json`,
      {
        headers: { 'User-Agent': USER_AGENT },
        next: { revalidate: 1800 }
      }
    );
    if (!res.ok) return [];
    const data = (await res.json()) as { metas?: CinemetaMeta[] };
    return Array.isArray(data.metas) ? data.metas : [];
  } catch {
    return [];
  }
}

async function resolveImdbId(
  title: string,
  type: MediaType,
  year: string | null
): Promise<string | null> {
  const cleaned = cleanTitleForSearch(title) || title.trim();
  const queries = Array.from(new Set([cleaned, title.trim()].filter(Boolean)));
  let best: { id: string; score: number } | null = null;

  for (const query of queries) {
    const metas = await searchCinemeta(query, type);
    for (const meta of metas) {
      if (!meta.id || !/^tt\d+$/.test(meta.id) || !meta.name) continue;
      const titleScore = scoreTitleMatch(meta.name, cleaned);
      if (titleScore === 0) continue;

      let score = titleScore;
      if (meta.type === type) score += 1;
      const metaYear = String(meta.releaseInfo || meta.year || '').match(/\d{4}/)?.[0] || null;
      if (year && metaYear) {
        score += metaYear === year ? 4 : -Math.min(3, Math.abs(Number(metaYear) - Number(year)));
      }
      if (!best || score > best.score) best = { id: meta.id, score };
    }
    if (best && best.score >= 13) break;
  }

  return best?.id || null;
}

function isAllowedSubtitleHost(url: URL): boolean {
  if (url.protocol !== 'https:') return false;
  const host = url.hostname.toLowerCase();
  return ['strem.io', 'opensubtitles.com', 'opensubtitles.org'].some(
    (suffix) => host === suffix || host.endsWith(`.${suffix}`)
  );
}

async function fetchSubtitleText(rawUrl: string): Promise<string | null> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  if (!isAllowedSubtitleHost(parsed)) return null;

  try {
    const res = await fetchWithTimeout(parsed.toString(), {
      headers: { 'User-Agent': USER_AGENT, Accept: 'text/plain, */*' },
      redirect: 'follow'
    });
    if (!res.ok) return null;
    const text = (await res.text()).replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
    if (!text || text.length > 2 * 1024 * 1024) return null;
    if (!text.includes('-->')) return null;
    return text;
  } catch {
    return null;
  }
}

function scoreSubtitle(
  sub: StremioSubtitle,
  title: string,
  season: number | null,
  episode: number | null
): number {
  let score = 0;
  const raw = `${sub.subtitleFileName || ''} ${sub.movieReleaseName || ''}`.toLowerCase();
  const tokens = normalizeTitle(title).split(' ').filter((t) => t.length > 2);
  score += tokens.filter((t) => raw.includes(t)).length;

  if (season && episode) {
    if (sub.season === season && sub.episode === episode) score += 5;
    const code = `s0*${season}e0*${episode}\\b`;
    if (new RegExp(code, 'i').test(raw)) score += 3;
  }
  if (sub.subtitleFileName && /\.srt$/i.test(sub.subtitleFileName)) score += 1;
  if ((sub.SubEncoding || '').toUpperCase() === 'UTF-8') score += 1;
  if (/docker|machine|auto[- ]?translat|\bai\b/i.test(raw)) score -= 2;
  return score;
}

async function fromStremioOpenSubtitles(opts: {
  imdb: string;
  type: MediaType;
  season: number | null;
  episode: number | null;
  title: string;
  lang: LangInfo;
}): Promise<string | null> {
  const url =
    opts.type === 'series'
      ? `${STREMIO_OS}/subtitles/series/${encodeURIComponent(opts.imdb)}:${opts.season}:${opts.episode}.json`
      : `${STREMIO_OS}/subtitles/movie/${encodeURIComponent(opts.imdb)}.json`;

  let entries: StremioSubtitle[];
  try {
    const res = await fetchWithTimeout(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      cache: 'no-store'
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { subtitles?: StremioSubtitle[] };
    entries = Array.isArray(data.subtitles) ? data.subtitles : [];
  } catch {
    return null;
  }

  const matchesLanguage = (langValue?: string) => {
    const normalized = (langValue || '').toLowerCase();
    if (!normalized) return false;
    return opts.lang.aliases.some(
      (alias) =>
        normalized === alias ||
        normalized.startsWith(`${alias}_`) ||
        normalized.startsWith(`${alias}-`)
    );
  };

  const candidates = entries
    .filter((sub) => sub.url && matchesLanguage(sub.lang))
    .map((sub, index) => ({
      sub,
      index,
      score: scoreSubtitle(sub, opts.title, opts.season, opts.episode)
    }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, 4);

  for (const candidate of candidates) {
    const text = await fetchSubtitleText(candidate.sub.url!);
    if (text) return text;
  }
  return null;
}

type OpenSubtitlesSearchItem = {
  attributes?: {
    download_count?: number;
    release?: string;
    files?: { file_id?: number }[];
  };
};

async function fromOpenSubtitlesApi(opts: {
  apiKey: string;
  imdb: string | null;
  title: string;
  type: MediaType;
  season: number | null;
  episode: number | null;
  lang: LangInfo;
}): Promise<string | null> {
  const params = new URLSearchParams({ languages: opts.lang.api });
  if (opts.imdb) {
    params.set('parent_imdb_id', opts.imdb.replace(/^tt/i, ''));
  } else {
    params.set('query', cleanTitleForSearch(opts.title) || opts.title);
  }
  if (opts.type === 'series' && opts.season && opts.episode) {
    params.set('season_number', String(opts.season));
    params.set('episode_number', String(opts.episode));
  }

  const headers = {
    'Api-Key': opts.apiKey,
    'User-Agent': USER_AGENT,
    'Content-Type': 'application/json'
  };

  try {
    const searchRes = await fetchWithTimeout(`${OS_API}/subtitles?${params.toString()}`, {
      headers,
      cache: 'no-store'
    });
    if (!searchRes.ok) return null;
    const payload = (await searchRes.json()) as { data?: OpenSubtitlesSearchItem[] };
    const results = Array.isArray(payload.data) ? payload.data : [];
    const best = [...results]
      .sort(
        (a, b) =>
          (b.attributes?.download_count || 0) - (a.attributes?.download_count || 0)
      )
      .find((item) => item.attributes?.files?.[0]?.file_id);
    const fileId = best?.attributes?.files?.[0]?.file_id;
    if (!fileId) return null;

    const downloadRes = await fetchWithTimeout(`${OS_API}/download`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ file_id: fileId }),
      cache: 'no-store'
    });
    if (!downloadRes.ok) return null;
    const link = ((await downloadRes.json()) as { link?: string }).link;
    if (!link) return null;
    return await fetchSubtitleText(link);
  } catch {
    return null;
  }
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const title = searchParams.get('title')?.trim() || '';
  const type: MediaType = searchParams.get('type') === 'movie' ? 'movie' : 'series';
  const rawLang = searchParams.get('lang')?.trim() || 'en';
  const lang = getLangInfo(rawLang);
  const yearParam = searchParams.get('year')?.trim() || '';
  const year = /^\d{4}$/.test(yearParam) ? yearParam : null;

  if (!title) {
    return NextResponse.json({ error: 'Missing title' }, { status: 400 });
  }

  const season =
    type === 'series' ? Math.max(1, Number(searchParams.get('season') || '1') || 1) : null;
  const episode =
    type === 'series' ? Math.max(1, Number(searchParams.get('episode') || '1') || 1) : null;

  let imdb = searchParams.get('imdb')?.trim() || '';
  if (!/^tt\d+$/.test(imdb)) {
    imdb = (await resolveImdbId(title, type, year)) || '';
  }
  const imdbId = /^tt\d+$/.test(imdb) ? imdb : null;

  let srt: string | null = null;
  let provider = '';

  const apiKey = process.env.OPENSUBTITLES_API_KEY || '';
  if (apiKey) {
    srt = await fromOpenSubtitlesApi({
      apiKey,
      imdb: imdbId,
      title,
      type,
      season,
      episode,
      lang
    });
    if (srt) provider = 'OpenSubtitles';
  }

  if (!srt && imdbId) {
    srt = await fromStremioOpenSubtitles({
      imdb: imdbId,
      type,
      season,
      episode,
      title,
      lang
    });
    if (srt) provider = 'Stremio OpenSubtitles';
  }

  if (!srt) {
    const label =
      SUBTITLE_LANGUAGES.find((l) => l.code === lang.key)?.label || lang.key.toUpperCase();
    const suffix = type === 'series' ? ` (S${season}E${episode})` : '';
    return NextResponse.json(
      {
        error: !imdbId
          ? `Could not match "${title}" to an IMDb title, so no subtitles were found.`
          : `No ${label} subtitles found for "${title}"${suffix}.`
      },
      { status: 404 }
    );
  }

  const sourceFilename =
    searchParams.get('filename')?.trim() ||
    buildVideoFilename({
      title,
      season,
      episode,
      year,
      quality: searchParams.get('quality')
    });
  const subtitleFilename = buildSubtitleFilename(sourceFilename, lang.key);

  const headers = new Headers();
  headers.set('Content-Type', `${SUBTITLE_DOWNLOAD_MIME_TYPE}; charset=utf-8`);
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Content-Disposition', `attachment; filename="${subtitleFilename}"`);
  headers.set('Cache-Control', 'no-store');
  headers.set('X-Subtitle-Provider', provider);

  return new NextResponse(srt, { status: 200, headers });
}
