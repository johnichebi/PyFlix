'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { findGenre } from '@/lib/genres';
import type { MediaItem } from '@/lib/types';

type AnimeSort = 'POPULARITY_DESC' | 'TRENDING_DESC' | 'SCORE_DESC';

export default function GenreDetailPage() {
  const params = useParams<{ kind: string; slug: string }>();
  const kind = params.kind === 'anime' ? 'anime' : 'movie';
  const def = findGenre(kind, params.slug);

  const [items, setItems] = useState<MediaItem[]>([]);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<AnimeSort>('POPULARITY_DESC');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    let url = '';
    if (kind === 'anime') {
      const qs = new URLSearchParams({ sort, limit: '40' });
      if (def?.anilistGenre) qs.set('genre', def.anilistGenre);
      else if (def?.anilistTag) qs.set('tag', def.anilistTag);
      else qs.set('genre', params.slug.replace(/-/g, ' '));
      url = `/api/anime?${qs.toString()}`;
    } else {
      const qs = new URLSearchParams();
      if (params.slug.toLowerCase() === 'nollywood') qs.set('curated', 'nollywood');
      else if (def?.movieSearch) qs.set('q', def.movieSearch);
      else if (def?.movieGenre) qs.set('genre', def.movieGenre);
      else qs.set('genre', params.slug.replace(/-/g, ' '));
      url = `/api/movies?${qs.toString()}`;
    }

    fetch(url)
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return;
        setItems(Array.isArray(data.items) ? data.items : []);
      })
      .catch(() => {
        if (!cancelled) setError('Could not load this genre right now.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [kind, params.slug, sort, def]);

  const title = def?.label || params.slug.replace(/-/g, ' ');
  const q = search.trim().toLowerCase();
  const visible = q ? items.filter((item) => item.title.toLowerCase().includes(q)) : items;

  return (
    <>
      <div className="back-row">
        <Link href="/genre" className="btn-outline">
          ← All genres
        </Link>
      </div>

      <div className="page-header">
        <div>
          <h1>{title}</h1>
          <p>
            {kind === 'anime' ? 'Anime' : 'Movies'} · {loading ? 'Loading…' : `${visible.length} titles`}
          </p>
        </div>

        {kind === 'anime' && (
          <div className="pill-row">
            {(
              [
                ['POPULARITY_DESC', 'Popular'],
                ['TRENDING_DESC', 'Trending'],
                ['SCORE_DESC', 'Top Rated']
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={`pill${sort === key ? ' active' : ''}`}
                onClick={() => setSort(key)}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>

      <form className="search-form" style={{ marginBottom: 24, maxWidth: '100%' }} onSubmit={(e) => e.preventDefault()}>
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={`Search inside ${title}...`}
          aria-label={`Search inside ${title}`}
        />
        {search && (
          <button
            type="button"
            className="btn-outline"
            style={{ minHeight: 34, padding: '0 12px', borderRadius: 999 }}
            onClick={() => setSearch('')}
          >
            Clear
          </button>
        )}
      </form>

      {error && <p className="notice">{error}</p>}
      {loading && <p className="notice">Loading {title}…</p>}

      {!loading && !error && visible.length === 0 && (
        <p className="notice">No titles matched your filter.</p>
      )}

      {!loading && visible.length > 0 && (
        <div className="poster-grid">
          {visible.map((item) => {
            const href = item.kind === 'anime' ? `/anime/${item.id}` : `/movie/${item.id}`;
            const meta = [item.year, item.rating ? `★ ${item.rating}` : null].filter(Boolean).join(' · ');
            return (
              <Link key={`${item.kind}-${item.id}`} href={href} className="poster-card">
                <img className="poster-thumb" src={item.posterUrl || ''} alt={item.title} loading="lazy" />
                <span className="poster-title">{item.title}</span>
                {meta && <span className="poster-meta">{meta}</span>}
              </Link>
            );
          })}
        </div>
      )}
    </>
  );
}
