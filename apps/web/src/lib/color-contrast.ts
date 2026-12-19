/**
 * WCAG 2.1 relative-luminance contrast helper.
 * Returns "#0B0B10" or "#FFFFFF" to maximize contrast against a hex background (>= 4.5:1).
 */

function srgbToLinear(c: number): number {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

export function getRelativeLuminance(hex: string): number {
  const clean = hex.replace("#", "").trim();
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((ch) => ch + ch)
          .join("")
      : clean;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return 0.2;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  return 0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b);
}

export function getContrastTextColor(bgHex: string): "#0B0B10" | "#FFFFFF" {
  const lum = getRelativeLuminance(bgHex);
  const contrastWithDark = (lum + 0.05) / (0.0033 + 0.05);
  const contrastWithWhite = (1.0 + 0.05) / (lum + 0.05);
  return contrastWithDark >= contrastWithWhite ? "#0B0B10" : "#FFFFFF";
}
