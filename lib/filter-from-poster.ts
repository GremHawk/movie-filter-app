/** Re-exports cinematic look transfer. */
export {
  applyCinematicLookToCanvas,
  controlsFromStrength,
  DEFAULT_STRENGTH,
  DEFAULT_CINEMATIC_CONTROLS,
  fallbackCinematicProfile,
  generateCinematicProfileFromImage,
  generateCinematicProfileFromMovie,
  type CinematicFilterProfile,
  type CinematicLookControls,
} from "@/lib/cinematic-look";

export { generateCinematicProfileFromImage as generateFilterFromImageUrl } from "@/lib/cinematic-look";
export type { CinematicFilterProfile as MovieFilterBase } from "@/lib/cinematic-look";
