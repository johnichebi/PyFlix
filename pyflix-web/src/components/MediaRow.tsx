import Link from 'next/link';
import type { MediaItem } from '@/lib/types';

export function MediaRow({
  title,
  items,
  actionHref,
  actionLabel,
  scroll = false,
  badgeLabel = 'MP4'
}: {
  title: string;
  items: MediaItem[];
  actionHref?: string;
  actionLabel?: string;
  scroll?: boolean;
  badgeLabel?: string | null;
}) {
  return (
    <section className="row-section">
      <div className="row-head">
        <h2>{title}</h2>
        {actionHref && actionLabel && (
          <Link href={actionHref} className="row-action">
            {actionLabel} →
          </Link>
        )}
      </div>
      <div className={scroll ? 'poster-scroll' : 'poster-grid'}>
        {items.map((item) => {
          const href = item.kind === 'anime' ? `/anime/${item.id}` : `/movie/${item.id}`;
          const meta = [item.year, item.rating ? `★ ${item.rating}` : null].filter(Boolean).join(' · ');
          return (
            <Link key={`${item.kind}-${item.id}`} href={href} className="poster-card">
              <div className="poster-media-wrap">
                <img className="poster-thumb" src={item.posterUrl || ''} alt={item.title} loading="lazy" />
                {badgeLabel && <span className="poster-mp4-badge">{badgeLabel}</span>}
              </div>
              <span className="poster-title">{item.title}</span>
              {meta && <span className="poster-meta">{meta}</span>}
            </Link>
          );
        })}
      </div>
    </section>
  );
}
