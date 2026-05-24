"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Upload, Download, Film, Search, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BeforeAfterPreview } from "@/components/BeforeAfterPreview";
import {
  applyCinematicLookToCanvas,
  controlsFromStrength,
  DEFAULT_STRENGTH,
  fallbackCinematicProfile,
  generateCinematicProfileFromMovie,
  type CinematicFilterProfile,
} from "@/lib/cinematic-look";
import {
  fetchMovieBackdrops,
  getBackdropUrl,
  getPosterUrl,
  getReleaseYear,
  searchMovies,
  selectBackdropsForAnalysis,
  type TmdbMovie,
} from "@/lib/tmdb";

export default function MovieFilterApp() {
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<TmdbMovie[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  const [selectedMovie, setSelectedMovie] = useState<TmdbMovie | null>(null);
  const [isAnalyzingStyle, setIsAnalyzingStyle] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  const [cinematicProfile, setCinematicProfile] = useState<CinematicFilterProfile | null>(null);
  const [strength, setStrength] = useState(DEFAULT_STRENGTH);

  const [image, setImage] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const lookControls = useMemo(() => controlsFromStrength(strength), [strength]);

  useEffect(() => {
    const timer = setTimeout(async () => {
      const query = searchQuery.trim();
      if (!query) {
        setIsSearching(false);
        setSearchResults([]);
        setSearchError(null);
        return;
      }
      setIsSearching(true);
      try {
        const results = await searchMovies(query);
        setSearchResults(results.slice(0, 8));
      } catch (error) {
        setSearchResults([]);
        setSearchError(error instanceof Error ? error.message : "搜索失败");
      } finally {
        setIsSearching(false);
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const analyzeMovieStyle = useCallback(async (movie: TmdbMovie) => {
    setIsAnalyzingStyle(true);
    setAnalysisError(null);
    setCinematicProfile(null);
    setStrength(DEFAULT_STRENGTH);

    try {
      const backdrops = await fetchMovieBackdrops(movie.id);
      const selected = selectBackdropsForAnalysis(backdrops);
      const urls = selected
        .map((backdrop) => getBackdropUrl(backdrop.file_path, "w780"))
        .filter((url): url is string => Boolean(url));

      if (urls.length === 0) {
        const posterUrl = getPosterUrl(movie.poster_path, "w500");
        if (!posterUrl) {
          setCinematicProfile(fallbackCinematicProfile(movie.title));
          return;
        }
        const profile = await generateCinematicProfileFromMovie([posterUrl], movie.title);
        setCinematicProfile(profile);
        return;
      }

      const profile = await generateCinematicProfileFromMovie(urls, movie.title);
      setCinematicProfile(profile);
    } catch (error) {
      setAnalysisError(error instanceof Error ? error.message : "分析电影风格失败");
      setCinematicProfile(fallbackCinematicProfile(movie.title));
    } finally {
      setIsAnalyzingStyle(false);
    }
  }, []);

  const selectMovie = useCallback(
    async (movie: TmdbMovie) => {
      setSelectedMovie(movie);
      await analyzeMovieStyle(movie);
    },
    [analyzeMovieStyle]
  );

  const handleFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setImage(typeof reader.result === "string" ? reader.result : null);
    };
    reader.readAsDataURL(file);
  };

  const downloadImage = () => {
    if (!image || !selectedMovie || !cinematicProfile) return;

    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      applyCinematicLookToCanvas(
        ctx,
        img,
        canvas.width,
        canvas.height,
        cinematicProfile,
        lookControls
      );

      const link = document.createElement("a");
      link.download = `${selectedMovie.title.replace(/\s+/g, "-").toLowerCase()}.png`;
      link.href = canvas.toDataURL("image/png");
      link.click();
    };
    img.src = image;
  };

  const canExport = Boolean(image && cinematicProfile);
  const selectedPoster = selectedMovie ? getPosterUrl(selectedMovie.poster_path, "w185") : null;

  return (
    <div className="min-h-screen bg-[#0a0a0a] text-white">
      <div className="mx-auto max-w-lg px-4 pb-10 pt-8 sm:max-w-2xl sm:px-6">
        <header className="mb-8 text-center">
          <p className="text-xs uppercase tracking-[0.35em] text-neutral-500">Film Look</p>
          <h1 className="mt-2 text-3xl font-light tracking-tight sm:text-4xl">电影感，一键还原</h1>
          <p className="mt-2 text-sm text-neutral-500">选一部电影 · 上传你的照片</p>
        </header>

        {/* Main preview */}
        <section className="mb-8">
          {!image ? (
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="flex aspect-[3/4] w-full flex-col items-center justify-center rounded-3xl border border-dashed border-white/15 bg-white/[0.02] transition hover:border-white/25 hover:bg-white/[0.04]"
            >
              <Upload className="mb-3 size-8 text-neutral-500" />
              <span className="text-sm text-neutral-400">上传照片</span>
            </button>
          ) : cinematicProfile ? (
            <BeforeAfterPreview
              imageSrc={image}
              profile={cinematicProfile}
              controls={lookControls}
              movieTitle={selectedMovie?.title}
            />
          ) : (
            <div className="overflow-hidden rounded-3xl ring-1 ring-white/10">
              <img src={image} alt="Preview" className="max-h-[70vh] w-full object-contain" />
              <p className="bg-black/40 py-3 text-center text-sm text-neutral-500">
                先选一部电影
              </p>
            </div>
          )}

          {isAnalyzingStyle && (
            <motion.div
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              className="mt-4 flex flex-col items-center gap-3 rounded-2xl bg-white/[0.03] px-4 py-5"
            >
              <div className="relative flex size-10 items-center justify-center">
                <motion.span
                  className="absolute inset-0 rounded-full border border-white/10"
                  animate={{ scale: [1, 1.15, 1], opacity: [0.35, 0.15, 0.35] }}
                  transition={{ duration: 1.6, repeat: Infinity, ease: "easeInOut" }}
                />
                <Loader2 className="size-5 animate-spin text-white/70" />
              </div>
              <p className="text-sm tracking-wide text-neutral-300">Analyzing cinematic style…</p>
              <p className="text-xs text-neutral-500">正在分析多张剧照，提取整部电影的视觉风格</p>
            </motion.div>
          )}
        </section>

        {/* Strength — only when ready */}
        {image && cinematicProfile && (
          <section className="mb-8 rounded-2xl bg-white/[0.04] px-5 py-4">
            <div className="mb-3 flex items-center justify-between text-sm">
              <span className="text-neutral-400">电影感强度</span>
              <span className="tabular-nums text-white">{strength}</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={strength}
              onChange={(e) => setStrength(Number(e.target.value))}
              className="w-full accent-white"
            />
          </section>
        )}

        {/* Actions */}
        <div className="mb-10 flex gap-3">
          <Button
            onClick={() => fileRef.current?.click()}
            variant="outline"
            className="flex-1 rounded-full border-white/15 bg-transparent py-6 text-white hover:bg-white/5"
          >
            <Upload className="mr-2 size-4" />
            {image ? "换一张" : "上传照片"}
          </Button>
          <Button
            disabled={!canExport}
            onClick={downloadImage}
            className="flex-1 rounded-full bg-white py-6 text-black hover:bg-neutral-200 disabled:opacity-30"
          >
            <Download className="mr-2 size-4" />
            保存
          </Button>
        </div>

        <input ref={fileRef} type="file" accept="image/*" onChange={handleFile} className="hidden" />

        {/* Movie search */}
        <section className="space-y-4">
          <div className="relative">
            <Search className="absolute left-4 top-1/2 size-4 -translate-y-1/2 text-neutral-500" />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="搜索电影…"
              className="w-full rounded-full border border-white/10 bg-white/[0.04] py-3.5 pl-11 pr-10 text-sm outline-none placeholder:text-neutral-600 focus:border-white/25"
            />
            {isSearching && (
              <Loader2 className="absolute right-4 top-1/2 size-4 -translate-y-1/2 animate-spin text-neutral-500" />
            )}
          </div>
          {searchError && <p className="text-center text-sm text-red-400">{searchError}</p>}

          {searchResults.length > 0 && (
            <div className="space-y-1">
              {searchResults.map((movie) => {
                const poster = getPosterUrl(movie.poster_path, "w185");
                const isSelected = selectedMovie?.id === movie.id;
                return (
                  <button
                    key={movie.id}
                    type="button"
                    onClick={() => selectMovie(movie)}
                    className={`flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left transition ${
                      isSelected ? "bg-white/10" : "hover:bg-white/[0.04]"
                    }`}
                  >
                    <div className="size-12 shrink-0 overflow-hidden rounded-lg bg-neutral-800">
                      {poster ? (
                        <img src={poster} alt="" className="size-full object-cover" />
                      ) : (
                        <div className="flex size-full items-center justify-center">
                          <Film className="size-5 text-neutral-600" />
                        </div>
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{movie.title}</p>
                      <p className="text-xs text-neutral-500">{getReleaseYear(movie.release_date)}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          <AnimatePresence mode="wait">
            {selectedMovie && (
              <motion.div
                key={selectedMovie.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="rounded-2xl bg-white/[0.04] p-4"
              >
                <div className="flex items-center gap-3">
                  <div className="size-14 shrink-0 overflow-hidden rounded-xl bg-neutral-800">
                    {selectedPoster ? (
                      <img src={selectedPoster} alt="" className="size-full object-cover" />
                    ) : (
                      <div className="flex size-full items-center justify-center">
                        <Film className="size-5 text-neutral-600" />
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{selectedMovie.title}</p>
                    <p className="text-xs text-neutral-500">
                      {getReleaseYear(selectedMovie.release_date)}
                    </p>
                    {cinematicProfile && !isAnalyzingStyle && (
                      <p className="mt-1 text-xs text-neutral-400">{cinematicProfile.description}</p>
                    )}
                    {isAnalyzingStyle && (
                      <p className="mt-1 text-xs text-neutral-500">Analyzing cinematic style…</p>
                    )}
                  </div>
                </div>
                {analysisError && (
                  <p className="mt-3 text-center text-xs text-red-400">{analysisError}</p>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </section>
      </div>
    </div>
  );
}
