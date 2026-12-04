import type { StaticImageData } from "next/image";

import heroGamer from "./hero-gamer.webp";

/**
 * Brandenkénti díszítő háttérkép a főoldali hero mögé (saját, Kittl-lel generált kép, nem termékfotó).
 * Statikus importként a `/_next/static/` alól szolgálódik ki, amit a brand-proxy nem ír át.
 * Kép nélküli brandnél a hero sima témaszínes háttérrel jelenik meg.
 */
export const heroImages: Partial<Record<string, StaticImageData>> = {
  gamer: heroGamer,
};
