'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ReleaseList } from '@/components/ReleaseList';
import { slugifyGenre } from '@/lib/genres';
import { addDownloads, isBookmarked, toggleBookmark } from '@/lib/store';
import type { MovieDetail, ReleaseItem } from '@/lib/types';

interface DirectItem {
  id: string;
  title: string;
  quality: string;
  size: string;
  provider: string;
  url: string;
  codec: string | null;
}

export default function MovieDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const [item, setItem] = useState<MovieDetail | null>(null);
  const [releases, setReleases] = useState<ReleaseItem[]>([]);
  const [releaseSource, setReleaseSource] = useState('');
  const [releasesLoading, setReleasesLoading] = useState(true);
  const [directItems, setDirectItems] = useState<DirectItem[]>([]);
  const [directLoading, setDirectLoading] = useState(true);
  const [showTorrents, setShowTorrents] = useState(false);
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
        setDirectLoading(true);
        fetch(`/api/moviebox?q=${encodeURIComponent(movie.title)}`)
          .then((r) => r.json())
          .then((mb) => {
            setDirectItems(Array.isArray(mb.items) ? mb.items : []);
          })
          .catch(() => setDirectItems([]))
          .finally(() => setDirectLoading(false));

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
          <h2>Direct Downloads (MP4 / MKV)</h2>
        </div>
        {directLoading ? (
          <p className="notice">Checking MovieBox &amp; Dramachi direct downloads…</p>
        ) : directItems.length === 0 ? (
          <p className="notice">No direct MP4/MKV mirrors found yet for this title. Use the releases below.</p>
        ) : (
          <div className="list-stack">
            {directItems.map((d) => (
              <div key={d.id} className="release-row">
                <div className="list-info">
                  <strong>{d.title}</strong>
                  <p className="release-meta-line">
                    <span className="health-dot health-good" />
                    <span className="quality-tag">{d.quality}</span>
                    <span>{d.size}</span>
                    <span>·</span>
                    <span>{d.provider}</span>
                    {d.codec ? (
                      <>
                        <span>·</span>
                        <span>{d.codec}</span>
                      </>
                    ) : null}
                  </p>
                </div>
                <div className="release-actions">
                  <a
                    href={d.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    referrerPolicy="no-referrer"
                    download
                    className="btn-primary"
                    style={{ minHeight: 36, padding: '0 14px', fontSize: 12 }}
                    onClick={() =>
                      addDownloads([
                        {
                          id: d.id,
                          title: d.title,
                          source: d.provider,
                          kind: 'movie',
                          posterUrl: item.posterUrl,
                          addedAt: Date.now(),
                          status: 'ready',
                          magnetUrl: null,
                          torrentUrl: null,
                          quality: d.quality,
                          size: d.size
                        }
                      ])
                    }
                  >
                    Download ({d.quality})
                  </a>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="detail-section">
        <div className="detail-section-head">
          <h2>More sources (Torrents)</h2>
          <button
            type="button"
            className="btn-outline"
            onClick={() => setShowTorrents((v) => !v)}
          >
            {showTorrents ? 'Hide torrents' : `Show torrents (${releases.length})`}
          </button>
        </div>
        {showTorrents && (
          <ReleaseList
            items={releases}
            kind="movie"
            posterUrl={item.posterUrl}
            loading={releasesLoading}
            emptyText="No public torrent releases found for this title yet."
          />
        )}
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
