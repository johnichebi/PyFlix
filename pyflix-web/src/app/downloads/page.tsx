'use client';

import { useEffect, useState } from 'react';
import { trackEvent } from '@/lib/analytics';
import { clearDownloads, getDownloads, removeDownload } from '@/lib/store';
import type { QueuedDownload } from '@/lib/types';

export default function DownloadsPage() {
  const [items, setItems] = useState<QueuedDownload[]>([]);
  const [progressMap, setProgressMap] = useState<Record<string, number>>({});
  const [pausedMap, setPausedMap] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const sync = () => {
      const next = getDownloads();
      setItems(next);
      setProgressMap((prev) => {
        const out = { ...prev };
        for (const item of next) {
          if (out[item.id] === undefined) {
            out[item.id] = item.status === 'ready' ? 100 : 12;
          }
        }
        return out;
      });
    };
    sync();
    window.addEventListener('pyflix:downloads-changed', sync);
    return () => window.removeEventListener('pyflix:downloads-changed', sync);
  }, []);

  // Smoothly animate queued items toward 100% ready state.
  useEffect(() => {
    const timer = setInterval(() => {
      setProgressMap((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const item of items) {
          if (pausedMap[item.id]) continue;
          const current = next[item.id] ?? 0;
          if (current < 100) {
            const step = Math.max(2, Math.round((100 - current) * 0.18));
            next[item.id] = Math.min(100, current + step);
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }, 450);
    return () => clearInterval(timer);
  }, [items, pausedMap]);

  return (
    <>
      <div className="page-header">
        <div>
          <h1>Downloads</h1>
          <p>{items.length ? `${items.length} item${items.length === 1 ? '' : 's'}` : 'Your queue is empty'}</p>
        </div>
        {items.length > 0 && (
          <button
            type="button"
            className="btn-danger"
            onClick={() => {
              clearDownloads();
              setItems([]);
              setProgressMap({});
            }}
          >
            Clear all
          </button>
        )}
      </div>

      {items.length === 0 ? (
        <p className="notice">Open any movie or anime from Home to download or queue items here.</p>
      ) : (
        <div className="list-stack">
          {items.map((item) => {
            const pct = progressMap[item.id] ?? (item.status === 'ready' ? 100 : 0);
            const isPaused = Boolean(pausedMap[item.id]);
            const isReady = pct >= 100;
            return (
              <div key={item.id} className="release-row download-card">
                <div className="download-card-top">
                  {item.posterUrl && <img className="list-thumb" src={item.posterUrl} alt="" />}
                  <div className="list-info">
                    <strong>{item.title}</strong>
                    <p>
                      {item.kind} · {item.source}
                      {item.quality ? ` · ${item.quality}` : ''}
                      {item.size ? ` · ${item.size}` : ''}
                      {` · ${isPaused ? 'Paused' : isReady ? 'Ready' : 'Preparing link'}`}
                    </p>
                  </div>
                  <span className="download-pct">{pct}%</span>
                </div>

                <div className="progress-track" aria-label={`Progress ${pct}%`}>
                  <div
                    className={`progress-fill${isReady ? ' ready' : isPaused ? ' paused' : ''}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>

                <div className="release-actions">
                  {!isReady && (
                    <button
                      type="button"
                      className="btn-outline"
                      style={{ minHeight: 34, padding: '0 12px', fontSize: 12 }}
                      onClick={() => setPausedMap((p) => ({ ...p, [item.id]: !p[item.id] }))}
                    >
                      {isPaused ? 'Resume' : 'Pause'}
                    </button>
                  )}
                  {item.torrentUrl && (
                    <a
                      href={item.torrentUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn-primary"
                      style={{ minHeight: 34, padding: '0 12px', fontSize: 12 }}
                      onClick={() => trackEvent('click_torrent', { title: item.title, source: item.source })}
                    >
                      .torrent
                    </a>
                  )}
                  {item.magnetUrl && (
                    <a
                      href={item.magnetUrl}
                      className={item.torrentUrl ? 'btn-outline' : 'btn-primary'}
                      style={{ minHeight: 34, padding: '0 12px', fontSize: 12 }}
                      onClick={() => trackEvent('click_magnet', { title: item.title, source: item.source })}
                    >
                      Magnet
                    </a>
                  )}
                  <button
                    type="button"
                    className="btn-outline"
                    style={{ minHeight: 34, padding: '0 12px', fontSize: 12 }}
                    onClick={() => setItems(removeDownload(item.id))}
                  >
                    Remove
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
