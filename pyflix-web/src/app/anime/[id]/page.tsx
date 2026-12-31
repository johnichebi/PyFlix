'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ReleaseList } from '@/components/ReleaseList';
import { SubtitleNoticeModal, useSubtitleLanguage } from '@/components/SubtitleNoticeModal';
import { triggerUrlDownload } from '@/lib/browserDownload';
import { slugifyGenre } from '@/lib/genres';
import { addDownloads, getEnabledExtensions, isBookmarked, toggleBookmark } from '@/lib/store';
import {
  dismissSubtitleNotice,
  downloadSubtitle,
  isSubtitleNoticeDismissed,
  shouldIncludeSubtitle
} from '@/lib/subtitles';
import type { AnimeDetail, ReleaseItem, SenpwaiExtension } from '@/lib/types';

interface DirectItem {
  id: string;
  title: string;
  quality: string;
  size: string;
  provider: string;
  url: string;
  codec: string | null;
  filename: string | null;
}

type PendingDownload =
  | { kind: 'episode'; episode: number; resolved: DirectItem | null }
  | { kind: 'bulk'; episodes: number[] };

const QUALITY_SUGGESTIONS = [
  { id: 'auto', label: 'Auto (Recommended)' },
  { id: '360p', label: '360p (Smallest)' },
  { id: '480p', label: '480p (Balanced)' },
  { id: '720p', label: '720p (HD)' },
  { id: '1080p', label: '1080p (Best)' }
] as const;

type QualityPref = (typeof QUALITY_SUGGESTIONS)[number]['id'];

