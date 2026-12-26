'use client';

import { useState } from 'react';
import { trackEvent } from '@/lib/analytics';
import { addDownloads } from '@/lib/store';
import type { ReleaseItem } from '@/lib/types';

const QUALITIES = ['All', '4K', '1080p', '720p', '480p'] as const;

function seederTone(seeders: number): { cls: string; label: string } {
  if (seeders >= 50) return { cls: 'health-good', label: 'Healthy' };
  if (seeders >= 10) return { cls: 'health-mid', label: 'Moderate' };
  return { cls: 'health-low', label: 'Low' };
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
  const [quality, setQuality] = useState<(typeof QUALITIES)[number]>('All');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [queuedId, setQueuedId] = useState<string | null>(null);

  const visible = quality === 'All' ? items : items.filter((r) => r.quality === quality);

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
        {QUALITIES.map((q) => {
          const count = q === 'All' ? items.length : items.filter((r) => r.quality === q).length;
          if (q !== 'All' && count === 0) return null;
          return (
            <button
              key={q}
              type="button"
              className={`pill${quality === q ? ' active' : ''}`}
              onClick={() => setQuality(q)}
            >
              {q} ({count})
            </button>
          );
        })}
      </div>

      <div className="list-stack">
        {visible.map((r) => {
          const health = seederTone(r.seeders);
          return (
            <div key={r.id} className="release-row">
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
              <div className="release-actions">
                {r.torrentUrl && (
                  <a
                    href={r.torrentUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn-primary"
                    style={{ minHeight: 34, padding: '0 12px', fontSize: 12 }}
                    onClick={() => trackEvent('click_torrent', { title: r.title, quality: r.quality, source: r.tracker })}
                  >
                    .torrent
                  </a>
                )}
                <a
                  href={r.magnetUrl}
                  className={r.torrentUrl ? 'btn-outline' : 'btn-primary'}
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
