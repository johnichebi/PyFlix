import { NextRequest, NextResponse } from 'next/server';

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
}

async function resolveProvider(
  provider: 'moviebox' | 'dramachi',
  q: string,
  mediaType: 'movie' | 'series',
  season: number,
  episode: number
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

    const out: DirectDownloadItem[] = [];
    for (const rel of streamsData.releases || []) {
      const mirror = rel.mirrors?.[0];
      const url = mirror?.resolver_url;
      if (!url) continue;
      out.push({
        id: `${provider}:${rel.resource_id || url}`,
        title: rel.filename || best.title || q,
        quality: rel.quality || 'Unknown',
        size: formatBytes(rel.size_bytes),
        provider,
        url,
        codec: rel.codec || null,
        isMpd: /\.mpd(\?|$)/i.test(url)
      });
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

  if (!q) return NextResponse.json({ items: [] }, { status: 400 });

  const [mbItems, drItems] = await Promise.all([
    resolveProvider('moviebox', q, mediaType, season, episode),
    mediaType === 'movie'
      ? resolveProvider('dramachi', q, mediaType, season, episode)
      : Promise.resolve([])
  ]);

  const items = [...drItems, ...mbItems]
    .filter((x) => !x.isMpd)
    .map((x) => {
      if (x.provider === 'moviebox') {
        const fname = `${x.title}_${x.quality}`.replace(/[^a-zA-Z0-9._ -]/g, '');
        return {
          ...x,
          url: `${API_BASE}/api/moviebox/stream?url=${encodeURIComponent(x.url)}&name=${encodeURIComponent(fname)}`
        };
      }
      return x;
    });
  return NextResponse.json({ items, source: API_BASE });
}
