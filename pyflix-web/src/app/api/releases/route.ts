import { NextRequest, NextResponse } from 'next/server';
import type { ReleaseItem } from '@/lib/types';

const PUBLIC_TRACKERS = [
  'udp://tracker.opentrackr.org:1337/announce',
  'udp://open.stealth.si:80/announce',
  'udp://tracker.torrent.eu.org:451/announce',
  'udp://tracker.bittor.pw:1337/announce',
  'udp://public.popcorn-tracker.org:6969/announce',
  'udp://tracker.dler.org:6969/announce'
];

function buildMagnet(infoHash: string, title: string): string {
  const dn = encodeURIComponent(title);
  const tr = PUBLIC_TRACKERS.map((t) => `&tr=${encodeURIComponent(t)}`).join('');
  return `magnet:?xt=urn:btih:${infoHash}&dn=${dn}${tr}`;
}

function detectQuality(text: string): string {
  if (/4320p|8k/i.test(text)) return '8K';
  if (/2160p|\b4k\b|uhd/i.test(text)) return '4K';
  if (/1080p|fhd/i.test(text)) return '1080p';
  if (/720p|\bhd\b/i.test(text)) return '720p';
  if (/480p|sd/i.test(text)) return '480p';
  return 'Other';
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return 'Unknown';
  const gb = bytes / 1024 ** 3;
  if (gb >= 1) return `${gb.toFixed(2)} GB`;
  return `${(bytes / 1024 ** 2).toFixed(0)} MB`;
}

function decodeXml(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .trim();
}

function xmlTag(block: string, tag: string): string {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'i');
  const m = block.match(re);
  return m ? decodeXml(m[1]) : '';
}

async function fetchTorrentioMovies(imdbId: string, type: 'movie' | 'series'): Promise<ReleaseItem[]> {
  const url = `https://torrentio.strem.fun/stream/${type}/${encodeURIComponent(imdbId)}.json`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'PyFlix/2.0' },
      next: { revalidate: 900 }
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      streams?: {
        name?: string;
        title?: string;
        infoHash?: string;
        behaviorHints?: { filename?: string };
      }[];
    };
    const out: ReleaseItem[] = [];
    for (const s of data.streams || []) {
      if (!s.infoHash) continue;
      const rawTitle = s.title || '';
      const firstLine = s.behaviorHints?.filename || rawTitle.split('\n')[0] || s.name || imdbId;
      const seedMatch = rawTitle.match(/👤\s*(\d+)/);
      const sizeMatch = rawTitle.match(/💾\s*([\d.]+\s*[GMK]B)/i);
      const trackerMatch = rawTitle.match(/⚙️\s*([^\n]+)/);
      const quality = detectQuality(`${s.name || ''} ${firstLine}`);
      const hash = s.infoHash.toLowerCase();

      out.push({
        id: `torrentio:${hash}`,
        title: firstLine.trim(),
        quality,
        size: sizeMatch ? sizeMatch[1].trim() : 'Unknown',
        seeders: seedMatch ? Number(seedMatch[1]) : 0,
        leechers: 0,
        tracker: trackerMatch ? trackerMatch[1].trim() : 'Torrentio',
        infoHash: hash,
        magnetUrl: buildMagnet(hash, firstLine.trim()),
        torrentUrl: null
      });
    }
    return out.sort((a, b) => b.seeders - a.seeders).slice(0, 40);
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

