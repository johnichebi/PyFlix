'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { MediaRow } from '@/components/MediaRow';
import { trackEvent } from '@/lib/analytics';
import { addSearchHistory, clearSearchHistory, getSearchHistory } from '@/lib/store';
import type { MediaItem } from '@/lib/types';

type HomeFilter = 'all' | 'movies' | 'nollywood' | 'cartoons' | 'anime';

function SkeletonRow({ title }: { title: string }) {
  return (
    <section className="row-section" aria-hidden="true">
      <div className="row-head">
        <h2>{title}</h2>
      </div>
      <div className="poster-scroll">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="poster-card">
            <div className="skeleton-poster" />
            <div className="skeleton-line" />
          </div>
        ))}
      </div>
    </section>
  );
}

export default function HomePage() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const [filter, setFilter] = useState<HomeFilter>('all');

  const [trendingMovies, setTrendingMovies] = useState<MediaItem[]>([]);
  const [nollywood, setNollywood] = useState<MediaItem[]>([]);
  const [cartoons, setCartoons] = useState<MediaItem[]>([]);
  const [trendingAnime, setTrendingAnime] = useState<MediaItem[]>([]);
  const [popularAnime, setPopularAnime] = useState<MediaItem[]>([]);
  const [animeMovies, setAnimeMovies] = useState<MediaItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function loadSearch(q: string) {
    setLoading(true);
    setError(null);
    setActiveQuery(q);
    setHistory(addSearchHistory(q));
    trackEvent('search', { query: q });
    try {
      const [mRes, aRes] = await Promise.all([
        fetch(`/api/movies?q=${encodeURIComponent(q)}`),
        fetch(`/api/anime?q=${encodeURIComponent(q)}`)
      ]);
      const [mData, aData] = await Promise.all([mRes.json(), aRes.json()]);
      setTrendingMovies(Array.isArray(mData.items) ? mData.items.slice(0, 18) : []);
      setNollywood([]);
      setCartoons([]);
      setTrendingAnime(Array.isArray(aData.items) ? aData.items.slice(0, 18) : []);
      setPopularAnime([]);
      setAnimeMovies([]);
    } catch {
      setError('Could not search right now. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  async function loadHome() {
    setLoading(true);
    setError(null);
    setActiveQuery('');
    try {
      const [mov, nol, cart, aniTrend, aniPop, aniMov] = await Promise.all([
        fetch('/api/movies').then((r) => r.json()),
        fetch('/api/movies?curated=nollywood').then((r) => r.json()),
        fetch('/api/movies?genre=Animation').then((r) => r.json()),
        fetch('/api/anime?sort=TRENDING_DESC').then((r) => r.json()),
        fetch('/api/anime?sort=POPULARITY_DESC').then((r) => r.json()),
        fetch('/api/anime?format=MOVIE&sort=POPULARITY_DESC').then((r) => r.json())
      ]);
      setTrendingMovies(Array.isArray(mov.items) ? mov.items.slice(0, 16) : []);
      setNollywood(Array.isArray(nol.items) ? nol.items.slice(0, 16) : []);
      setCartoons(Array.isArray(cart.items) ? cart.items.slice(0, 16) : []);
      setTrendingAnime(Array.isArray(aniTrend.items) ? aniTrend.items.slice(0, 16) : []);
      setPopularAnime(Array.isArray(aniPop.items) ? aniPop.items.slice(0, 16) : []);
      setAnimeMovies(Array.isArray(aniMov.items) ? aniMov.items.slice(0, 16) : []);
    } catch {
      setError('Could not load catalog right now. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    setHistory(getSearchHistory());
    loadHome();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === '/' && document.activeElement?.tagName !== 'INPUT' && document.activeElement?.tagName !== 'TEXTAREA') {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = query.trim();
    if (trimmed) loadSearch(trimmed);
    else loadHome();
  }

  const show = (section: Exclude<HomeFilter, 'all'>) => filter === 'all' || filter === section;
  const spotlight = !loading && !activeQuery && filter === 'all' ? trendingMovies[0] : null;

  return (
    <>
      <section className="hero">
        <div className="hero-title">
          <img src="/pyflix-logo.png" alt="PyFlix logo" width={40} height={40} />
          <h1>Find any movie.</h1>
        </div>
        <p className="hero-sub">Trending Nigerian movies, Hollywood, cartoons, and anime.</p>

        <form className="search-form" onSubmit={onSubmit}>
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search movies, Nollywood, cartoons, or anime... (/)"
            aria-label="Search movies or anime"
          />
          {activeQuery && (
            <button
              type="button"
              className="btn-outline"
              style={{ minHeight: 34, padding: '0 12px', borderRadius: 999 }}
              onClick={() => {
                setQuery('');
                loadHome();
              }}
            >
              Clear
            </button>
          )}
          <button type="submit" className="search-submit" aria-label="Search">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2">
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.5-3.5" />
            </svg>
          </button>
        </form>

        {history.length > 0 && !activeQuery && (
          <div className="history-row">
            {history.slice(0, 5).map((term) => (
              <button
                key={term}
                type="button"
                className="history-chip"
                onClick={() => {
                  setQuery(term);
                  loadSearch(term);
                }}
              >
                {term}
              </button>
            ))}
            <button
              type="button"
              className="history-clear"
              onClick={() => {
                clearSearchHistory();
                setHistory([]);
              }}
            >
              Clear
            </button>
          </div>
        )}

        {!activeQuery && (
          <div className="pill-row" style={{ justifyContent: 'center', marginTop: 16 }}>
            {(
              [
                ['all', 'All'],
                ['movies', 'Movies'],
                ['nollywood', 'Nollywood'],
                ['cartoons', 'Cartoons'],
                ['anime', 'Anime']
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={`pill${filter === key ? ' active' : ''}`}
                onClick={() => setFilter(key)}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </section>

      {spotlight && (
        <section className="spotlight-card">
          {spotlight.posterUrl && (
            <img className="spotlight-poster" src={spotlight.posterUrl} alt={spotlight.title} />
          )}
          <div className="spotlight-copy">
            <span className="spotlight-badge">FEATURED</span>
            <h2>{spotlight.title}</h2>
            <p className="spotlight-meta">
              {[spotlight.year, spotlight.rating ? `★ ${spotlight.rating}` : null].filter(Boolean).join(' · ')}
            </p>
            {spotlight.overview && <p className="spotlight-desc">{spotlight.overview}</p>}
            <div className="pill-row">
              <Link href={`/movie/${spotlight.id}`} className="btn-primary">
                Open &amp; Download
              </Link>
              <Link href="/genre" className="btn-outline">
                Browse Genres
              </Link>
            </div>
          </div>
        </section>
      )}

      {error && <p className="notice">{error}</p>}

      {loading && (
        <>
          <SkeletonRow title="Trending Movies" />
          <SkeletonRow title="Nollywood & Nigerian" />
          <SkeletonRow title="Trending Anime" />
        </>
      )}

      {!loading && (activeQuery || show('movies')) && trendingMovies.length > 0 && (
        <MediaRow
          title={activeQuery ? `Movies for "${activeQuery}"` : 'Trending Movies'}
          items={trendingMovies}
          scroll={!activeQuery}
          actionHref={activeQuery ? undefined : '/genre'}
          actionLabel={activeQuery ? undefined : 'All genres'}
        />
      )}

      {!loading && !activeQuery && show('nollywood') && nollywood.length > 0 && (
        <MediaRow
          title="Nollywood & Nigerian"
          items={nollywood}
          scroll
          actionHref="/genre/movie/nollywood"
          actionLabel="See all"
        />
      )}

      {!loading && !activeQuery && show('cartoons') && cartoons.length > 0 && (
        <MediaRow
          title="Cartoons & Animation"
          items={cartoons}
          scroll
          actionHref="/genre/movie/animation"
          actionLabel="See all"
        />
      )}

      {!loading && (activeQuery || show('anime')) && trendingAnime.length > 0 && (
        <MediaRow
          title={activeQuery ? `Anime for "${activeQuery}"` : 'Trending Anime'}
          items={trendingAnime}
          scroll={!activeQuery}
          actionHref="/genre"
          actionLabel="30+ anime genres"
        />
      )}

      {!loading && !activeQuery && show('anime') && popularAnime.length > 0 && (
        <MediaRow title="Popular Anime" items={popularAnime} scroll />
      )}

      {!loading && !activeQuery && show('anime') && animeMovies.length > 0 && (
        <MediaRow title="Anime Movies" items={animeMovies} scroll />
      )}

      {!loading && !error && trendingMovies.length === 0 && trendingAnime.length === 0 && (
        <p className="notice">No matches found for &ldquo;{activeQuery}&rdquo;.</p>
      )}
    </>
  );
}
