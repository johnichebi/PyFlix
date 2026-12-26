'use client';

import { useEffect, useState } from 'react';
import { getEnabledExtensions, getRealDebridKey, setRealDebridKey, toggleExtension } from '@/lib/store';
import type { SenpwaiExtension } from '@/lib/types';

export default function SettingsPage() {
  const [extensions, setExtensions] = useState<SenpwaiExtension[]>([]);
  const [enabled, setEnabled] = useState<string[]>([]);
  const [rdKey, setRdKey] = useState('');
  const [rdSaved, setRdSaved] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function refresh() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/extensions');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Registry failed');
      setExtensions(Array.isArray(data.extensions) ? data.extensions : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load extensions');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    setEnabled(getEnabledExtensions());
    setRdKey(getRealDebridKey());
    refresh();
  }, []);

  function saveDebrid() {
    setRealDebridKey(rdKey);
    setRdSaved(true);
    setTimeout(() => setRdSaved(false), 1800);
  }

  return (
    <>
      <div className="page-header">
        <div>
          <h1>Settings</h1>
          <p>Manage direct downloads, extensions, and preferences for PyFlix.</p>
        </div>
        <button type="button" className="btn-outline" onClick={refresh} disabled={loading}>
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>

      <section className="detail-section">
        <div className="detail-section-head">
          <h2>Direct Browser Downloads (Real-Debrid, optional)</h2>
        </div>
        <p className="notice" style={{ marginBottom: 12 }}>
          Add your own Real-Debrid API token to convert Magnet links into 1-click direct HTTPS <code>.mp4</code> /{' '}
          <code>.mkv</code> downloads right in your browser. Stored only in your browser&apos;s local storage.
        </p>
        <div className="release-row" style={{ gap: 10 }}>
          <input
            type="password"
            value={rdKey}
            onChange={(e) => setRdKey(e.target.value)}
            placeholder="Paste your Real-Debrid API token..."
            aria-label="Real-Debrid API token"
            style={{
              flex: 1,
              minWidth: 220,
              height: 38,
              padding: '0 12px',
              borderRadius: 9,
              border: '1px solid var(--border)',
              background: 'var(--bg)',
              color: 'var(--text)',
              font: 'inherit'
            }}
          />
          <button type="button" className="btn-primary" onClick={saveDebrid}>
            {rdSaved ? 'Saved' : 'Save token'}
          </button>
        </div>
      </section>

      <section className="detail-section">
        <div className="detail-section-head">
          <h2>Extensions (Senpwai)</h2>
          <span style={{ fontSize: 12, color: 'var(--text-dim)' }}>
            {extensions.length} available · {enabled.length} enabled
          </span>
        </div>

        {error && <p className="notice">{error}</p>}
        {loading && !extensions.length && <p className="notice">Loading Senpwai extensions…</p>}

        <div className="list-stack">
          {extensions.map((ext) => {
            const isOn = enabled.includes(ext.id);
            return (
              <div key={ext.id} className="list-row">
                <img className="ext-icon" src={ext.iconUrl} alt="" />
                <div className="list-info">
                  <strong>
                    {ext.name} <span style={{ color: 'var(--text-dim)', fontWeight: 400 }}>v{ext.version}</span>
                  </strong>
                  <p>Senpwai API v{ext.apiVersion} · id: {ext.id}</p>
                </div>
                <button
                  type="button"
                  className={isOn ? 'btn-primary' : 'btn-outline'}
                  onClick={() => setEnabled(toggleExtension(ext.id))}
                >
                  {isOn ? 'Enabled' : 'Enable'}
                </button>
              </div>
            );
          })}
        </div>
      </section>

      <p className="notice">
        Server-side relay active at <code>/api/proxy</code> (blocks local/private hosts for SSRF safety).
      </p>
    </>
  );
}
