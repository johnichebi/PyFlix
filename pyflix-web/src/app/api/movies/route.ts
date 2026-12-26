import { NextRequest, NextResponse } from 'next/server';
import type { MediaItem, MovieDetail } from '@/lib/types';

const CINEMETA = 'https://v3-cinemeta.strem.io';

// Verified IMDb IDs for Nigerian / Nollywood releases on Cinemeta (ordered as requested).
const CURATED_NOLLYWOOD_IDS = [
  'tt52219324', // Jagun Jagun 2 (War of Warriors) (2026)
  'tt0460791',  // The Fall
  'tt28546464', // Jagun Jagun (2023)
  'tt33255000', // Lisabi: The Uprising (2024)
  'tt33305676', // Farmer's Bride (2024)
  'tt24083908', // The Black Book (2023)
  'tt21094306', // Breath of Life (2023)
  'tt19704612', // Gangs of Lagos (2023)
  'tt29769154', // A Tribe Called Judah (2023)
  'tt21432050', // Anikulapo (2022)
  'tt8329618'   // King of Boys (2018)
];

const FEATURED_TRENDING_MOVIE_ID = 'tt21357150'; // Avengers: Doomsday (2026)

type RawMeta = {
  id?: string;
  type?: string;
  name?: string;
  year?: string | number;
  releaseInfo?: string;
  imdbRating?: string | number;
  poster?: string;
  description?: string;
  runtime?: string;
  genres?: string[];
  cast?: string[];
  director?: string[];
};

function mapMeta(m: RawMeta, fallbackType: 'movie' | 'series'): MediaItem | null {
  if (!m.id || !m.name) return null;
  const yearMatch = String(m.releaseInfo || m.year || '').match(/\d{4}/);
  const ratingNum = m.imdbRating !== undefined ? Number(m.imdbRating) : NaN;
  return {
    id: m.id,
    kind: m.type === 'series' ? 'series' : fallbackType,
    title: m.name,
    year: yearMatch ? yearMatch[0] : null,
    rating: Number.isFinite(ratingNum) && ratingNum > 0 ? ratingNum.toFixed(1) : null,
    posterUrl: m.poster || null,
    overview: m.description || ''
  };
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const id = searchParams.get('id')?.trim();
  const q = searchParams.get('q')?.trim();
  const genre = searchParams.get('genre')?.trim();
  const curated = searchParams.get('curated')?.trim();
  const type = searchParams.get('type') === 'series' ? 'series' : 'movie';

  try {
    if (curated === 'nollywood') {
      const metas = await Promise.all(
        CURATED_NOLLYWOOD_IDS.map((imdbId) =>
          fetch(`${CINEMETA}/meta/movie/${imdbId}.json`, { next: { revalidate: 3600 } })
            .then((r) => (r.ok ? r.json() : null))
            .then((d: { meta?: RawMeta } | null) => (d?.meta ? mapMeta(d.meta, 'movie') : null))
            .catch(() => null)
        )
      );
      const items = metas.filter((x): x is MediaItem => Boolean(x && x.posterUrl));
      return NextResponse.json({ items });
    }
    if (id) {
      const res = await fetch(`${CINEMETA}/meta/${type}/${encodeURIComponent(id)}.json`, {
        next: { revalidate: 3600 }
      });
      if (!res.ok) return NextResponse.json({ error: 'Not found' }, { status: 404 });
      const data = (await res.json()) as { meta?: RawMeta };
      const meta = data.meta;
      const base = meta ? mapMeta(meta, type) : null;
      if (!base || !meta) return NextResponse.json({ error: 'Not found' }, { status: 404 });
      const detail: MovieDetail = {
        ...base,
        runtime: meta.runtime || null,
        genres: Array.isArray(meta.genres) ? meta.genres : [],
        cast: Array.isArray(meta.cast) ? meta.cast.slice(0, 8) : [],
        director: Array.isArray(meta.director) ? meta.director : []
      };
      return NextResponse.json({ item: detail });
    }

    const endpoint = q
      ? `${CINEMETA}/catalog/${type}/top/search=${encodeURIComponent(q)}.json`
      : genre
      ? `${CINEMETA}/catalog/${type}/top/genre=${encodeURIComponent(genre)}.json`
      : `${CINEMETA}/catalog/${type}/top.json`;

    const res = await fetch(endpoint, { next: { revalidate: q ? 300 : 1800 } });
    if (!res.ok) return NextResponse.json({ items: [] }, { status: 502 });
    const data = (await res.json()) as { metas?: RawMeta[] };
    let items = (data.metas || [])
      .map((m) => mapMeta(m, type))
      .filter((x): x is MediaItem => Boolean(x && x.posterUrl));

    // For the default Trending Movies row, pin Avengers: Doomsday (2026) first and favor 2026/latest releases.
    if (!q && !genre && type === 'movie') {
      const doomsdayRes = await fetch(`${CINEMETA}/meta/movie/${FEATURED_TRENDING_MOVIE_ID}.json`, {
        next: { revalidate: 3600 }
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((d: { meta?: RawMeta } | null) => (d?.meta ? mapMeta(d.meta, 'movie') : null))
        .catch(() => null);

      items = items.filter((i) => i.id !== FEATURED_TRENDING_MOVIE_ID);
      items.sort((a, b) => {
        const ya = Number(a.year || 0);
        const yb = Number(b.year || 0);
        if ((ya >= 2026) !== (yb >= 2026)) return ya >= 2026 ? -1 : 1;
        return yb - ya;
      });
      if (doomsdayRes && doomsdayRes.posterUrl) {
        items.unshift(doomsdayRes);
      }
    }

    return NextResponse.json({ items });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to reach Cinemeta' },
      { status: 502 }
    );
  }
}
