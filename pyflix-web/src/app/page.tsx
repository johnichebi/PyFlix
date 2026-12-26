const REPO_URL = 'https://github.com/johnichebi/PyFlix';
const APK_WORKFLOW_URL = 'https://github.com/johnichebi/PyFlix/actions/workflows/android-apk.yml';

const FEATURES = [
  {
    title: 'Movies, Nollywood & Anime',
    description:
      'Browse trending 2026 releases, Nollywood movies, cartoons, and anime with episode lists and genre filters.'
  },
  {
    title: 'Built-In Downloads',
    description:
      'Native libtorrent4j and Android DownloadManager save files directly into Downloads/PyFlix with real progress.'
  },
  {
    title: 'Senpwai Extensions on Phone',
    description:
      'Runs Senpwai JS extensions locally via QuickJS, with a visible browser verification sheet whenever a site asks.'
  }
];

export default function DownloadPage() {
  return (
    <div className="lp-page">
      <header className="lp-topbar">
        <a className="lp-brand" href="/" aria-label="PyFlix home">
          <img src="/pyflix-logo.png" alt="PyFlix logo" width={28} height={28} />
          <span>PyFlix</span>
        </a>
        <nav className="lp-nav" aria-label="Links">
          <a href={REPO_URL} target="_blank" rel="noopener noreferrer">
            GitHub
          </a>
          <a className="lp-nav-btn" href={APK_WORKFLOW_URL} target="_blank" rel="noopener noreferrer">
            Download APK
          </a>
        </nav>
      </header>

      <main className="lp-main">
        <div className="lp-glow" aria-hidden="true" />

        <img className="lp-logo" src="/pyflix-logo.png" alt="PyFlix app icon" width={88} height={88} />

        <h1 className="lp-title">PyFlix</h1>

        <p className="lp-tagline">
          Discover movies, Nollywood hits, cartoons, and anime. Download directly on Android with zero API keys.
        </p>

        <div className="lp-cta-row">
          <a
            className="lp-primary-btn"
            href={APK_WORKFLOW_URL}
            target="_blank"
            rel="noopener noreferrer"
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M12 3v12m0 0-4.5-4.5M12 15l4.5-4.5M4 18v1a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-1" />
            </svg>
            <span>Download for Android (APK)</span>
          </a>
          <a className="lp-secondary-btn" href={REPO_URL} target="_blank" rel="noopener noreferrer">
            View Source
          </a>
        </div>

        <p className="lp-meta">Android 7.0+ · Free · Open Source · No API keys required</p>

        <section className="lp-features" aria-label="Features">
          {FEATURES.map((item) => (
            <article key={item.title} className="lp-card">
              <h2>{item.title}</h2>
              <p>{item.description}</p>
            </article>
          ))}
        </section>

        <section className="lp-install" aria-label="How to install">
          <h3>Quick install</h3>
          <p>
            Open the latest green run in GitHub Actions, download <strong>PyFlix-Android-Debug-APK</strong>,
            unzip it, and install the APK on your phone.
          </p>
        </section>
      </main>

      <footer className="lp-footer">
        <span>© 2026 PyFlix</span>
        <span aria-hidden="true">·</span>
        <a href={REPO_URL} target="_blank" rel="noopener noreferrer">
          johnichebi/PyFlix
        </a>
      </footer>
    </div>
  );
}
