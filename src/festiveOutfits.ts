/**
 * Full-body festive outfits. They are painted straight onto the cat (fur shader in 3D, clipped
 * body fill in 2D), so they follow every squash, lean and paw movement without clipping.
 */
export type FestiveOutfitId = 'santa' | 'tang' | 'pumpkin' | 'sweetheart';

export interface FestiveOutfitSpec {
  id: FestiveOutfitId;
  /** Pattern selector shared by the 3D shader and the 2D painter. */
  style: 0 | 1 | 2 | 3;
  main: string;
  trim: string;
  accent: string;
}

export const FESTIVE_OUTFITS: readonly FestiveOutfitSpec[] = [
  // Christmas: red suit, white fur trim, black belt with a gold buckle
  { id: 'santa', style: 0, main: '#d42a2a', trim: '#fbfbf7', accent: '#f5c842' },
  // Lunar New Year: red Tang jacket with gold piping and frog buttons
  { id: 'tang', style: 1, main: '#c9211f', trim: '#f5c842', accent: '#f5c842' },
  // Halloween: pumpkin suit with a jack-o'-lantern face and a leafy green collar
  { id: 'pumpkin', style: 2, main: '#f08a24', trim: '#3f9b4b', accent: '#3a1c08' },
  // Valentine's Day: pink knitted sweater with a big heart
  { id: 'sweetheart', style: 3, main: '#f7a8c4', trim: '#fff1f6', accent: '#e8364f' },
];

export function getFestiveOutfit(id: string | null | undefined): FestiveOutfitSpec | null {
  if (!id) return null;
  return FESTIVE_OUTFITS.find((o) => o.id === id) ?? null;
}

/** Small vector icon for the menu picker. */
export function renderFestiveOutfitSvg(id: string): string {
  const o = getFestiveOutfit(id);
  if (!o) return '<svg viewBox="0 0 100 100"></svg>';
  const body = `<path d="M34 14 Q50 22 66 14 L92 34 L80 52 L72 46 L74 90 L26 90 L28 46 L20 52 L8 34 Z" fill="${o.main}"/>`;
  let deco = '';
  if (o.style === 0) {
    deco =
      `<rect x="26" y="80" width="48" height="10" rx="4" fill="${o.trim}"/><path d="M34 14 Q50 24 66 14" fill="none" stroke="${o.trim}" stroke-width="8" stroke-linecap="round"/>` +
      `<rect x="27" y="56" width="46" height="9" fill="#18181c"/><rect x="43" y="54" width="14" height="13" rx="2" fill="none" stroke="${o.accent}" stroke-width="3.4"/>` +
      `<path d="M10 37 L22 53 M90 37 L78 53" stroke="${o.trim}" stroke-width="7" stroke-linecap="round"/>`;
  } else if (o.style === 1) {
    deco =
      `<path d="M27 87 H73 M34 15 Q50 25 66 15 M50 22 V88" fill="none" stroke="${o.trim}" stroke-width="3.2" stroke-linecap="round"/>` +
      `<g stroke="${o.accent}" stroke-width="3.2" stroke-linecap="round" fill="${o.accent}"><path d="M40 38 H60 M40 52 H60 M40 66 H60"/><circle cx="50" cy="38" r="3.6"/><circle cx="50" cy="52" r="3.6"/><circle cx="50" cy="66" r="3.6"/></g>` +
      `<path d="M11 38 L22 52 M89 38 L78 52" stroke="${o.trim}" stroke-width="3.2" stroke-linecap="round"/>`;
  } else if (o.style === 2) {
    deco =
      `<path d="M30 16 L38 26 L44 17 L50 27 L56 17 L62 26 L70 16 Q50 8 30 16 Z" fill="${o.trim}"/>` +
      `<path d="M34 44 L42 56 L26 56 Z M66 44 L74 56 L58 56 Z" fill="${o.accent}"/>` +
      `<path d="M30 66 Q50 86 70 66 L64 66 L60 72 L55 66 L50 72 L45 66 L40 72 L36 66 Z" fill="${o.accent}"/>`;
  } else {
    deco =
      `<rect x="26" y="80" width="48" height="10" rx="3" fill="${o.trim}"/><path d="M34 14 Q50 24 66 14" fill="none" stroke="${o.trim}" stroke-width="7" stroke-linecap="round"/>` +
      `<path d="M50 72 C30 58 30 40 41 40 C46 40 50 44 50 48 C50 44 54 40 59 40 C70 40 70 58 50 72 Z" fill="${o.accent}"/>` +
      `<path d="M10 37 L22 53 M90 37 L78 53" stroke="${o.trim}" stroke-width="6" stroke-linecap="round"/>`;
  }
  return `<svg viewBox="0 0 100 100">${body}${deco}</svg>`;
}