async function fetchApiBayFallback(query: string): Promise<ReleaseItem[]> {
  const url = `https://apibay.org/q.php?q=${encodeURIComponent(query)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'PyFlix/2.0' },
      next: { revalidate: 900 }
    });
    if (!res.ok) return [];
    const list = (await res.json()) as {
      name?: string;
      info_hash?: string;
      leechers?: string;
      seeders?: string;
      size?: string;
    }[];
    if (!Array.isArray(list)) return [];
    return list
      .filter((x) => x.info_hash && x.info_hash !== '0000000000000000000000000000000000000000' && x.name)
      .map((x) => {
        const hash = String(x.info_hash).toLowerCase();
        const title = String(x.name).trim();
        return {
          id: `apibay:${hash}`,
          title,
          quality: detectQuality(title),
          size: formatBytes(Number(x.size || 0)),
          seeders: Number(x.seeders || 0),
          leechers: Number(x.leechers || 0),
          tracker: 'ThePirateBay',
          infoHash: hash,
          magnetUrl: buildMagnet(hash, title),
          torrentUrl: null
        };
      })
      .sort((a, b) => b.seeders - a.seeders)
      .slice(0, 25);
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

async function fetchNyaaReleases(query: string, episode?: string | null): Promise<ReleaseItem[]> {
  const fullQuery = episode ? `${query} ${episode.padStart(2, '0')}` : query;
  const url = `https://nyaa.si/?page=rss&q=${encodeURIComponent(fullQuery)}&s=seeders&o=desc`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'PyFlix/2.0' },
      next: { revalidate: 600 }
    });
    if (!res.ok) return [];
    const xml = await res.text();
    const itemBlocks = xml.match(/<item>[\s\S]*?<\/item>/gi) || [];
    const out: ReleaseItem[] = [];
    for (const block of itemBlocks) {
      const title = xmlTag(block, 'title');
      const link = xmlTag(block, 'link');
      const infoHash = xmlTag(block, 'nyaa:infoHash').toLowerCase();
      const seeders = Number(xmlTag(block, 'nyaa:seeders') || 0);
      const leechers = Number(xmlTag(block, 'nyaa:leechers') || 0);
      const size = xmlTag(block, 'nyaa:size') || 'Unknown';
      if (!title || !infoHash) continue;

      out.push({
        id: `nyaa:${infoHash}`,
        title,
        quality: detectQuality(title),
        size,
        seeders,
        leechers,
        tracker: 'Nyaa',
        infoHash,
        magnetUrl: buildMagnet(infoHash, title),
        torrentUrl: link && link.startsWith('http') ? link : null
      });
    }
    return out.sort((a, b) => b.seeders - a.seeders).slice(0, 35);
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

async function resolveAnimeViaTorrentio(title: string, episode?: string | null): Promise<ReleaseItem[]> {
  try {
    const ep = episode && /^\d+$/.test(episode) ? Number(episode) : 1;
    // Try Cinemeta series first, then movie.
    for (const type of ['series', 'movie'] as const) {
      const searchRes = await fetch(
        `https://v3-cinemeta.strem.io/catalog/${type}/top/search=${encodeURIComponent(title)}.json`,
        { next: { revalidate: 3600 } }
      );
      if (!searchRes.ok) continue;
      const searchData = (await searchRes.json()) as { metas?: { id?: string; name?: string }[] };
      const best = searchData.metas?.[0];
      if (!best?.id) continue;
      const streamId = type === 'series' ? `${best.id}:1:${ep}` : best.id;
      const items = await fetchTorrentioMovies(streamId, type);
      if (items.length > 0) return items;
    }
    return [];
  } catch {
    return [];
  }
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const kindParam = searchParams.get('kind');
  const kind = kindParam === 'anime' ? 'anime' : kindParam === 'series' ? 'series' : 'movie';
  const imdbId = searchParams.get('id')?.trim() || '';
  const q = searchParams.get('q')?.trim() || '';
  const episode = searchParams.get('episode')?.trim() || null;

  if (kind === 'anime') {
    if (!q) return NextResponse.json({ error: 'Missing query q' }, { status: 400 });
    let items = await fetchNyaaReleases(q, episode);
    let source = 'nyaa';
    if (items.length === 0 && episode) {
      items = await fetchNyaaReleases(q, null);
    }
    if (items.length === 0) {
      items = await resolveAnimeViaTorrentio(q, episode);
      source = 'torrentio';
    }
    if (items.length === 0) {
      items = await fetchApiBayFallback(episode ? `${q} ${episode.padStart(2, '0')}` : q);
      source = 'apibay';
    }
    return NextResponse.json({ items, source });
  }

  let items: ReleaseItem[] = [];
  let source = 'torrentio';

  if (imdbId && /^tt\d+$/i.test(imdbId)) {
    items = await fetchTorrentioMovies(imdbId, kind === 'series' ? 'series' : 'movie');
  }
  if (items.length === 0 && q) {
    items = await fetchApiBayFallback(q);
    source = 'apibay';
  }
  return NextResponse.json({ items, source });
}
