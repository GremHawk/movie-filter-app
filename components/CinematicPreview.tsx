"use client";

import { useEffect, useRef } from "react";
import {
  applyCinematicLookToCanvas,
  type CinematicFilterProfile,
  type CinematicLookControls,
} from "@/lib/cinematic-look";

type CinematicPreviewProps = {
  imageSrc: string;
  profile: CinematicFilterProfile;
  controls: CinematicLookControls;
  active: boolean;
  className?: string;
};

/** Renders the full cinematic look on a canvas (preview). */
export function CinematicPreview({
  imageSrc,
  profile,
  controls,
  active,
  className,
}: CinematicPreviewProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!active || !imageSrc) return;

    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      const maxW = 1400;
      const scale = Math.min(1, maxW / img.width);
      const width = Math.max(1, Math.round(img.width * scale));
      const height = Math.max(1, Math.round(img.height * scale));

      canvas.width = width;
      canvas.height = height;

      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      applyCinematicLookToCanvas(ctx, img, width, height, profile, controls);
    };
    img.src = imageSrc;
  }, [imageSrc, profile, controls, active]);

  return (
    <div ref={containerRef} className={`flex items-center justify-center ${className ?? ""}`}>
      <canvas
        ref={canvasRef}
        className={`max-h-[580px] max-w-full object-contain ${active ? "block" : "hidden"}`}
      />
    </div>
  );
}
