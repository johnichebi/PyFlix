'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { clearBookmarks, getBookmarks, toggleBookmark } from '@/lib/store';
import type { MediaItem } from '@/lib/types';

export default function BookmarksPage() {
  const [items, setItems] = useState<MediaItem[]>([]);

  useEffect(() => {
    const sync = () => setItems(getBookmarks());
    sync();
    window.addEventListener('pyflix:bookmarks-changed', sync);
    return () => window.removeEventListener('pyflix:bookmarks-changed', sync);
  }, []);

  return (
    <>
      <div className="page-header">
        <div>
          <h1>Bookmarks</h1>
          <p>{items.length ? `${items.length} saved title${items.length === 1 ? '' : 's'}` : 'Save movies and anime for later'}</p>
        </div>
        {items.length > 0 && (
          <button
            type="button"
            className="btn-danger"
            onClick={() => {
              clearBookmarks();
              setItems([]);
            }}
          >
            Clear all
          </button>
        )}
      </div>

      {items.length === 0 ? (
        <p className="notice">Tap Bookmark on any movie or anime detail page to save it here.</p>
      ) : (
        <div className="poster-grid">
          {items.map((item) => {
            const href = item.kind === 'anime' ? `/anime/${item.id}` : `/movie/${item.id}`;
            const meta = [item.kind, item.year, item.rating ? `★ ${item.rating}` : null].filter(Boolean).join(' · ');
            return (
              <div key={`${item.kind}-${item.id}`} className="poster-card">
                <Link href={href} style={{ display: 'flex', flexDirection: 'column', gap: 7, minWidth: 0 }}>
                  <img className="poster-thumb" src={item.posterUrl || ''} alt={item.title} loading="lazy" />
                  <span className="poster-title">{item.title}</span>
                  {meta && <span className="poster-meta">{meta}</span>}
                </Link>
                <button
                  type="button"
                  className="btn-outline"
                  style={{ minHeight: 32, fontSize: 12 }}
                  onClick={() => setItems(toggleBookmark(item))}
                >
                  Remove
                </button>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
