'use client';

import { useEffect, useState } from 'react';
import { trackEvent } from '@/lib/analytics';
import { addDownloads, clearDownloads, getDownloads, removeDownload } from '@/lib/store';
import type { QueuedDownload, ReleaseItem } from '@/lib/types';

export default function DownloadsPage() {
  const [items, setItems] = useState<QueuedDownload[]>([]);
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Record<string, string>>({});

  useEffect(() => {
    const sync = () => setItems(getDownloads());
    sync();
    window.addEventListener('pyflix:downloads-changed', sync);
    return () => window.removeEventListener('pyflix:downloads-changed', sync);
  }, []);

  async function resolveMissingLink(item: QueuedDownload) {
    setResolvingId(item.id);
    setFeedback((prev) => ({ ...prev, [item.id]: '' }));
    try {
      const epMatch = item.title.match(/Episode\s*(\d+)/i);
      const cleanTitle = item.title.replace(/\s*Episode\s*\d+.*$/i, '').trim();
      const qs = new URLSearchParams({
        kind: item.kind === 'anime' ? 'anime' : 'movie',
        q: cleanTitle
      });
      if (epMatch) qs.set('episode', epMatch[1]);

      const res = await fetch(`/api/releases?${qs.toString()}`);
      const data = (await res.json()) as { items?: ReleaseItem[]; source?: string };
      const best = data.items?.[0];
      if (!best) {
        setFeedback((prev) => ({ ...prev, [item.id]: 'No public magnet or torrent found for this title yet.' }));
        return;
      }

      const updated: QueuedDownload = {
        ...item,
        source: best.tracker,
        status: 'ready',
        magnetUrl: best.magnetUrl,
        torrentUrl: best.torrentUrl,
        quality: best.quality,
        size: best.size
      };
      removeDownload(item.id);
      setItems(addDownloads([updated]));
      setFeedback((prev) => ({ ...prev, [item.id]: `Resolved ${best.quality} release (${best.size}) from ${best.tracker}.` }));
    } catch {
      setFeedback((prev) => ({ ...prev, [item.id]: 'Could not reach release resolver. Try again.' }));
    } finally {
      setResolvingId(null);
    }
  }

  async function copyMagnet(item: QueuedDownload) {
    if (!item.magnetUrl) return;
    try {
      await navigator.clipboard.writeText(item.magnetUrl);
      setCopiedId(item.id);
      setTimeout(() => setCopiedId((prev) => (prev === item.id ? null : prev)), 1800);
    } catch {
      // Ignore clipboard failures on restricted contexts.
    }
  }

  return (
    <>
      <div className="page-header">
        <div>
          <h1>Downloads</h1>
          <p>
            {items.length ? `${items.length} saved item${items.length === 1 ? '' : 's'}` : 'Your queue is empty'}
          </p>
        </div>
        {items.length > 0 && (
          <button
            type="button"
            className="btn-danger"
            onClick={() => {
              clearDownloads();
              setItems([]);
            }}
          >
            Clear all
          </button>
        )}
      </div>

      <div className="apk-callout" style={{ marginBottom: 16 }}>
        <div className="list-info">
          <strong>In-app downloading is built into PyFlix Android</strong>
          <p>
            On web, click <strong>Open Magnet</strong> or <strong>.torrent</strong> to use qBittorrent / LibreTorrent.
            On Android, the APK downloads directly inside the app into <code>Downloads/PyFlix/</code>.
          </p>
        </div>
        <a
          href="https://github.com/johnichebi/PyFlix/releases/latest"
          target="_blank"
          rel="noopener noreferrer"
          className="btn-primary"
          style={{ minHeight: 36, padding: '0 14px', fontSize: 12 }}
          onClick={() => trackEvent('download_apk', { source: 'downloads_page' })}
        >
          Download APK
        </a>
      </div>

      {items.length === 0 ? (
        <p className="notice">Open any movie or anime from Home to pick a release and save it here.</p>
      ) : (
        <div className="list-stack">
          {items.map((item) => {
            const hasLink = Boolean(item.magnetUrl || item.torrentUrl);
            const isResolving = resolvingId === item.id;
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
                      {` · ${hasLink ? 'Link ready' : 'Needs link'}`}
                    </p>
                  </div>
                </div>

                {feedback[item.id] && (
                  <p style={{ margin: 0, fontSize: 12, color: 'var(--text-dim)' }}>{feedback[item.id]}</p>
                )}

                <div className="release-actions">
                  {!hasLink && (
                    <button
                      type="button"
                      className="btn-primary"
                      style={{ minHeight: 34, padding: '0 12px', fontSize: 12 }}
                      disabled={isResolving}
                      onClick={() => resolveMissingLink(item)}
                    >
                      {isResolving ? 'Finding link...' : 'Find link'}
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
                      Download .torrent
                    </a>
                  )}
                  {item.magnetUrl && (
                    <a
                      href={item.magnetUrl}
                      className={item.torrentUrl ? 'btn-outline' : 'btn-primary'}
                      style={{ minHeight: 34, padding: '0 12px', fontSize: 12 }}
                      onClick={() => trackEvent('click_magnet', { title: item.title, source: item.source })}
                    >
                      Open Magnet
                    </a>
                  )}
                  {item.magnetUrl && (
                    <button
                      type="button"
                      className="btn-outline"
                      style={{ minHeight: 34, padding: '0 12px', fontSize: 12 }}
                      onClick={() => copyMagnet(item)}
                    >
                      {copiedId === item.id ? 'Copied' : 'Copy'}
                    </button>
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
