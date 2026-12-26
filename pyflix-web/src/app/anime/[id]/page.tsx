'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ReleaseList } from '@/components/ReleaseList';
import { slugifyGenre } from '@/lib/genres';
import { addDownloads, getEnabledExtensions, isBookmarked, toggleBookmark } from '@/lib/store';
import type { AnimeDetail, ReleaseItem, SenpwaiExtension } from '@/lib/types';

export default function AnimeDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const [item, setItem] = useState<AnimeDetail | null>(null);
  const [extensions, setExtensions] = useState<SenpwaiExtension[]>([]);
  const [enabledIds, setEnabledIds] = useState<string[]>([]);
  const [sourceId, setSourceId] = useState<string>('');
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [releases, setReleases] = useState<ReleaseItem[]>([]);
  const [releasesLoading, setReleasesLoading] = useState(true);
  const [activeEpFilter, setActiveEpFilter] = useState<number | null>(null);
  const [saved, setSaved] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function loadReleases(title: string, ep: number | null) {
    setReleasesLoading(true);
    setActiveEpFilter(ep);
    try {
      const qs = new URLSearchParams({ kind: 'anime', q: title });
      if (ep) qs.set('episode', String(ep));
      const res = await fetch(`/api/releases?${qs.toString()}`);
      const data = await res.json();
      setReleases(Array.isArray(data.items) ? data.items : []);
    } catch {
      setReleases([]);
    } finally {
      setReleasesLoading(false);
    }
  }

  useEffect(() => {
    setEnabledIds(getEnabledExtensions());
    Promise.all([
      fetch(`/api/anime?id=${encodeURIComponent(params.id)}`).then((r) => r.json()),
      fetch('/api/extensions').then((r) => r.json())
    ])
      .then(([animeData, extData]) => {
        if (animeData.error || !animeData.item) {
          setError('Could not load this anime.');
          setReleasesLoading(false);
          return;
        }
        const anime: AnimeDetail = animeData.item;
        setItem(anime);
        setSaved(isBookmarked('anime', anime.id));
        loadReleases(anime.title, null);

        const list: SenpwaiExtension[] = Array.isArray(extData.extensions) ? extData.extensions : [];
        setExtensions(list);
        const enabled = getEnabledExtensions();
        const first = list.find((e) => enabled.includes(e.id)) || list[0];
        if (first) setSourceId(first.id);
      })
      .catch(() => {
        setError('Failed to load details.');
        setReleasesLoading(false);
      })
      .finally(() => setLoading(false));
  }, [params.id]);

  function toggleEp(num: number) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(num)) next.delete(num);
      else next.add(num);
      return next;
    });
  }

  function queueSelected() {
    if (!item || selected.size === 0) return;
    const src = sourceId || 'nyaa';
    const now = Date.now();
    const fallbackRel = releases[0];
    const entries = [...selected]
      .sort((a, b) => a - b)
      .map((num, idx) => ({
        id: `anime:${src}:${item.id}:ep${num}`,
        title: `${item.title} Episode ${String(num).padStart(2, '0')}`,
        source: src,
        kind: 'anime' as const,
        posterUrl: item.posterUrl,
        addedAt: now + idx,
        status: fallbackRel ? ('ready' as const) : ('queued' as const),
        magnetUrl: fallbackRel?.magnetUrl || null,
        torrentUrl: fallbackRel?.torrentUrl || null,
        quality: fallbackRel?.quality || null,
        size: fallbackRel?.size || null
      }));
    addDownloads(entries);
    router.push('/downloads');
  }

  if (loading) return <p className="notice">Loading anime…</p>;
  if (error || !item) return <p className="notice">{error || 'Anime not found.'}</p>;

  const metaLine = [
    item.format,
    item.year,
    item.rating ? `★ ${item.rating}` : null,
    item.episodes ? `${item.episodes} eps` : item.status
  ]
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
            <div className="pill-row" style={{ marginBottom: 14 }}>
              {item.genres.map((g) => (
                <Link key={g} href={`/genre/anime/${slugifyGenre(g)}`} className="pill">
                  {g}
                </Link>
              ))}
            </div>
          )}
          <div className="pill-row">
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
          </div>
        </div>
      </section>

      <section className="detail-section">
        <div className="detail-section-head">
          <h2>Source (Senpwai Extensions)</h2>
          <Link href="/settings" className="btn-outline">
            Manage
          </Link>
        </div>
        <div className="pill-row">
          {extensions.map((ext) => (
            <button
              key={ext.id}
              type="button"
              className={`pill${sourceId === ext.id ? ' active' : ''}`}
              onClick={() => setSourceId(ext.id)}
            >
              {enabledIds.includes(ext.id) ? ext.name : `${ext.name} (off)`}
            </button>
          ))}
        </div>
      </section>

      <section className="detail-section">
        <div className="detail-section-head">
          <h2>
            Downloads (Nyaa){activeEpFilter ? ` · Episode ${String(activeEpFilter).padStart(2, '0')}` : ''}
          </h2>
          {activeEpFilter && (
            <button type="button" className="btn-outline" onClick={() => loadReleases(item.title, null)}>
              Show all
            </button>
          )}
        </div>
        <ReleaseList
          items={releases}
          kind="anime"
          posterUrl={item.posterUrl}
          loading={releasesLoading}
          emptyText="No anime releases found on Nyaa for this title yet."
        />
      </section>

      <section className="detail-section">
        <div className="detail-section-head">
          <h2>Episodes ({item.episodeList.length})</h2>
          <div className="pill-row">
            <button
              type="button"
              className="btn-outline"
              onClick={() => setSelected(new Set(item.episodeList.map((e) => e.number)))}
            >
              Select all
            </button>
            <button type="button" className="btn-outline" onClick={() => setSelected(new Set())}>
              Clear
            </button>
            <button
              type="button"
              className="btn-primary"
              disabled={selected.size === 0}
              onClick={queueSelected}
            >
              Download selected ({selected.size})
            </button>
          </div>
        </div>

        <div className="episode-list">
          {item.episodeList.map((ep) => {
            const isChecked = selected.has(ep.number);
            return (
              <div key={ep.number} className={`episode-row${isChecked ? ' selected' : ''}`}>
                <input type="checkbox" checked={isChecked} onChange={() => toggleEp(ep.number)} />
                <span className="ep-num">E{String(ep.number).padStart(2, '0')}</span>
                <span className="ep-title" style={{ flex: 1 }}>
                  {ep.title}
                </span>
                <button
                  type="button"
                  className="btn-outline"
                  style={{ minHeight: 30, padding: '0 10px', fontSize: 11 }}
                  onClick={() => loadReleases(item.title, ep.number)}
                >
                  Find links
                </button>
              </div>
            );
          })}
        </div>
      </section>
    </>
  );
}
