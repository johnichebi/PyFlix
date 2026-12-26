'use client';

import Link from 'next/link';
import { useState } from 'react';
import { ANIME_GENRES, MOVIE_GENRES } from '@/lib/genres';

export default function GenreHubPage() {
  const [tab, setTab] = useState<'all' | 'movies' | 'anime'>('all');
  const [filter, setFilter] = useState('');
  const q = filter.trim().toLowerCase();

  const movies = MOVIE_GENRES.filter((g) => !q || g.label.toLowerCase().includes(q));
  const anime = ANIME_GENRES.filter((g) => !q || g.label.toLowerCase().includes(q));

  return (
    <>
      <div className="page-header">
        <div>
          <h1>Genre</h1>
          <p>
            {MOVIE_GENRES.length} movie categories &amp; {ANIME_GENRES.length} anime genres and themes.
          </p>
        </div>
        <div className="pill-row">
          {(
            [
              ['all', 'All'],
              ['movies', 'Movies'],
              ['anime', 'Anime']
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={`pill${tab === key ? ' active' : ''}`}
              onClick={() => setTab(key)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <form className="search-form" style={{ marginBottom: 28, maxWidth: '100%' }} onSubmit={(e) => e.preventDefault()}>
        <input
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="Filter genres (e.g. Isekai, Shounen, Ecchi, Harem, Nollywood)..."
          aria-label="Filter genres"
        />
        {filter && (
          <button
            type="button"
            className="btn-outline"
            style={{ minHeight: 34, padding: '0 12px', borderRadius: 999 }}
            onClick={() => setFilter('')}
          >
            Clear
          </button>
        )}
      </form>

      {(tab === 'all' || tab === 'movies') && movies.length > 0 && (
        <section className="row-section">
          <div className="row-head">
            <h2>Movies ({movies.length})</h2>
          </div>
          <div className="genre-grid">
            {movies.map((g) => (
              <Link key={g.slug} href={`/genre/movie/${g.slug}`} className="genre-card">
                <span>{g.label}</span>
                <span aria-hidden="true">→</span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {(tab === 'all' || tab === 'anime') && anime.length > 0 && (
        <section className="row-section">
          <div className="row-head">
            <h2>Anime ({anime.length})</h2>
          </div>
          <div className="genre-grid">
            {anime.map((g) => (
              <Link key={g.slug} href={`/genre/anime/${g.slug}`} className="genre-card">
                <span>{g.label}</span>
                <span aria-hidden="true">→</span>
              </Link>
            ))}
          </div>
        </section>
      )}
    </>
  );
}
