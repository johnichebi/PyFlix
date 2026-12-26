'use client';

import type { MediaItem, QueuedDownload } from './types';

const DOWNLOADS_KEY = 'pyflix_web_downloads_v1';
const BOOKMARKS_KEY = 'pyflix_web_bookmarks_v1';
const EXTENSIONS_KEY = 'pyflix_web_enabled_extensions_v1';
const SEARCH_HISTORY_KEY = 'pyflix_web_search_history_v1';
const REAL_DEBRID_KEY = 'pyflix_realdebrid_key_v1';

export function getRealDebridKey(): string {
  if (typeof window === 'undefined') return '';
  try {
    return localStorage.getItem(REAL_DEBRID_KEY) || '';
  } catch {
    return '';
  }
}

export function setRealDebridKey(key: string): void {
  if (typeof window === 'undefined') return;
  const clean = key.trim();
  if (clean) localStorage.setItem(REAL_DEBRID_KEY, clean);
  else localStorage.removeItem(REAL_DEBRID_KEY);
}

export function getSearchHistory(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = JSON.parse(localStorage.getItem(SEARCH_HISTORY_KEY) || '[]');
    return Array.isArray(raw) ? raw.filter((s) => typeof s === 'string').slice(0, 8) : [];
  } catch {
    return [];
  }
}

export function addSearchHistory(query: string): string[] {
  const clean = query.trim();
  if (!clean) return getSearchHistory();
  const next = [clean, ...getSearchHistory().filter((q) => q.toLowerCase() !== clean.toLowerCase())].slice(0, 8);
  localStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(next));
  return next;
}

export function clearSearchHistory(): void {
  localStorage.setItem(SEARCH_HISTORY_KEY, '[]');
}

export function getDownloads(): QueuedDownload[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = JSON.parse(localStorage.getItem(DOWNLOADS_KEY) || '[]');
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

export function addDownloads(items: QueuedDownload[]): QueuedDownload[] {
  const current = getDownloads();
  const byId = new Map(current.map((d) => [d.id, d]));
  for (const item of items) {
    if (!byId.has(item.id)) byId.set(item.id, item);
  }
  const next = [...byId.values()].sort((a, b) => b.addedAt - a.addedAt);
  localStorage.setItem(DOWNLOADS_KEY, JSON.stringify(next));
  window.dispatchEvent(new Event('pyflix:downloads-changed'));
  return next;
}

export function removeDownload(id: string): QueuedDownload[] {
  const next = getDownloads().filter((d) => d.id !== id);
  localStorage.setItem(DOWNLOADS_KEY, JSON.stringify(next));
  window.dispatchEvent(new Event('pyflix:downloads-changed'));
  return next;
}

export function clearDownloads(): void {
  localStorage.setItem(DOWNLOADS_KEY, '[]');
  window.dispatchEvent(new Event('pyflix:downloads-changed'));
}

export function getBookmarks(): MediaItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = JSON.parse(localStorage.getItem(BOOKMARKS_KEY) || '[]');
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

export function isBookmarked(kind: MediaItem['kind'], id: string): boolean {
  return getBookmarks().some((b) => b.kind === kind && b.id === id);
}

export function toggleBookmark(item: MediaItem): MediaItem[] {
  const current = getBookmarks();
  const exists = current.some((b) => b.kind === item.kind && b.id === item.id);
  const next = exists
    ? current.filter((b) => !(b.kind === item.kind && b.id === item.id))
    : [item, ...current];
  localStorage.setItem(BOOKMARKS_KEY, JSON.stringify(next));
  window.dispatchEvent(new Event('pyflix:bookmarks-changed'));
  return next;
}

export function clearBookmarks(): void {
  localStorage.setItem(BOOKMARKS_KEY, '[]');
  window.dispatchEvent(new Event('pyflix:bookmarks-changed'));
}

export function getEnabledExtensions(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = JSON.parse(localStorage.getItem(EXTENSIONS_KEY) || '[]');
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

export function toggleExtension(id: string): string[] {
  const set = new Set(getEnabledExtensions());
  if (set.has(id)) set.delete(id);
  else set.add(id);
  const next = [...set];
  localStorage.setItem(EXTENSIONS_KEY, JSON.stringify(next));
  return next;
}
