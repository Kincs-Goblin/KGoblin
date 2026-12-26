import type { FontKey } from "@kg/brand-config";
import { Alegreya, Alegreya_Sans, Cinzel, Cinzel_Decorative, Inter } from "next/font/google";

// Szabad licencű (SIL OFL) fontok; a next/font build időben letölti és saját domainről szolgálja ki.
const cinzel = Cinzel({
  subsets: ["latin", "latin-ext"],
  weight: ["500", "700", "900"],
  variable: "--font-cinzel",
  display: "swap",
});

const cinzelDecorative = Cinzel_Decorative({
  subsets: ["latin", "latin-ext"],
  weight: ["700", "900"],
  variable: "--font-cinzel-decorative",
  display: "swap",
  preload: false,
});

const alegreya = Alegreya({
  subsets: ["latin", "latin-ext"],
  weight: ["400", "500", "700"],
  style: ["normal", "italic"],
  variable: "--font-alegreya",
  display: "swap",
});

const alegreyaSans = Alegreya_Sans({
  subsets: ["latin", "latin-ext"],
  weight: ["400", "500", "700"],
  variable: "--font-alegreya-sans",
  display: "swap",
  preload: false,
});

const inter = Inter({
  subsets: ["latin", "latin-ext"],
  variable: "--font-inter",
  display: "swap",
  preload: false,
});

export const fontVariableClasses = [
  cinzel.variable,
  cinzelDecorative.variable,
  alegreya.variable,
  alegreyaSans.variable,
  inter.variable,
].join(" ");

/** A brand font-kulcsához tartozó CSS-változó. */
export const fontVariableByKey: Record<FontKey, string> = {
  cinzel: "--font-cinzel",
  "cinzel-decorative": "--font-cinzel-decorative",
  alegreya: "--font-alegreya",
  "alegreya-sans": "--font-alegreya-sans",
  inter: "--font-inter",
};
