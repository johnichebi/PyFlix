'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { getBookmarks, getDownloads } from '@/lib/store';
import { trackEvent } from '@/lib/analytics';

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [downloadCount, setDownloadCount] = useState(0);
  const [bookmarkCount, setBookmarkCount] = useState(0);

  useEffect(() => {
    const syncDownloads = () => setDownloadCount(getDownloads().length);
    const syncBookmarks = () => setBookmarkCount(getBookmarks().length);
    syncDownloads();
    syncBookmarks();
    window.addEventListener('pyflix:downloads-changed', syncDownloads);
    window.addEventListener('pyflix:bookmarks-changed', syncBookmarks);
    window.addEventListener('storage', syncDownloads);
    window.addEventListener('storage', syncBookmarks);
    return () => {
      window.removeEventListener('pyflix:downloads-changed', syncDownloads);
      window.removeEventListener('pyflix:bookmarks-changed', syncBookmarks);
      window.removeEventListener('storage', syncDownloads);
      window.removeEventListener('storage', syncBookmarks);
    };
  }, []);

  const isHome = pathname === '/' || pathname.startsWith('/movie/') || pathname.startsWith('/anime/');
  const isGenre = pathname === '/genre' || pathname.startsWith('/genre/') || pathname === '/discover';

  return (
    <div className="shell">
      <nav className="rail" aria-label="Primary navigation">
        <Link href="/" className="rail-brand">
          <img src="/pyflix-logo.png" alt="" width={26} height={26} />
          <span>PyFlix</span>
        </Link>

        <Link href="/" className={`rail-link${isHome ? ' active' : ''}`}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M3 9.5 12 3l9 6.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1Z" />
          </svg>
          <span>Home</span>
        </Link>

        <Link href="/genre" className={`rail-link${isGenre ? ' active' : ''}`}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <rect x="3" y="3" width="7" height="7" rx="1.5" />
            <rect x="14" y="3" width="7" height="7" rx="1.5" />
            <rect x="3" y="14" width="7" height="7" rx="1.5" />
            <rect x="14" y="14" width="7" height="7" rx="1.5" />
          </svg>
          <span>Genre</span>
        </Link>

        <Link href="/bookmarks" className={`rail-link${pathname === '/bookmarks' ? ' active' : ''}`}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1Z" />
          </svg>
          <span>Bookmarks</span>
          {bookmarkCount > 0 && <span className="rail-badge">{bookmarkCount}</span>}
        </Link>

        <Link href="/downloads" className={`rail-link${pathname === '/downloads' ? ' active' : ''}`}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M12 3v12m0 0-4-4m4 4 4-4M4 17v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" />
          </svg>
          <span>Downloads</span>
          {downloadCount > 0 && <span className="rail-badge">{downloadCount}</span>}
        </Link>

        <Link href="/guide" className={`rail-link${pathname === '/guide' ? ' active' : ''}`}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" />
            <path d="M14 2v6h6M8 13h8M8 17h6" />
          </svg>
          <span>Guide</span>
        </Link>

        <Link href="/settings" className={`rail-link${pathname === '/settings' ? ' active' : ''}`}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="12" cy="12" r="3" />
            <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
          </svg>
          <span>Settings</span>
        </Link>
      </nav>

      <main className="main">
        <div className="top-action-bar">
          <Link href="/" className="top-mobile-brand">
            <img src="/pyflix-logo.png" alt="" width={24} height={24} />
            <span>PyFlix</span>
          </Link>
          <a
            href="https://github.com/johnichebi/PyFlix/releases/latest"
            target="_blank"
            rel="noopener noreferrer"
            className="apk-btn"
            onClick={() => trackEvent('download_apk', { platform: 'android' })}
          >
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 3v12m0 0-4-4m4 4 4-4M4 17v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" />
            </svg>
            <span>Download APK</span>
          </a>
        </div>
        <div className="container">{children}</div>
      </main>
    </div>
  );
}
