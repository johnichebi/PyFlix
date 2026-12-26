import { NextRequest, NextResponse } from 'next/server';
import type { AnimeDetail, EpisodeItem, MediaItem } from '@/lib/types';

const ANILIST = 'https://graphql.anilist.co';

type AniListMedia = {
  id: number;
  format?: string;
  status?: string;
  episodes?: number | null;
  seasonYear?: number | null;
  startDate?: { year?: number | null } | null;
  averageScore?: number | null;
  description?: string | null;
  bannerImage?: string | null;
  genres?: string[];
  nextAiringEpisode?: { episode: number } | null;
  streamingEpisodes?: { title?: string; thumbnail?: string }[];
  title?: { english?: string | null; romaji?: string | null };
  coverImage?: { extraLarge?: string | null; large?: string | null };
};

function cleanDesc(text?: string | null): string {
  return (text || '').replace(/<[^>]+>/g, '').trim();
}

function mapAnime(m: AniListMedia): MediaItem {
  const yearNum = m.seasonYear || m.startDate?.year || null;
  return {
    id: String(m.id),
    kind: 'anime',
    title: m.title?.english || m.title?.romaji || 'Untitled',
    year: yearNum ? String(yearNum) : (m.status === 'NOT_YET_RELEASED' ? 'TBA' : null),
    rating: m.averageScore ? (m.averageScore / 10).toFixed(1) : null,
    posterUrl: m.coverImage?.extraLarge || m.coverImage?.large || null,
    overview: cleanDesc(m.description),
    format: m.format || 'ANIME',
    episodes: m.episodes ?? null
  };
}

function buildEpisodes(m: AniListMedia): EpisodeItem[] {
  const streaming = Array.isArray(m.streamingEpisodes) ? m.streamingEpisodes : [];
  const aired = m.nextAiringEpisode?.episode
    ? Math.max(0, m.nextAiringEpisode.episode - 1)
    : m.episodes || streaming.length || 1;
  const total = Math.max(1, Math.min(200, aired));

  const titled = new Map<number, { title?: string; thumbnail?: string }>();
  for (const se of streaming) {
    const match = String(se.title || '').match(/episode\s*(\d+)/i);
    if (match) {
      const n = Number(match[1]);
      if (!titled.has(n)) titled.set(n, se);
    }
  }

  return Array.from({ length: total }, (_, idx) => {
    const num = idx + 1;
    const hit = titled.get(num);
    return {
      number: num,
      title: hit?.title || `Episode ${num}`,
      thumbnail: hit?.thumbnail || null
    };
  });
}

async function enrichFromKitsu(item: MediaItem): Promise<MediaItem> {
  if (item.year && item.year !== 'TBA' && item.rating) return item;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(
      `https://kitsu.io/api/edge/anime?filter[text]=${encodeURIComponent(item.title)}&page[limit]=3`,
      { signal: controller.signal, next: { revalidate: 3600 } }
    ).finally(() => clearTimeout(timer));
    if (!res.ok) return item;
    const payload = (await res.json()) as {
      data?: { attributes?: { canonicalTitle?: string; startDate?: string; averageRating?: string } }[];
    };
    const candidates = payload.data || [];
    const targetLower = item.title.toLowerCase();
    const best =
      candidates.find((c) => (c.attributes?.canonicalTitle || '').toLowerCase() === targetLower) ||
      candidates[0];
    const attrs = best?.attributes;
    if (!attrs) return item;

    const yearMatch = String(attrs.startDate || '').match(/\d{4}/);
    const kitsuRating = attrs.averageRating ? Number(attrs.averageRating) : NaN;
    return {
      ...item,
      year: (!item.year || item.year === 'TBA') && yearMatch ? yearMatch[0] : item.year,
      rating: !item.rating && Number.isFinite(kitsuRating) && kitsuRating > 0 ? (kitsuRating / 10).toFixed(1) : item.rating
    };
  } catch {
    return item;
  }
}