function pickByQuality(list: DirectItem[], pref: QualityPref): DirectItem | null {
  if (!list.length) return null;
  if (pref !== 'auto') {
    const exact = list.find((x) => x.quality.toLowerCase() === pref);
    if (exact) return exact;
  }
  for (const q of ['480p', '720p', '360p', '1080p']) {
    const hit = list.find((x) => x.quality.toLowerCase() === q);
    if (hit) return hit;
  }
  return list[0];
}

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
  const [qualityPref, setQualityPref] = useState<QualityPref>('auto');
  const [directMap, setDirectMap] = useState<Record<number, DirectItem | null>>({});
  const [directBusy, setDirectBusy] = useState(false);
  const [directMsg, setDirectMsg] = useState<string | null>(null);
  const [subBusy, setSubBusy] = useState<number | null>(null);
  const [subtitleLang, setSubtitleLang] = useSubtitleLanguage();
  const [pendingDownload, setPendingDownload] = useState<PendingDownload | null>(null);
  const [showTorrents, setShowTorrents] = useState(false);
  const [activeRange, setActiveRange] = useState<number>(0);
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

  async function fetchDirectEpisode(num: number): Promise<DirectItem | null> {
    if (!item) return null;
    try {
      const qs = new URLSearchParams({
        q: item.title,
        type: 'series',
        season: '1',
        episode: String(num),
        show: item.title,
        anime: '1'
      });
      if (item.year && /^\d{4}$/.test(item.year)) qs.set('year', item.year);
      const res = await fetch(`/api/moviebox?${qs.toString()}`);
      const data = (await res.json()) as { items?: DirectItem[] };
      return pickByQuality(Array.isArray(data.items) ? data.items : [], qualityPref);
    } catch {
      return null;
    }
  }

  async function resolveDirectEpisodes(epNumbers: number[], includeSubtitle: boolean) {
    if (!item || epNumbers.length === 0) return;
    setDirectBusy(true);
    const episodes = [...epNumbers].sort((a, b) => a - b);
    const nextMap: Record<number, DirectItem | null> = { ...directMap };
    let found = 0;
    let subtitles = 0;

    for (let index = 0; index < episodes.length; index++) {
      const num = episodes[index];
      setDirectMsg(
        `Episode ${String(num).padStart(2, '0')}: downloading ${
          includeSubtitle ? 'video and subtitle' : 'video'
        } (${index + 1}/${episodes.length})...`
      );
      const picked = await fetchDirectEpisode(num);
      nextMap[num] = picked;
      if (picked) {
        found++;
        triggerUrlDownload(picked.url, picked.filename);
        if (includeSubtitle && picked.filename) {
          const result = await downloadSubtitle({
            title: item.title,
            type: 'series',
            season: 1,
            episode: num,
            year: item.year,
            filename: picked.filename,
            lang: subtitleLang
          });
          if (result.ok) subtitles++;
        }
      }
      setDirectMap({ ...nextMap });
    }

    if (found === 0) {
      setDirectMsg('No direct MP4 found on MovieBox for these episodes. Try Nyaa releases above.');
    } else if (!includeSubtitle) {
      setDirectMsg(`Started ${found}/${episodes.length} video download(s).`);
    } else if (subtitles === found) {
      setDirectMsg(`Started ${found}/${episodes.length} video download(s) and saved ${subtitles} subtitle(s).`);
    } else {
      setDirectMsg(
        `Started ${found}/${episodes.length} video download(s) and saved ${subtitles} subtitle(s). ${found - subtitles} episode(s) did not get a subtitle.`
      );
    }
    setDirectBusy(false);
  }

  async function handleEpisodeDownload(epNum: number, resolved: DirectItem, includeSubtitle: boolean) {
    if (!item) return;
    const epLabel = String(epNum).padStart(2, '0');
    triggerUrlDownload(resolved.url, resolved.filename);

    if (!includeSubtitle) {
      setDirectMsg(`Episode ${epLabel}: video download started.`);
      return;
    }

    if (!resolved.filename) {
      setDirectMsg(`Episode ${epLabel}: video download started, but this link has no subtitle support.`);
      return;
    }

    setSubBusy(epNum);
    setDirectMsg(`Episode ${epLabel}: video download started. Fetching the subtitle...`);

    const result = await downloadSubtitle({
      title: item.title,
      type: 'series',
      season: 1,
      episode: epNum,
      year: item.year,
      filename: resolved.filename,
      lang: subtitleLang
    });

    setDirectMsg(
      result.ok
        ? `Episode ${epLabel}: video download started and subtitle saved: ${result.filename}`
        : `Episode ${epLabel}: video download started, but the subtitle failed: ${result.error}`
    );
    setSubBusy(null);
  }

  async function downloadEpisodeCombined(
    epNum: number,
    existing: DirectItem | null | undefined,
    includeSubtitle: boolean
  ) {
    if (!item) return;
    let resolved = existing || directMap[epNum] || null;

    if (!resolved) {
      setDirectBusy(true);
      setDirectMsg(`Resolving direct MP4 link for Episode ${String(epNum).padStart(2, '0')}…`);
      resolved = await fetchDirectEpisode(epNum);
      setDirectMap((prev) => ({ ...prev, [epNum]: resolved }));
      setDirectBusy(false);
    }

    if (!resolved) {
      setDirectMsg(
        `No direct MP4 found on MovieBox for Episode ${String(epNum).padStart(2, '0')}. Try Nyaa releases below.`
      );
      return;
    }

    await handleEpisodeDownload(epNum, resolved, includeSubtitle);
  }

  function requestEpisodeDownload(epNum: number, existing?: DirectItem | null) {
    if (isSubtitleNoticeDismissed()) {
      void downloadEpisodeCombined(epNum, existing, shouldIncludeSubtitle());
      return;
    }
    setPendingDownload({
      kind: 'episode',
      episode: epNum,
      resolved: existing || directMap[epNum] || null
    });
  }

  function requestBulkDownload() {
    if (selected.size === 0) return;
    const episodes = [...selected].sort((a, b) => a - b);
    if (isSubtitleNoticeDismissed()) {
      void resolveDirectEpisodes(episodes, shouldIncludeSubtitle());
      return;
    }
    setPendingDownload({ kind: 'bulk', episodes });
  }

  async function confirmPendingDownload({
    dontShowAgain,
    includeSubtitle
  }: {
    dontShowAgain: boolean;
    includeSubtitle: boolean;
  }) {
    if (dontShowAgain) dismissSubtitleNotice(includeSubtitle);
    const pending = pendingDownload;
    setPendingDownload(null);
    if (!pending) return;
    if (pending.kind === 'bulk') {
      await resolveDirectEpisodes(pending.episodes, includeSubtitle);
      return;
    }
    await downloadEpisodeCombined(pending.episode, pending.resolved, includeSubtitle);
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
            More sources (Torrents){activeEpFilter ? ` · Episode ${String(activeEpFilter).padStart(2, '0')}` : ''}
          </h2>
          <div className="pill-row">
            {activeEpFilter && (
              <button type="button" className="btn-outline" onClick={() => loadReleases(item.title, null)}>
                Show all
              </button>
            )}
            <button
              type="button"
              className="btn-outline"
              onClick={() => setShowTorrents((v) => !v)}
            >
              {showTorrents ? 'Hide torrents' : `Show torrents (${releases.length})`}
            </button>
          </div>
        </div>
        {showTorrents && (
          <ReleaseList
            items={releases}
            kind="anime"
            posterUrl={item.posterUrl}
            loading={releasesLoading}
            emptyText="No anime releases found on Nyaa for this title yet."
          />
        )}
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
              disabled={selected.size === 0 || directBusy || subBusy !== null}
              onClick={requestBulkDownload}
            >
              {directBusy ? 'Downloading...' : `Download MP4 (${selected.size})`}
            </button>
            <button
              type="button"
              className="btn-outline"
              disabled={selected.size === 0}
              onClick={queueSelected}
            >
              Queue torrents ({selected.size})
            </button>
          </div>
        </div>

        <div className="pill-row" style={{ marginBottom: 12 }}>
          <span className="detail-meta" style={{ margin: 0, alignSelf: 'center' }}>
            Quality suggestion:
          </span>
          {QUALITY_SUGGESTIONS.map((q) => (
            <button
              key={q.id}
              type="button"
              className={`pill${qualityPref === q.id ? ' active' : ''}`}
              onClick={() => setQualityPref(q.id)}
            >
              {q.label}
            </button>
          ))}
        </div>

        {directMsg && (
          <p className="notice" style={{ marginBottom: 12 }}>
            {directMsg}
          </p>
        )}

        {item.episodeList.length > 12 && (
          <div className="pill-row" style={{ marginBottom: 12 }}>
            {Array.from({ length: Math.ceil(item.episodeList.length / 12) }).map((_, idx) => {
              const start = idx * 12 + 1;
              const end = Math.min((idx + 1) * 12, item.episodeList.length);
              return (
                <button
                  key={idx}
                  type="button"
                  className={`pill${activeRange === idx ? ' active' : ''}`}
                  onClick={() => {
                    setActiveRange(idx);
                    const slice = item.episodeList.slice(idx * 12, (idx + 1) * 12).map((e) => e.number);
                    setSelected(new Set(slice));
                  }}
                >
                  {start}–{end}
                </button>
              );
            })}
          </div>
        )}

        <div className="episode-list">
          {item.episodeList.slice(activeRange * 12, (activeRange + 1) * 12).map((ep) => {
            const isChecked = selected.has(ep.number);
            const resolved = directMap[ep.number];
            return (
              <div key={ep.number} className={`episode-row${isChecked ? ' selected' : ''}`}>
                <input type="checkbox" checked={isChecked} onChange={() => toggleEp(ep.number)} />
                <span className="ep-num">E{String(ep.number).padStart(2, '0')}</span>
                <span className="ep-title" style={{ flex: 1 }}>
                  {ep.title}
                </span>
                {resolved ? (
                  resolved.filename ? (
                    <button
                      type="button"
                      className="btn-primary"
                      disabled={directBusy || subBusy === ep.number}
                      title="Download this episode"
                      style={{ minHeight: 30, padding: '0 10px', fontSize: 11 }}
                      onClick={() => requestEpisodeDownload(ep.number, resolved)}
                    >
                      {subBusy === ep.number
                        ? 'Downloading...'
                        : `MP4 (${resolved.quality} · ${resolved.size})`}
                    </button>
                  ) : (
                    <a
                      href={resolved.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      referrerPolicy="no-referrer"
                      download
                      className="btn-primary"
                      style={{ minHeight: 30, padding: '0 10px', fontSize: 11 }}
                    >
                      MP4 ({resolved.quality} · {resolved.size})
                    </a>
                  )
                ) : (
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={directBusy || subBusy === ep.number}
                    title="Download this episode"
                    style={{ minHeight: 30, padding: '0 10px', fontSize: 11 }}
                    onClick={() => requestEpisodeDownload(ep.number)}
                  >
                    {subBusy === ep.number ? 'Downloading...' : 'MP4'}
                  </button>
                )}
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

      <SubtitleNoticeModal
        open={pendingDownload !== null}
        bulkCount={pendingDownload?.kind === 'bulk' ? pendingDownload.episodes.length : undefined}
        subtitleLang={subtitleLang}
        onSubtitleLangChange={setSubtitleLang}
        onCancel={() => setPendingDownload(null)}
        onConfirm={(options) => {
          void confirmPendingDownload(options);
        }}
      />
    </>
  );
}
