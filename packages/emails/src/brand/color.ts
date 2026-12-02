/**
 * A brand-téma `oklch()` tokenjei a levelezőkliensekben nem működnek, ezért a layout hexre váltja őket.
 * Az alfa-csatornát elhagyjuk: emailben csak fedő szín megbízható. Támogatott alak: `oklch(L[%] C H[deg])`,
 * a hue negatív is lehet; `turn`, `none` és százalékos chroma nem.
 */
const OKLCH_PATTERN =
  /^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+(-?[\d.]+)(?:deg)?\s*(?:\/\s*[\d.]+%?\s*)?\)$/i;
const HEX_PATTERN = /^#[0-9a-f]{6}$/i;

function toSrgbChannel(linear: number): number {
  const gamma = linear <= 0.0031308 ? 12.92 * linear : 1.055 * Math.pow(linear, 1 / 2.4) - 0.055;
  return Math.round(Math.min(1, Math.max(0, gamma)) * 255);
}

function toHexByte(value: number): string {
  return value.toString(16).padStart(2, "0");
}

/**
 * `oklch(L C H [/ A])` vagy `#rrggbb` → `#rrggbb`. Más alakra hibát dob: egy nem várt téma-token ne essen
 * csendben alapszínre, hanem a brandek tesztjén bukjon el.
 */
export function cssColorToHex(value: string): string {
  const trimmed = value.trim();
  if (HEX_PATTERN.test(trimmed)) return trimmed.toLowerCase();

  const match = OKLCH_PATTERN.exec(trimmed);
  if (!match) throw new Error(`Emailhez nem konvertálható színérték: ${trimmed}`);
  const [, rawL, percent, rawC, rawH] = match;
  const lightness = Number(rawL) / (percent ? 100 : 1);
  const chroma = Number(rawC);
  const hue = (Number(rawH) * Math.PI) / 180;
  const a = chroma * Math.cos(hue);
  const b = chroma * Math.sin(hue);

  // OKLab → LMS → lineáris sRGB (Björn Ottosson referenciamátrixai).
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;

  const red = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const green = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const blue = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;

  return `#${[red, green, blue].map((channel) => toHexByte(toSrgbChannel(channel))).join("")}`;
}

function relativeLuminance(hex: string): number {
  const channels = [1, 3, 5].map((start) => {
    const value = parseInt(hex.slice(start, start + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  const [red = 0, green = 0, blue = 0] = channels;
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

/** WCAG 2.x kontrasztarány két `#rrggbb` szín között (1-21). */
export function contrastRatio(foreground: string, background: string): number {
  const first = relativeLuminance(foreground);
  const second = relativeLuminance(background);
  const [lighter, darker] = first > second ? [first, second] : [second, first];
  return (lighter + 0.05) / (darker + 0.05);
}
