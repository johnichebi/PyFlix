import Link from 'next/link';

export default function GuidePage() {
  return (
    <>
      <div className="page-header">
        <div>
          <h1>Guide</h1>
          <p>How PyFlix works across Web, Windows, and Android.</p>
        </div>
      </div>

      <div className="list-stack" style={{ gap: 14 }}>
        <div className="notice">
          <strong style={{ color: 'var(--text)', display: 'block', marginBottom: 6 }}>
            1. Zero API keys required to browse
          </strong>
          Movies, Nollywood, and TV shows load live from <strong>Cinemeta</strong>. Anime and full episode
          lists load live from <strong>AniList GraphQL</strong>. Open <Link href="/" style={{ textDecoration: 'underline' }}>Home</Link> or{' '}
          <Link href="/discover" style={{ textDecoration: 'underline' }}>Discover</Link> and start searching immediately.
        </div>

        <div className="notice">
          <strong style={{ color: 'var(--text)', display: 'block', marginBottom: 6 }}>
            2. Anime sources (Senpwai Extensions)
          </strong>
          Visit <Link href="/settings" style={{ textDecoration: 'underline' }}>Settings</Link> to view and enable
          extensions (<code>AnimeHeaven</code>, <code>AnimePahe</code>, <code>Nyaa</code>, <code>TokyoInsider</code>).
          Open any anime title to pick a source, multi-select episodes, and send them to Downloads.
        </div>

        <div className="notice">
          <strong style={{ color: 'var(--text)', display: 'block', marginBottom: 6 }}>
            3. Native downloading (Tauri v2 Desktop &amp; Android)
          </strong>
          Browsers cannot directly run torrent clients or bypass third-party CORS restrictions. The lightweight{' '}
          <strong>PyFlix Tauri v2</strong> app embeds <strong>MovieBox-TUI</strong> providers (<code>MovieBox</code>,{' '}
          <code>4KHDHub</code>, <code>Dramachi</code>, Stremio addons) and a native Rust HTTP relay so requests run
          directly on your device with zero CORS.
        </div>

        <div className="notice">
          <strong style={{ color: 'var(--text)', display: 'block', marginBottom: 6 }}>
            4. Bookmarks &amp; Downloads queue
          </strong>
          Your saved titles and queued episodes are stored locally in your browser/app storage so you never lose
          your list when refreshing or switching tabs.
        </div>
      </div>
    </>
  );
}
