import { NextRequest, NextResponse } from 'next/server';
import { buildVideoFilename, cleanTitleForSearch } from '@/lib/filenames';

const API_BASE = process.env.PYFLIX_API_URL || 'https://pyflix-api.pxxlspace.cv';

function formatBytes(bytes?: number | null): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return 'Unknown';
  const gb = bytes / 1024 ** 3;
  if (gb >= 1) return `${gb.toFixed(2)} GB`;
  return `${Math.round(bytes / 1024 ** 2)} MB`;
}

export interface DirectDownloadItem {
  id: string;
  title: string;
  quality: string;
  size: string;
  provider: string;
  url: string;
  codec: string | null;
  isMpd: boolean;
  filename?: string | null;
}

type AnimeOptions = {
  showTitle: string | null;
  year: string | null;
};

async function resolveProvider(
  provider: 'moviebox' | 'dramachi',
  q: string,
  mediaType: 'movie' | 'series',
  season: number,
  episode: number,
  animeOptions?: AnimeOptions
): Promise<DirectDownloadItem[]> {
  try {
    const searchRes = await fetch(
      `${API_BASE}/api/moviebox/search?provider=${provider}&q=${encodeURIComponent(q)}&page=1`,
      { next: { revalidate: 600 } }
    );
    if (!searchRes.ok) return [];
    const searchData = (await searchRes.json()) as {
      ok?: boolean;
      items?: { id?: { value?: string } | string; title?: string; year?: string; media_type?: string }[];
    };
    const items = searchData.items || [];
    if (!items.length) return [];

    const qLower = q.toLowerCase();
    const best =
      items.find((x) => x.media_type === mediaType && (x.title || '').toLowerCase().includes(qLower)) ||
      items.find((x) => x.media_type === mediaType) ||
      items[0];
    const idVal = typeof best.id === 'string' ? best.id : best.id?.value;
    if (!idVal) return [];

    const sParam = mediaType === 'series' ? Math.max(1, season) : 0;
    const eParam = mediaType === 'series' ? Math.max(1, episode) : 0;

    const streamsRes = await fetch(
      `${API_BASE}/api/moviebox/streams?provider=${provider}&id=${encodeURIComponent(idVal)}&season=${sParam}&episode=${eParam}`,
      { cache: 'no-store' }
    );
    if (!streamsRes.ok) return [];
    const streamsData = (await streamsRes.json()) as {
      ok?: boolean;
      releases?: {
        resource_id?: string;
        filename?: string;
        quality?: string;
        codec?: string | null;
        size_bytes?: number | null;
        mirrors?: { label?: string; resolver_url?: string }[];
      }[];
    };

    const displayTitle = animeOptions
      ? animeOptions.showTitle || cleanTitleForSearch(best.title || '') || best.title || q
      : null;
    const out: DirectDownloadItem[] = [];
    for (const rel of streamsData.releases || []) {
      const mirror = rel.mirrors?.[0];
      const url = mirror?.resolver_url;
      if (!url) continue;
      const filename =
        animeOptions && provider === 'moviebox'
          ? buildVideoFilename({
              title: displayTitle || q,
              season: mediaType === 'series' ? sParam : null,
              episode: mediaType === 'series' ? eParam : null,
              year: animeOptions.year,
              quality: rel.quality,
              codec: rel.codec
            })
          : null;
      const item: DirectDownloadItem = {
        id: `${provider}:${rel.resource_id || url}`,
        title: rel.filename || best.title || q,
        quality: rel.quality || 'Unknown',
        size: formatBytes(rel.size_bytes),
        provider,
        url,
        codec: rel.codec || null,
        isMpd: /\.mpd(\?|$)/i.test(url)
      };
      if (filename) item.filename = filename;
      out.push(item);
    }
    return out;
  } catch {
    return [];
  }
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const q = searchParams.get('q')?.trim() || '';
  const typeParam = searchParams.get('type');
  const mediaType = typeParam === 'series' ? 'series' : 'movie';
  const season = Number(searchParams.get('season') || (mediaType === 'series' ? 1 : 0));
  const episode = Number(searchParams.get('episode') || (mediaType === 'series' ? 1 : 0));
  const animeMode = searchParams.get('anime') === '1';
  const showParam = animeMode ? searchParams.get('show')?.trim() || '' : '';
  const showTitle = showParam ? cleanTitleForSearch(showParam) || showParam : null;
  const yearParam = animeMode ? searchParams.get('year')?.trim() || '' : '';
  const year = /^\d{4}$/.test(yearParam) ? yearParam : null;
  const animeOptions = animeMode ? { showTitle, year } : undefined;

  if (!q) return NextResponse.json({ items: [] }, { status: 400 });

  const [mbItems, drItems] = await Promise.all([
    resolveProvider('moviebox', q, mediaType, season, episode, animeOptions),
    mediaType === 'movie'
      ? resolveProvider('dramachi', q, mediaType, season, episode, animeOptions)
      : Promise.resolve([])
  ]);

  const items = [...drItems, ...mbItems]
    .filter((x) => !x.isMpd)
    .map((x) => {
      if (x.provider === 'moviebox') {
        if (!animeOptions) {
          const fname = `${x.title}_${x.quality}`.replace(/[^a-zA-Z0-9._ -]/g, '');
          return {
            ...x,
            url: `${API_BASE}/api/moviebox/stream?url=${encodeURIComponent(x.url)}&name=${encodeURIComponent(fname)}`
          };
        }
        const fname =
          x.filename ||
          buildVideoFilename({
            title: animeOptions.showTitle || q,
            quality: x.quality,
            codec: x.codec
          });
        return {
          ...x,
          filename: fname,
          url: `${API_BASE}/api/moviebox/stream?url=${encodeURIComponent(x.url)}&name=${encodeURIComponent(fname)}`
        };
      }
      return x;
    });
  return NextResponse.json({ items, source: API_BASE });
}
