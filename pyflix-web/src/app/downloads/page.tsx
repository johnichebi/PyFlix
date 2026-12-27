'use client';

import { useEffect, useState } from 'react';
import { trackEvent } from '@/lib/analytics';
import { clearDownloads, getDownloads, removeDownload } from '@/lib/store';
import type { QueuedDownload } from '@/lib/types';

interface DirectItem {
  id: string;
  title: string;
  quality: string;
  size: string;
  provider: string;
  url: string;
}

function cleanSearchTitle(raw: string): string {
  return raw
    .replace(/\s*Episode\s*\d+.*$/i, '')
    .replace(/[_\s]+(360p|480p|540p|720p|1080p|2160p|4k).*$/i, '')
    .replace(/_/g, ' ')
    .trim();
}

export default function DownloadsPage() {
  const [items, setItems] = useState<QueuedDownload[]>([]);
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [resolvedLinks, setResolvedLinks] = useState<Record<string, DirectItem>>({});
  const [feedback, setFeedback] = useState<Record<string, string>>({});

  useEffect(() => {
    const sync = () => setItems(getDownloads());
    sync();
    window.addEventListener('pyflix:downloads-changed', sync);
    return () => window.removeEventListener('pyflix:downloads-changed', sync);
  }, []);

  async function findDirectLink(item: QueuedDownload) {
    setResolvingId(item.id);
    setFeedback((prev) => ({ ...prev, [item.id]: '' }));
    try {
      const epMatch = item.title.match(/Episode\s*(\d+)/i);
      const q = cleanSearchTitle(item.title);
      const qs = new URLSearchParams({ q });
      if (item.kind === 'anime') {
        qs.set('type', 'series');
        qs.set('season', '1');
        qs.set('episode', epMatch ? epMatch[1] : '1');
      }

      const res = await fetch(`/api/moviebox?${qs.toString()}`);
      const data = (await res.json()) as { items?: DirectItem[] };
      const list = Array.isArray(data.items) ? data.items : [];
      const best =
        (item.quality && list.find((x) => x.quality.toLowerCase() === item.quality?.toLowerCase())) ||
        list[0];

      if (!best) {
        setFeedback((prev) => ({ ...prev, [item.id]: `No direct MP4/MKV link found for "${q}".` }));
        return;
      }

      setResolvedLinks((prev) => ({ ...prev, [item.id]: best }));
      setFeedback((prev) => ({
        ...prev,
        [item.id]: `Ready: ${best.quality} (${best.size}) from ${best.provider}.`
      }));
    } catch {
      setFeedback((prev) => ({ ...prev, [item.id]: 'Could not reach MovieBox backend. Try again.' }));
    } finally {
      setResolvingId(null);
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
          <strong>Direct MP4 &amp; MKV downloads on Web, Windows &amp; Android</strong>
          <p>
            Movies and anime download directly from <strong>Dramachi &amp; MovieBox</strong> with pause/resume support.
            Get the lightweight <strong>11.75 MB</strong> Android APK for the exact same app experience on your phone.
          </p>
        </div>
        <a
          href="/api/download/android"
          download="PyFlix-Android.apk"
          className="btn-primary"
          style={{ minHeight: 36, padding: '0 14px', fontSize: 12 }}
          onClick={() => trackEvent('download_apk', { source: 'downloads_page' })}
        >
          Download APK
        </a>
      </div>

      {items.length === 0 ? (
        <p className="notice">Open any movie or anime from Home to download or save it here.</p>
      ) : (
        <div className="list-stack">
          {items.map((item) => {
            const direct = resolvedLinks[item.id];
            const isResolving = resolvingId === item.id;
            return (
              <div key={item.id} className="release-row download-card">
                <div className="download-card-top">
                  {item.posterUrl && <img className="list-thumb" src={item.posterUrl} alt="" />}
                  <div className="list-info">
                    <strong>{item.title}</strong>
                    <p>
                      {item.kind} · {direct ? direct.provider : item.source}
                      {direct ? ` · ${direct.quality}` : item.quality ? ` · ${item.quality}` : ''}
                      {direct ? ` · ${direct.size}` : item.size ? ` · ${item.size}` : ''}
                      {` · ${direct ? 'Ready' : 'Saved'}`}
                    </p>
                  </div>
                </div>

                {feedback[item.id] && (
                  <p style={{ margin: 0, fontSize: 12, color: 'var(--text-dim)' }}>{feedback[item.id]}</p>
                )}

                <div className="release-actions">
                  {direct ? (
                    <a
                      href={direct.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      referrerPolicy="no-referrer"
                      download
                      className="btn-primary"
                      style={{ minHeight: 34, padding: '0 14px', fontSize: 12 }}
                    >
                      Download MP4 ({direct.quality})
                    </a>
                  ) : (
                    <button
                      type="button"
                      className="btn-primary"
                      style={{ minHeight: 34, padding: '0 12px', fontSize: 12 }}
                      disabled={isResolving}
                      onClick={() => findDirectLink(item)}
                    >
                      {isResolving ? 'Getting link...' : 'Get Direct MP4'}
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
