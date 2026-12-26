'use client';

import { useEffect, useState } from 'react';
import { getEnabledExtensions, toggleExtension } from '@/lib/store';
import type { SenpwaiExtension } from '@/lib/types';

export default function SettingsPage() {
  const [extensions, setExtensions] = useState<SenpwaiExtension[]>([]);
  const [enabled, setEnabled] = useState<string[]>([]);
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
    refresh();
  }, []);

  return (
    <>
      <div className="page-header">
        <div>
          <h1>Settings</h1>
          <p>Manage extensions and preferences for PyFlix.</p>
        </div>
        <button type="button" className="btn-outline" onClick={refresh} disabled={loading}>
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>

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
