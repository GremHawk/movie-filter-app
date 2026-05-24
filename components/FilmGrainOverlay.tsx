"use client";

import { useEffect, useRef } from "react";
import {
  applyFilmGrainToCanvas,
  measureImageLuminance,
} from "@/lib/film-grain";

type FilmGrainOverlayProps = {
  imageSrc: string;
  amount: number;
  boost: number;
  visible: boolean;
  className?: string;
};

/** Canvas overlay that draws soft monochrome film grain on top of the preview. */
export function FilmGrainOverlay({
  imageSrc,
  amount,
  boost,
  visible,
  className,
}: FilmGrainOverlayProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!visible || amount <= 0 || !imageSrc) return;

    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      const rect = container.getBoundingClientRect();
      const width = Math.max(1, Math.round(rect.width));
      const height = Math.max(1, Math.round(rect.height));

      canvas.width = width;
      canvas.height = height;

      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      ctx.clearRect(0, 0, width, height);
      const luminance = measureImageLuminance(img);

      applyFilmGrainToCanvas(ctx, width, height, img, {
        amount,
        boost,
        imageLuminance: luminance,
      });
    };
    img.src = imageSrc;
  }, [imageSrc, amount, boost, visible]);

  if (!visible || amount <= 0) return null;

  return (
    <div ref={containerRef} className={className}>
      <canvas
        ref={canvasRef}
        className="pointer-events-none absolute inset-0 h-full w-full mix-blend-overlay"
      />
    </div>
  );
}