async function queryAniList<T>(query: string, variables?: Record<string, unknown>): Promise<T> {
  const res = await fetch(ANILIST, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'User-Agent': 'PyFlix/2.0'
    },
    body: JSON.stringify({ query, variables }),
    next: { revalidate: 1800 }
  });
  if (!res.ok) throw new Error(`AniList HTTP ${res.status}`);
  const payload = (await res.json()) as { data?: T };
  if (!payload.data) throw new Error('Empty AniList response');
  return payload.data;
}

type KitsuAnime = {
  id: string;
  attributes?: {
    canonicalTitle?: string;
    titles?: { en?: string; en_jp?: string };
    startDate?: string;
    averageRating?: string;
    synopsis?: string;
    subtype?: string;
    episodeCount?: number | null;
    status?: string;
    posterImage?: { large?: string; medium?: string; original?: string };
  };
};

function mapKitsu(k: KitsuAnime): MediaItem {
  const a = k.attributes || {};
  const yearMatch = String(a.startDate || '').match(/\d{4}/);
  const ratingNum = a.averageRating ? Number(a.averageRating) : NaN;
  return {
    id: `kitsu-${k.id}`,
    kind: 'anime',
    title: a.titles?.en || a.canonicalTitle || a.titles?.en_jp || 'Untitled',
    year: yearMatch ? yearMatch[0] : null,
    rating: Number.isFinite(ratingNum) && ratingNum > 0 ? (ratingNum / 10).toFixed(1) : null,
    posterUrl: a.posterImage?.large || a.posterImage?.original || a.posterImage?.medium || null,
    overview: (a.synopsis || '').trim(),
    format: (a.subtype || 'TV').toUpperCase(),
    episodes: a.episodeCount ?? null
  };
}

async function fetchKitsuList(opts: {
  q?: string;
  genre?: string;
  tag?: string;
  format?: string;
  sort?: string;
  limit: number;
}): Promise<MediaItem[]> {
  const params = new URLSearchParams();
  params.set('page[limit]', String(Math.min(20, opts.limit)));
  if (opts.q) {
    params.set('filter[text]', opts.q);
  } else if (opts.genre || opts.tag) {
    params.set('filter[categories]', (opts.genre || opts.tag || '').toLowerCase().replace(/\s+/g, '-'));
  }
  if (opts.format === 'MOVIE') {
    params.set('filter[subtype]', 'movie');
  } else if (opts.format === 'TV') {
    params.set('filter[subtype]', 'TV');
  }
  if (!opts.q) {
    if (opts.sort === 'SCORE_DESC') params.set('sort', '-averageRating');
    else if (opts.sort === 'TRENDING_DESC') params.set('sort', 'popularityRank');
    else params.set('sort', '-userCount');
  }
  const res = await fetch(`https://kitsu.io/api/edge/anime?${params.toString()}`, {
    headers: { Accept: 'application/vnd.api+json', 'User-Agent': 'PyFlix/2.0' },
    next: { revalidate: 1800 }
  });
  if (!res.ok) return [];
  const json = (await res.json()) as { data?: KitsuAnime[] };
  return (json.data || []).map(mapKitsu).filter((x) => x.posterUrl);
}

