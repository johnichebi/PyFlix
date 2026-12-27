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
            1. Zero API keys required
          </strong>
          Movies, Nollywood hits, and cartoons load live from <strong>Cinemeta</strong>. Anime and full episode
          lists load live from <strong>AniList</strong> (with automatic <strong>Kitsu</strong> fallback). Open{' '}
          <Link href="/" style={{ textDecoration: 'underline' }}>Home</Link> or{' '}
          <Link href="/genre" style={{ textDecoration: 'underline' }}>Genre</Link> to start browsing immediately.
        </div>

        <div className="notice">
          <strong style={{ color: 'var(--text)', display: 'block', marginBottom: 6 }}>
            2. Direct MP4 &amp; MKV downloads
          </strong>
          PyFlix connects to the shared <strong>MovieBox-TUI</strong> backend (<code>Dramachi</code>,{' '}
          <code>MovieBox</code>, <code>4KHDHub</code>) for direct, resumable video downloads (<code>HTTP 206</code>)
          with zero torrent client required. On anime pages, pick a quality suggestion and multi-select episode ranges
          (<code>1–12</code>, <code>13–24</code>) to download in bulk.
        </div>

        <div className="notice">
          <strong style={{ color: 'var(--text)', display: 'block', marginBottom: 6 }}>
            3. Optional torrent backup
          </strong>
          Need a specific BluRay or batch release? Open <strong>More sources (Torrents)</strong> on any movie or anime
          page to grab <code>Torrentio</code>, <code>ApiBay</code>, or <code>Nyaa</code> magnet links for external apps.
        </div>

        <div className="notice">
          <strong style={{ color: 'var(--text)', display: 'block', marginBottom: 6 }}>
            4. Lightweight Desktop &amp; Android apps (Tauri v2)
          </strong>
          One single UI runs everywhere — <strong>11.75 MB Android APK</strong> and <strong>~2–3 MB Windows installer</strong>.
          Download the Android app directly with{' '}
          <a href="/api/download/android" download="PyFlix-Android.apk" style={{ textDecoration: 'underline' }}>
            Download APK
          </a>{' '}
          (no GitHub page redirect).
        </div>
      </div>
    </>
  );
}
