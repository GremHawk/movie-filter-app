"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  applyCinematicLookToCanvas,
  type CinematicFilterProfile,
  type CinematicLookControls,
} from "@/lib/cinematic-look";

type BeforeAfterPreviewProps = {
  imageSrc: string;
  profile: CinematicFilterProfile;
  controls: CinematicLookControls;
  movieTitle?: string;
};

/** Drag to compare original vs cinematic look (VSCO-style). */
export function BeforeAfterPreview({
  imageSrc,
  profile,
  controls,
  movieTitle,
}: BeforeAfterPreviewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [split, setSplit] = useState(50);
  const [isDragging, setIsDragging] = useState(false);
  const [displayWidth, setDisplayWidth] = useState(0);

  const renderFiltered = useCallback(() => {
    const canvas = canvasRef.current;
    const img = imgRef.current;
    if (!canvas || !img || !img.complete) return;

    const maxW = 1200;
    const scale = Math.min(1, maxW / img.naturalWidth);
    const width = Math.max(1, Math.round(img.naturalWidth * scale));
    const height = Math.max(1, Math.round(img.naturalHeight * scale));

    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    applyCinematicLookToCanvas(ctx, img, width, height, profile, controls);
  }, [profile, controls]);

  useEffect(() => {
    renderFiltered();
  }, [renderFiltered, imageSrc]);

  const syncLayout = () => {
    if (imgRef.current) {
      setDisplayWidth(imgRef.current.offsetWidth);
    }
    renderFiltered();
  };

  const updateSplitFromPointer = (clientX: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const x = clamp((clientX - rect.left) / rect.width, 0.05, 0.95);
    setSplit(Math.round(x * 100));
  };

  const afterWidth = 100 - split;

  return (
    <div
      ref={containerRef}
      className="relative mx-auto w-full select-none overflow-hidden rounded-3xl bg-black shadow-2xl ring-1 ring-white/10"
      onPointerDown={(e) => {
        setIsDragging(true);
        updateSplitFromPointer(e.clientX);
      }}
      onPointerMove={(e) => {
        if (isDragging) updateSplitFromPointer(e.clientX);
      }}
      onPointerUp={() => setIsDragging(false)}
      onPointerLeave={() => setIsDragging(false)}
    >
      {/* Before — base layer sets layout; visible on the left */}
      <img
        ref={imgRef}
        src={imageSrc}
        alt="Original"
        onLoad={syncLayout}
        className="block max-h-[70vh] w-full object-contain"
        draggable={false}
      />

      {/* After — right clip overlay, aligned to the same frame */}
      <div
        className="absolute right-0 top-0 h-full overflow-hidden"
        style={{ width: `${afterWidth}%` }}
      >
        <canvas
          ref={canvasRef}
          className="absolute right-0 top-0 block max-h-[70vh] object-contain"
          style={{ width: displayWidth > 0 ? displayWidth : "100%" }}
        />
      </div>

      <div
        className="pointer-events-none absolute inset-y-0 z-10 w-px bg-white/90"
        style={{ left: `${split}%` }}
      >
        <div className="absolute top-1/2 left-1/2 flex size-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-white/40 bg-black/40 text-xs text-white backdrop-blur-sm">
          ⇔
        </div>
      </div>

      <div className="pointer-events-none absolute top-3 left-3 z-10 rounded-full bg-black/45 px-2.5 py-1 text-[11px] text-white/80 backdrop-blur-sm">
        Before
      </div>
      <div className="pointer-events-none absolute top-3 right-3 z-10 rounded-full bg-black/45 px-2.5 py-1 text-[11px] text-white/80 backdrop-blur-sm">
        After
      </div>

      {movieTitle && (
        <div className="pointer-events-none absolute bottom-3 left-1/2 z-10 max-w-[85%] -translate-x-1/2 truncate rounded-full bg-black/50 px-3 py-1.5 text-xs text-white/85 backdrop-blur-sm">
          {movieTitle}
        </div>
      )}
    </div>
  );
}

function clamp(n: number, min: number, max: number) {
  return Math.min(max, Math.max(min, n));
}
