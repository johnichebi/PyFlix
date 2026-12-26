'use client';

type EventPayload = Record<string, string | number | boolean | null | undefined>;

declare global {
  interface Window {
    va?: (event: string, data?: Record<string, unknown>) => void;
  }
}

/**
 * Zero-backend analytics helper.
 * Automatically forwards events to Vercel Web Analytics when installed/active,
 * and falls back silently with local event counts for quick inspection.
 */
export function trackEvent(name: string, payload?: EventPayload): void {
  if (typeof window === 'undefined') return;
  try {
    if (typeof window.va === 'function') {
      window.va('event', { name, ...payload });
    }
    const key = 'pyflix_analytics_counts_v1';
    const raw = JSON.parse(localStorage.getItem(key) || '{}') as Record<string, number>;
    raw[name] = (raw[name] || 0) + 1;
    localStorage.setItem(key, JSON.stringify(raw));
  } catch {
    // Never disrupt UX for analytics.
  }
}
