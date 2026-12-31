'use client';

import { useEffect, useRef, useState } from 'react';
import {
  SUBTITLE_LANGUAGES,
  getStoredSubtitleLanguage,
  setStoredSubtitleLanguage
} from '@/lib/subtitles';

export function useSubtitleLanguage(): [string, (code: string) => void] {
  const [lang, setLang] = useState('en');

  useEffect(() => {
    setLang(getStoredSubtitleLanguage());
  }, []);

  function update(code: string) {
    setLang(code);
    setStoredSubtitleLanguage(code);
  }

  return [lang, update];
}

function SubtitleLanguagePicker({
  value,
  onChange
}: {
  value: string;
  onChange: (code: string) => void;
}) {
  return (
    <label className="subtitle-language-field">
      <span>Subtitle language</span>
      <span className="subtitle-language-select">
        <select value={value} onChange={(event) => onChange(event.target.value)}>
          {SUBTITLE_LANGUAGES.map((language) => (
            <option key={language.code} value={language.code}>
              {language.label}
            </option>
          ))}
        </select>
        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <path
            d="M5.25 7.5L10 12.25L14.75 7.5"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
    </label>
  );
}

export function SubtitleNoticeModal({
  open,
  bulkCount,
  subtitleLang,
  onSubtitleLangChange,
  onCancel,
  onConfirm
}: {
  open: boolean;
  bulkCount?: number;
  subtitleLang: string;
  onSubtitleLangChange: (code: string) => void;
  onCancel: () => void;
  onConfirm: (options: { dontShowAgain: boolean; includeSubtitle: boolean }) => void;
}) {
  const [dontShowAgain, setDontShowAgain] = useState(false);
  const [includeSubtitle, setIncludeSubtitle] = useState(true);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef(onCancel);

  useEffect(() => {
    cancelRef.current = onCancel;
  }, [onCancel]);

  useEffect(() => {
    if (!open) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setDontShowAgain(false);
    setIncludeSubtitle(true);
    confirmRef.current?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') cancelRef.current();
    }

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      previousFocus?.focus();
    };
  }, [open]);

  if (!open) return null;

  const isBulk = typeof bulkCount === 'number' && bulkCount > 1;
  const confirmLabel = isBulk
    ? includeSubtitle
      ? 'Download episodes'
      : 'Download videos'
    : includeSubtitle
      ? 'Download'
      : 'Download video';

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) cancelRef.current();
      }}
    >
      <div
        className="modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="subtitle-notice-title"
        aria-describedby="subtitle-notice-body"
      >
        <h2 id="subtitle-notice-title">Want subtitles with this download?</h2>
        <p id="subtitle-notice-body">
          {isBulk
            ? `The selected episodes have matching .srt subtitle files. Keep each one in the same folder as its video and players like VLC will load them automatically. Your browser might ask you to allow multiple downloads.`
            : `This episode has a matching .srt subtitle file. Keep it in the same folder as the video and players like VLC will load it automatically. Your browser might ask you to allow multiple downloads.`}
        </p>
        <label className="modal-check">
          <input
            type="checkbox"
            checked={includeSubtitle}
            onChange={(event) => setIncludeSubtitle(event.target.checked)}
          />
          <span>Also download the subtitle (.srt)</span>
        </label>
        {includeSubtitle && (
          <SubtitleLanguagePicker value={subtitleLang} onChange={onSubtitleLangChange} />
        )}
        <label className="modal-check">
          <input
            type="checkbox"
            checked={dontShowAgain}
            onChange={(event) => setDontShowAgain(event.target.checked)}
          />
          <span>Don&apos;t show this again</span>
        </label>
        <div className="modal-actions">
          <button type="button" className="btn-outline" onClick={onCancel}>
            Not now
          </button>
          <button
            ref={confirmRef}
            type="button"
            className="btn-primary"
            onClick={() => onConfirm({ dontShowAgain, includeSubtitle })}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
