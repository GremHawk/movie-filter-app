/** TMDb movie shape used in the app (only fields we need). */
export type TmdbMovie = {
  id: number;
  title: string;
  overview: string;
  release_date: string;
  poster_path: string | null;
};

/** One backdrop still from TMDb /movie/{id}/images */
export type TmdbBackdrop = {
  file_path: string;
  width: number;
  height: number;
  vote_average: number;
};

/** Image used to build the filter (backdrop preferred, poster as fallback). */
export type FilterReference = {
  url: string;
  source: "backdrop" | "poster";
  label: string;
};

type TmdbSearchResponse = {
  results: TmdbMovie[];
};

type TmdbImagesResponse = {
  backdrops: TmdbBackdrop[];
};

const TMDB_BASE = "https://api.themoviedb.org/3";
const TMDB_IMAGE_BASE = "https://image.tmdb.org/t/p";

function getApiKey() {
  const apiKey = process.env.NEXT_PUBLIC_TMDB_API_KEY;
  if (!apiKey) {
    throw new Error("Missing NEXT_PUBLIC_TMDB_API_KEY in .env.local");
  }
  return apiKey;
}

export function getPosterUrl(posterPath: string | null, size: "w185" | "w342" | "w500" = "w342") {
  if (!posterPath) return null;
  return `${TMDB_IMAGE_BASE}/${size}${posterPath}`;
}

export function getBackdropUrl(
  filePath: string | null,
  size: "w300" | "w780" | "w1280" = "w780"
) {
  if (!filePath) return null;
  return `${TMDB_IMAGE_BASE}/${size}${filePath}`;
}

export function getReleaseYear(releaseDate: string) {
  if (!releaseDate) return "—";
  return releaseDate.slice(0, 4);
}

/** Search movies by title using the TMDb API. */
export async function searchMovies(query: string): Promise<TmdbMovie[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const url = new URL(`${TMDB_BASE}/search/movie`);
  url.searchParams.set("api_key", getApiKey());
  url.searchParams.set("query", trimmed);
  url.searchParams.set("language", "en-US");

  const response = await fetch(url.toString());
  if (!response.ok) {
    throw new Error(`TMDb search failed (${response.status})`);
  }

  const data: TmdbSearchResponse = await response.json();
  return data.results ?? [];
}

/** Fetch backdrops for a movie from TMDb /movie/{id}/images */
export async function fetchMovieBackdrops(movieId: number): Promise<TmdbBackdrop[]> {
  const url = new URL(`${TMDB_BASE}/movie/${movieId}/images`);
  url.searchParams.set("api_key", getApiKey());

  const response = await fetch(url.toString());
  if (!response.ok) {
    throw new Error(`TMDb images failed (${response.status})`);
  }

  const data: TmdbImagesResponse = await response.json();
  return data.backdrops ?? [];
}

/** Sort backdrops: higher vote_average first, then larger width. */
export function sortBackdrops(backdrops: TmdbBackdrop[]): TmdbBackdrop[] {
  return [...backdrops].sort((a, b) => {
    if (b.vote_average !== a.vote_average) {
      return b.vote_average - a.vote_average;
    }
    return b.width - a.width;
  });
}

/** Return up to 12 backdrops for the picker (best ones first). */
export function getBackdropPickerList(backdrops: TmdbBackdrop[], maxCount = 12): TmdbBackdrop[] {
  return sortBackdrops(backdrops).slice(0, maxCount);
}

const MIN_BACKDROP_WIDTH = 780;
const MIN_BACKDROP_HEIGHT = 400;

/** Metadata pre-filter before pixel-level analysis. */
export function filterBackdropsByMetadata(backdrops: TmdbBackdrop[]): TmdbBackdrop[] {
  return sortBackdrops(backdrops).filter((backdrop) => {
    if (backdrop.width < MIN_BACKDROP_WIDTH || backdrop.height < MIN_BACKDROP_HEIGHT) {
      return false;
    }
    const aspect = backdrop.width / backdrop.height;
    return aspect >= 1.45 && aspect <= 2.45;
  });
}

/** Pick 8–20 backdrops for unified movie look analysis. */
export function selectBackdropsForAnalysis(
  backdrops: TmdbBackdrop[],
  minCount = 8,
  maxCount = 20
): TmdbBackdrop[] {
  const strict = filterBackdropsByMetadata(backdrops);
  const pool = strict.length >= minCount ? strict : sortBackdrops(backdrops);
  const minWidth = strict.length >= minCount ? MIN_BACKDROP_WIDTH : 500;

  const ranked = pool.filter(
    (backdrop) => backdrop.width >= minWidth && backdrop.height >= 300
  );

  const selected = (ranked.length >= minCount ? ranked : sortBackdrops(backdrops)).slice(
    0,
    maxCount
  );

  return selected.length > 0 ? selected : sortBackdrops(backdrops).slice(0, maxCount);
}

/** Build a FilterReference from one backdrop or poster. */
export function toFilterReference(
  source: "backdrop" | "poster",
  imageUrl: string,
  backdrop?: TmdbBackdrop
): FilterReference {
  if (source === "backdrop" && backdrop) {
    return {
      url: imageUrl,
      source: "backdrop",
      label: `剧照 · 评分 ${backdrop.vote_average.toFixed(1)} · ${backdrop.width}×${backdrop.height}`,
    };
  }
  return {
    url: imageUrl,
    source: "poster",
    label: "海报（无剧照时使用）",
  };
}
