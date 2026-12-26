export type GenreDef = {
  slug: string;
  label: string;
  kind: 'movie' | 'anime';
  /** For movies: Cinemeta genre or search query. */
  movieGenre?: string;
  movieSearch?: string;
  /** For anime: AniList genre vs tag filter. */
  anilistGenre?: string;
  anilistTag?: string;
};

export const MOVIE_GENRES: GenreDef[] = [
  { slug: 'nollywood', label: 'Nollywood & Nigerian', kind: 'movie', movieSearch: 'Nollywood' },
  { slug: 'action', label: 'Action', kind: 'movie', movieGenre: 'Action' },
  { slug: 'adventure', label: 'Adventure', kind: 'movie', movieGenre: 'Adventure' },
  { slug: 'animation', label: 'Animation & Cartoons', kind: 'movie', movieGenre: 'Animation' },
  { slug: 'comedy', label: 'Comedy', kind: 'movie', movieGenre: 'Comedy' },
  { slug: 'crime', label: 'Crime', kind: 'movie', movieGenre: 'Crime' },
  { slug: 'documentary', label: 'Documentary', kind: 'movie', movieGenre: 'Documentary' },
  { slug: 'drama', label: 'Drama', kind: 'movie', movieGenre: 'Drama' },
  { slug: 'family', label: 'Family', kind: 'movie', movieGenre: 'Family' },
  { slug: 'fantasy', label: 'Fantasy', kind: 'movie', movieGenre: 'Fantasy' },
  { slug: 'horror', label: 'Horror', kind: 'movie', movieGenre: 'Horror' },
  { slug: 'mystery', label: 'Mystery', kind: 'movie', movieGenre: 'Mystery' },
  { slug: 'romance', label: 'Romance', kind: 'movie', movieGenre: 'Romance' },
  { slug: 'sci-fi', label: 'Sci-Fi', kind: 'movie', movieGenre: 'Sci-Fi' },
  { slug: 'thriller', label: 'Thriller', kind: 'movie', movieGenre: 'Thriller' },
  { slug: 'war', label: 'War', kind: 'movie', movieGenre: 'War' }
];

export const ANIME_GENRES: GenreDef[] = [
  { slug: 'action', label: 'Action', kind: 'anime', anilistGenre: 'Action' },
  { slug: 'adventure', label: 'Adventure', kind: 'anime', anilistGenre: 'Adventure' },
  { slug: 'comedy', label: 'Comedy', kind: 'anime', anilistGenre: 'Comedy' },
  { slug: 'drama', label: 'Drama', kind: 'anime', anilistGenre: 'Drama' },
  { slug: 'ecchi', label: 'Ecchi', kind: 'anime', anilistGenre: 'Ecchi' },
  { slug: 'fantasy', label: 'Fantasy', kind: 'anime', anilistGenre: 'Fantasy' },
  { slug: 'harem', label: 'Harem', kind: 'anime', anilistTag: 'Female Harem' },
  { slug: 'reverse-harem', label: 'Reverse Harem', kind: 'anime', anilistTag: 'Male Harem' },
  { slug: 'historical', label: 'Historical', kind: 'anime', anilistTag: 'Historical' },
  { slug: 'horror', label: 'Horror', kind: 'anime', anilistGenre: 'Horror' },
  { slug: 'isekai', label: 'Isekai', kind: 'anime', anilistTag: 'Isekai' },
  { slug: 'josei', label: 'Josei', kind: 'anime', anilistTag: 'Josei' },
  { slug: 'magic', label: 'Magic', kind: 'anime', anilistTag: 'Magic' },
  { slug: 'martial-arts', label: 'Martial Arts', kind: 'anime', anilistTag: 'Martial Arts' },
  { slug: 'mecha', label: 'Mecha', kind: 'anime', anilistGenre: 'Mecha' },
  { slug: 'military', label: 'Military', kind: 'anime', anilistTag: 'Military' },
  { slug: 'music', label: 'Music', kind: 'anime', anilistGenre: 'Music' },
  { slug: 'mystery', label: 'Mystery', kind: 'anime', anilistGenre: 'Mystery' },
  { slug: 'psychological', label: 'Psychological', kind: 'anime', anilistGenre: 'Psychological' },
  { slug: 'romance', label: 'Romance', kind: 'anime', anilistGenre: 'Romance' },
  { slug: 'samurai', label: 'Samurai', kind: 'anime', anilistTag: 'Samurai' },
  { slug: 'school', label: 'School', kind: 'anime', anilistTag: 'School' },
  { slug: 'sci-fi', label: 'Sci-Fi', kind: 'anime', anilistGenre: 'Sci-Fi' },
  { slug: 'seinen', label: 'Seinen', kind: 'anime', anilistTag: 'Seinen' },
  { slug: 'shoujo', label: 'Shoujo', kind: 'anime', anilistTag: 'Shoujo' },
  { slug: 'shounen', label: 'Shounen', kind: 'anime', anilistTag: 'Shounen' },
  { slug: 'slice-of-life', label: 'Slice of Life', kind: 'anime', anilistGenre: 'Slice of Life' },
  { slug: 'sports', label: 'Sports', kind: 'anime', anilistGenre: 'Sports' },
  { slug: 'super-power', label: 'Super Power', kind: 'anime', anilistTag: 'Super Power' },
  { slug: 'supernatural', label: 'Supernatural', kind: 'anime', anilistGenre: 'Supernatural' },
  { slug: 'thriller', label: 'Thriller', kind: 'anime', anilistGenre: 'Thriller' },
  { slug: 'vampire', label: 'Vampire', kind: 'anime', anilistTag: 'Vampire' }
];

export function findGenre(kind: string, slug: string): GenreDef | null {
  const list = kind === 'anime' ? ANIME_GENRES : MOVIE_GENRES;
  return list.find((g) => g.slug === slug.toLowerCase()) || null;
}

export function slugifyGenre(label: string): string {
  return label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}