async function fetchKitsuDetail(kitsuId: string): Promise<AnimeDetail | null> {
  const res = await fetch(`https://kitsu.io/api/edge/anime/${encodeURIComponent(kitsuId)}`, {
    headers: { Accept: 'application/vnd.api+json', 'User-Agent': 'PyFlix/2.0' },
    next: { revalidate: 3600 }
  });
  if (!res.ok) return null;
  const json = (await res.json()) as { data?: KitsuAnime };
  if (!json.data) return null;
  const base = mapKitsu(json.data);
  const count = Math.max(1, Math.min(200, base.episodes || 12));
  return {
    ...base,
    status: json.data.attributes?.status || null,
    bannerUrl: null,
    genres: [],
    episodeList: Array.from({ length: count }, (_, i) => ({
      number: i + 1,
      title: `Episode ${i + 1}`,
      thumbnail: null
    }))
  };
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const id = searchParams.get('id')?.trim();
  const q = searchParams.get('q')?.trim();
  const genre = searchParams.get('genre')?.trim();
  const tag = searchParams.get('tag')?.trim();
  const format = searchParams.get('format')?.trim();
  const sortParam = searchParams.get('sort')?.trim();
  const perPage = Math.min(50, Math.max(8, Number(searchParams.get('limit') || '24') || 24));
  const allowedSorts = new Set(['POPULARITY_DESC', 'SCORE_DESC', 'TRENDING_DESC']);
  const sort = sortParam && allowedSorts.has(sortParam) ? sortParam : 'POPULARITY_DESC';

  try {
    if (id) {
      if (id.startsWith('kitsu-')) {
        const detail = await fetchKitsuDetail(id.slice('kitsu-'.length));
        if (!detail) return NextResponse.json({ error: 'Not found' }, { status: 404 });
        return NextResponse.json({ item: detail });
      }
      const data = await queryAniList<{ Media?: AniListMedia }>(
        `query ($id: Int) {
          Media(id: $id, type: ANIME) {
            id format status episodes seasonYear startDate { year } averageScore description(asHtml: false)
            bannerImage genres
            nextAiringEpisode { episode }
            streamingEpisodes { title thumbnail }
            title { english romaji }
            coverImage { extraLarge large }
          }
        }`,
        { id: Number(id) }
      );
      if (!data.Media) return NextResponse.json({ error: 'Not found' }, { status: 404 });
      const base = await enrichFromKitsu(mapAnime(data.Media));
      const detail: AnimeDetail = {
        ...base,
        status: data.Media.status || null,
        bannerUrl: data.Media.bannerImage || null,
        genres: Array.isArray(data.Media.genres) ? data.Media.genres : [],
        episodeList: buildEpisodes(data.Media)
      };
      return NextResponse.json({ item: detail });
    }

    const variables: Record<string, unknown> = {};
    const argDefs: string[] = [];
    const mediaArgs: string[] = ['type: ANIME', `sort: ${sort}`];

    if (q) {
      argDefs.push('$search: String');
      mediaArgs.push('search: $search');
      variables.search = q;
    }
    if (genre) {
      argDefs.push('$genre: String');
      mediaArgs.push('genre: $genre');
      variables.genre = genre;
    }
    if (tag) {
      argDefs.push('$tag: String');
      mediaArgs.push('tag: $tag');
      variables.tag = tag;
    }
    if (format === 'MOVIE' || format === 'TV') {
      argDefs.push('$format: MediaFormat');
      mediaArgs.push('format: $format');
      variables.format = format;
    }

    const header = argDefs.length ? `query (${argDefs.join(', ')})` : 'query';
    const query = `${header} {
      Page(perPage: ${perPage}) {
        media(${mediaArgs.join(', ')}) {
          id format status episodes seasonYear startDate { year } averageScore description(asHtml: false)
          title { english romaji }
          coverImage { extraLarge large }
        }
      }
    }`;

    const data = await queryAniList<{ Page?: { media?: AniListMedia[] } }>(query, argDefs.length ? variables : undefined);
    const rawItems = (data.Page?.media || []).map(mapAnime).filter((x) => x.posterUrl);
    const items = await Promise.all(rawItems.map((it) => enrichFromKitsu(it)));
    return NextResponse.json({ items });
  } catch (err) {
    // Automatic fallback to Kitsu when AniList blocks edge IPs (e.g. HTTP 403 on Cloudflare Workers).
    if (!id) {
      const fallbackItems = await fetchKitsuList({ q: q || undefined, genre: genre || undefined, tag: tag || undefined, format: format || undefined, sort, limit: perPage }).catch(() => []);
      if (fallbackItems.length > 0) {
        return NextResponse.json({ items: fallbackItems, source: 'kitsu' });
      }
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to reach AniList' },
      { status: 502 }
    );
  }
}
