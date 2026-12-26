'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ReleaseList } from '@/components/ReleaseList';
import { slugifyGenre } from '@/lib/genres';
import { addDownloads, isBookmarked, toggleBookmark } from '@/lib/store';
import type { MovieDetail, ReleaseItem } from '@/lib/types';

export default function MovieDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const [item, setItem] = useState<MovieDetail | null>(null);
  const [releases, setReleases] = useState<ReleaseItem[]>([]);
  const [releaseSource, setReleaseSource] = useState('');
  const [releasesLoading, setReleasesLoading] = useState(true);
  const [saved, setSaved] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch(`/api/movies?id=${encodeURIComponent(params.id)}&type=movie`)
      .then((r) => r.json())
      .then((data) => {
        if (data.error || !data.item) {
          setError('Could not load this movie.');
          setReleasesLoading(false);
          return;
        }
        const movie: MovieDetail = data.item;
        setItem(movie);
        setSaved(isBookmarked(movie.kind, movie.id));

        const q = `${movie.title}${movie.year ? ` ${movie.year}` : ''}`;
        setReleasesLoading(true);
        fetch(`/api/releases?kind=movie&id=${encodeURIComponent(movie.id)}&q=${encodeURIComponent(q)}`)
          .then((r) => r.json())
          .then((rel) => {
            setReleases(Array.isArray(rel.items) ? rel.items : []);
            setReleaseSource(rel.source || '');
          })
          .catch(() => setReleases([]))
          .finally(() => setReleasesLoading(false));
      })
      .catch(() => {
        setError('Failed to load movie details.');
        setReleasesLoading(false);
      })
      .finally(() => setLoading(false));
  }, [params.id]);

  function queueMovie() {
    if (!item) return;
    const best = releases[0];
    addDownloads([
      {
        id: best?.id || `movie:cinemeta:${item.id}`,
        title: best?.title || item.title + (item.year ? ` (${item.year})` : ''),
        source: best?.tracker || 'cinemeta',
        kind: 'movie',
        posterUrl: item.posterUrl,
        addedAt: Date.now(),
        status: best ? 'ready' : 'queued',
        magnetUrl: best?.magnetUrl || null,
        torrentUrl: best?.torrentUrl || null,
        quality: best?.quality || null,
        size: best?.size || null
      }
    ]);
    router.push('/downloads');
  }

  if (loading) return <p className="notice">Loading movie…</p>;
  if (error || !item) return <p className="notice">{error || 'Movie not found.'}</p>;

  const metaLine = [item.year, item.rating ? `★ ${item.rating}` : null, item.runtime, item.id]
    .filter(Boolean)
    .join(' · ');

  return (
    <>
      <div className="back-row">
        <Link href="/" className="btn-outline">
          ← Back
        </Link>
      </div>

      <section className="detail-hero">
        {item.posterUrl && <img className="detail-poster" src={item.posterUrl} alt={item.title} />}
        <div className="detail-info">
          <p className="detail-meta">{metaLine}</p>
          <h1>{item.title}</h1>
          {item.overview && <p className="detail-desc">{item.overview}</p>}
          {item.genres.length > 0 && (
            <div className="pill-row" style={{ marginBottom: 16 }}>
              {item.genres.map((g) => (
                <Link key={g} href={`/genre/movie/${slugifyGenre(g)}`} className="pill">
                  {g}
                </Link>
              ))}
            </div>
          )}
          <div className="pill-row">
            <button type="button" className="btn-primary" onClick={queueMovie}>
              {releases[0] ? `Quick Download (${releases[0].quality})` : 'Add to Downloads'}
            </button>
            <button
              type="button"
              className={saved ? 'btn-primary' : 'btn-outline'}
              onClick={() => {
                toggleBookmark(item);
                setSaved((v) => !v);
              }}
            >
              {saved ? 'Bookmarked' : 'Bookmark'}
            </button>
            <a
              href={`https://www.imdb.com/title/${encodeURIComponent(item.id)}/`}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-outline"
            >
              View on IMDb ↗
            </a>
          </div>
        </div>
      </section>

      <section className="detail-section">
        <div className="detail-section-head">
          <h2>Downloads {releaseSource ? `(${releaseSource})` : ''}</h2>
        </div>
        <ReleaseList
          items={releases}
          kind="movie"
          posterUrl={item.posterUrl}
          loading={releasesLoading}
          emptyText="No public releases found for this title yet. Try again later or open it in the desktop/Android app."
        />
      </section>

      {item.cast.length > 0 && (
        <section className="detail-section">
          <div className="detail-section-head">
            <h2>Cast</h2>
          </div>
          <div className="pill-row">
            {item.cast.map((name) => (
              <span key={name} className="pill" style={{ cursor: 'default' }}>
                {name}
              </span>
            ))}
          </div>
        </section>
      )}
    </>
  );
}
