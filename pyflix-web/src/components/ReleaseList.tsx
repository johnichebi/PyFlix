'use client';

import { useEffect, useState } from 'react';
import { trackEvent } from '@/lib/analytics';
import { addDownloads } from '@/lib/store';
import type { ReleaseItem } from '@/lib/types';

const FILTER_PILLS = ['4K', '1080p', '720p', '480p', 'All'] as const;

function seederTone(seeders: number): { cls: string; label: string } {
  if (seeders >= 50) return { cls: 'health-good', label: 'Healthy' };
  if (seeders >= 10) return { cls: 'health-mid', label: 'Moderate' };
  return { cls: 'health-low', label: 'Low' };
}

function pickDefaultQuality(items: ReleaseItem[]): (typeof FILTER_PILLS)[number] {
  for (const q of ['1080p', '720p', '4K', '480p'] as const) {
    if (items.some((r) => r.quality === q)) return q;
  }
  return 'All';
}

export function ReleaseList({
  items,
  kind,
  posterUrl,
  loading,
  emptyText
}: {
  items: ReleaseItem[];
  kind: 'movie' | 'anime' | 'series';
  posterUrl: string | null;
  loading: boolean;
  emptyText: string;
}) {
  const [quality, setQuality] = useState<(typeof FILTER_PILLS)[number]>('1080p');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [queuedId, setQueuedId] = useState<string | null>(null);

  // Default to the best single quality (never "All") and pick the top release when items load.
  useEffect(() => {
    if (!items.length) {
      setSelectedId(null);
      return;
    }
    const defaultQ = pickDefaultQuality(items);
    setQuality(defaultQ);
    const matching = defaultQ === 'All' ? items : items.filter((r) => r.quality === defaultQ);
    setSelectedId(matching[0]?.id ?? items[0].id);
  }, [items]);

  const visible = quality === 'All' ? items : items.filter((r) => r.quality === quality);
  const activeRelease = visible.find((r) => r.id === selectedId) ?? null;

  function handleQualityChange(q: (typeof FILTER_PILLS)[number]) {
    setQuality(q);
    const matching = q === 'All' ? items : items.filter((r) => r.quality === q);
    if (!matching.some((r) => r.id === selectedId)) {
      setSelectedId(matching[0]?.id ?? null);
    }
  }

  async function copyMagnet(item: ReleaseItem) {
    trackEvent('copy_magnet', { title: item.title, quality: item.quality, source: item.tracker });
    try {
      await navigator.clipboard.writeText(item.magnetUrl);
      setCopiedId(item.id);
      setTimeout(() => setCopiedId((prev) => (prev === item.id ? null : prev)), 1800);
    } catch {
      // Ignore clipboard failures on restricted contexts.
    }
  }

  function queueRelease(item: ReleaseItem) {
    trackEvent('queue_release', { title: item.title, quality: item.quality, source: item.tracker, kind });
    addDownloads([
      {
        id: item.id,
        title: item.title,
        source: item.tracker,
        kind,
        posterUrl,
        addedAt: Date.now(),
        status: 'ready',
        magnetUrl: item.magnetUrl,
        torrentUrl: item.torrentUrl,
        quality: item.quality,
        size: item.size
      }
    ]);
    setQueuedId(item.id);
    setTimeout(() => setQueuedId((prev) => (prev === item.id ? null : prev)), 1800);
  }

  if (loading) {
    return (
      <div className="list-stack">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="skeleton-row" aria-hidden="true" />
        ))}
      </div>
    );
  }

  if (!items.length) {
    return <p className="notice">{emptyText}</p>;
  }

  return (
    <>
      <div className="pill-row" style={{ marginBottom: 14 }}>
        {FILTER_PILLS.map((q) => {
          const count = q === 'All' ? items.length : items.filter((r) => r.quality === q).length;
          if (q !== 'All' && count === 0) return null;
          return (
            <button
              key={q}
              type="button"
              className={`pill${quality === q ? ' active' : ''}`}
              onClick={() => handleQualityChange(q)}
            >
              {q} ({count})
            </button>
          );
        })}
      </div>

      {activeRelease && (
        <div className="selected-release-bar">
          <div className="list-info">
            <span className="selected-release-label">Selected release</span>
            <strong title={activeRelease.title}>{activeRelease.title}</strong>
            <p className="release-meta-line">
              <span className={`health-dot ${seederTone(activeRelease.seeders).cls}`} />
              <span className="quality-tag">{activeRelease.quality}</span>
              <span>{activeRelease.size}</span>
              <span>·</span>
              <span>{activeRelease.seeders} seeders</span>
              <span>·</span>
              <span>{activeRelease.tracker}</span>
            </p>
          </div>
          <div className="release-actions">
            {activeRelease.torrentUrl && (
              <a
                href={activeRelease.torrentUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-primary"
                style={{ minHeight: 36, padding: '0 14px', fontSize: 12 }}
                onClick={() => trackEvent('click_torrent', { title: activeRelease.title, quality: activeRelease.quality, source: activeRelease.tracker })}
              >
                Download .torrent
              </a>
            )}
            <a
              href={activeRelease.magnetUrl}
              className={activeRelease.torrentUrl ? 'btn-outline' : 'btn-primary'}
              style={{ minHeight: 36, padding: '0 14px', fontSize: 12 }}
              onClick={() => trackEvent('click_magnet', { title: activeRelease.title, quality: activeRelease.quality, source: activeRelease.tracker })}
            >
              {activeRelease.torrentUrl ? 'Magnet' : 'Download (Magnet)'}
            </a>
            <button
              type="button"
              className="btn-outline"
              style={{ minHeight: 36, padding: '0 12px', fontSize: 12 }}
              onClick={() => copyMagnet(activeRelease)}
            >
              {copiedId === activeRelease.id ? 'Copied' : 'Copy'}
            </button>
            <button
              type="button"
              className="btn-outline"
              style={{ minHeight: 36, padding: '0 12px', fontSize: 12 }}
              onClick={() => queueRelease(activeRelease)}
            >
              {queuedId === activeRelease.id ? 'Queued' : 'Queue'}
            </button>
          </div>
        </div>
      )}

      <div className="apk-callout">
        <div className="list-info">
          <strong>Prefer 1-click in-app downloads on Android?</strong>
          <p>The PyFlix Android APK downloads magnets straight inside the app with a built-in torrent engine.</p>
        </div>
        <a
          href="https://github.com/johnichebi/PyFlix/releases/latest"
          target="_blank"
          rel="noopener noreferrer"
          className="btn-primary"
          style={{ minHeight: 36, padding: '0 14px', fontSize: 12 }}
          onClick={() => trackEvent('download_apk', { source: 'release_list' })}
        >
          Get Android APK
        </a>
      </div>

      <div className="list-stack">
        {visible.map((r) => {
          const health = seederTone(r.seeders);
          const isSelected = r.id === selectedId;
          return (
            <div
              key={r.id}
              role="button"
              tabIndex={0}
              className={`release-row release-selectable${isSelected ? ' is-selected' : ''}`}
              onClick={() => setSelectedId(r.id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setSelectedId(r.id);
                }
              }}
            >
              <div className="release-select-dot" aria-hidden="true">
                {isSelected && <span />}
              </div>
              <div className="list-info">
                <strong title={r.title}>{r.title}</strong>
                <p className="release-meta-line">
                  <span className={`health-dot ${health.cls}`} title={`${health.label} swarm`} />
                  <span className="quality-tag">{r.quality}</span>
                  <span>{r.size}</span>
                  <span>·</span>
                  <span>{r.seeders} seeders</span>
                  <span>·</span>
                  <span>{r.tracker}</span>
                </p>
              </div>
              <div className="release-actions" onClick={(e) => e.stopPropagation()}>
                {r.torrentUrl && (
                  <a
                    href={r.torrentUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={isSelected ? 'btn-primary' : 'btn-outline'}
                    style={{ minHeight: 34, padding: '0 12px', fontSize: 12 }}
                    onClick={() => trackEvent('click_torrent', { title: r.title, quality: r.quality, source: r.tracker })}
                  >
                    .torrent
                  </a>
                )}
                <a
                  href={r.magnetUrl}
                  className={isSelected && !r.torrentUrl ? 'btn-primary' : 'btn-outline'}
                  style={{ minHeight: 34, padding: '0 12px', fontSize: 12 }}
                  onClick={() => trackEvent('click_magnet', { title: r.title, quality: r.quality, source: r.tracker })}
                >
                  Magnet
                </a>
                <button
                  type="button"
                  className="btn-outline"
                  style={{ minHeight: 34, padding: '0 12px', fontSize: 12 }}
                  onClick={() => copyMagnet(r)}
                >
                  {copiedId === r.id ? 'Copied' : 'Copy'}
                </button>
                <button
                  type="button"
                  className="btn-outline"
                  style={{ minHeight: 34, padding: '0 12px', fontSize: 12 }}
                  onClick={() => queueRelease(r)}
                >
                  {queuedId === r.id ? 'Queued' : 'Queue'}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}
