export type MediaItem = {
  id: string;
  kind: 'movie' | 'series' | 'anime';
  title: string;
  year: string | null;
  rating: string | null;
  posterUrl: string | null;
  overview: string;
  format?: string;
  episodes?: number | null;
};

export type EpisodeItem = {
  number: number;
  title: string;
  thumbnail: string | null;
};

export type AnimeDetail = MediaItem & {
  status: string | null;
  bannerUrl: string | null;
  genres: string[];
  episodeList: EpisodeItem[];
};

export type MovieDetail = MediaItem & {
  runtime: string | null;
  genres: string[];
  cast: string[];
  director: string[];
};

export type SenpwaiExtension = {
  id: string;
  name: string;
  version: string;
  apiVersion: number;
  path: string;
  iconUrl: string;
};

export type ReleaseItem = {
  id: string;
  title: string;
  quality: string;
  size: string;
  seeders: number;
  leechers: number;
  tracker: string;
  infoHash: string;
  magnetUrl: string;
  torrentUrl: string | null;
};

export type QueuedDownload = {
  id: string;
  title: string;
  source: string;
  kind: 'anime' | 'movie' | 'series';
  posterUrl: string | null;
  addedAt: number;
  status: 'queued' | 'ready';
  magnetUrl?: string | null;
  torrentUrl?: string | null;
  quality?: string | null;
  size?: string | null;
};
