/**
 * Full-body festive outfits. They are painted straight onto the cat (fur shader in 3D, clipped
 * body fill in 2D), so they follow every squash, lean and paw movement without clipping.
 */
export type FestiveOutfitId =
  | 'santa'
  | 'tang'
  | 'pumpkin'
  | 'sweetheart'
  | 'shark'
  | 'dino'
  | 'bunny'
  | 'panda';

/** What sits on top of a hooded onesie. */
export type HoodDecor = 'fin' | 'spikes' | 'bunny-ears' | 'panda' | 'none';

export interface FestiveOutfitSpec {
  id: FestiveOutfitId;
  /** Pattern selector shared by the 3D shader and the 2D painter. */
  style: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
  main: string;
  trim: string;
  accent: string;
  /** Hooded onesies: hood colour (null = no hood), the colour the cat's ears take, and the topper. */
  hood: string | null;
  ear: string;
  decor: HoodDecor;
  /** Zig-zag teeth along the top of the hood opening. */
  teeth: boolean;
}

const NO_HOOD = { hood: null, ear: '#000000', decor: 'none', teeth: false } as const;

export const FESTIVE_OUTFITS: readonly FestiveOutfitSpec[] = [
  // Christmas: red suit, white fur trim, black belt with a gold buckle
  { id: 'santa', style: 0, main: '#d42a2a', trim: '#fbfbf7', accent: '#f5c842', ...NO_HOOD },
  // Lunar New Year: red Tang jacket with gold piping and frog buttons
  { id: 'tang', style: 1, main: '#c9211f', trim: '#f5c842', accent: '#f5c842', ...NO_HOOD },
  // Halloween: pumpkin suit with a jack-o'-lantern face and a leafy green collar
  { id: 'pumpkin', style: 2, main: '#f08a24', trim: '#3f9b4b', accent: '#3a1c08', ...NO_HOOD },
  // Valentine's Day: pink knitted sweater with a big heart
  { id: 'sweetheart', style: 3, main: '#f7a8c4', trim: '#fff1f6', accent: '#e8364f', ...NO_HOOD },
  // Animal onesies with a hood
  { id: 'shark', style: 4, main: '#7f9fc9', trim: '#f4f7fb', accent: '#5d7fae', hood: '#7f9fc9', ear: '#7f9fc9', decor: 'fin', teeth: true },
  { id: 'dino', style: 5, main: '#7fb069', trim: '#f3ecc0', accent: '#f6c945', hood: '#7fb069', ear: '#7fb069', decor: 'spikes', teeth: true },
  { id: 'bunny', style: 6, main: '#f9bfd0', trim: '#fff5f8', accent: '#f48fb1', hood: '#f9bfd0', ear: '#f9bfd0', decor: 'bunny-ears', teeth: false },
  { id: 'panda', style: 7, main: '#1d1d22', trim: '#f6f6f2', accent: '#1d1d22', hood: '#f6f6f2', ear: '#1d1d22', decor: 'panda', teeth: false },
];

export function getFestiveOutfit(id: string | null | undefined): FestiveOutfitSpec | null {
  if (!id) return null;
  return FESTIVE_OUTFITS.find((o) => o.id === id) ?? null;
}

/** Small vector icon for the menu picker. */
export function renderFestiveOutfitSvg(id: string): string {
  const o = getFestiveOutfit(id);
  if (!o) return '<svg viewBox="0 0 100 100"></svg>';
  if (o.hood) {
    // Hoodie silhouette with the animal's topper
    const hoodie =
      `<path d="M26 44 L10 62 L20 74 L28 66 L28 92 L72 92 L72 66 L80 74 L90 62 L74 44 Z" fill="${o.main}"/>` +
      `<ellipse cx="50" cy="72" rx="13" ry="15" fill="${o.trim}"/>` +
      `<path d="M24 46 C16 20 36 8 50 8 C64 8 84 20 76 46 C68 54 32 54 24 46 Z" fill="${o.hood}"/>` +
      `<ellipse cx="50" cy="34" rx="18" ry="14" fill="#23232a"/>`;
    let top = '';
    if (o.decor === 'fin') top = `<path d="M44 12 L54 -2 L60 13 Z" fill="${o.accent}"/>`;
    else if (o.decor === 'spikes')
      top = `<path d="M30 16 L34 4 L41 12 L47 0 L54 11 L62 3 L68 16 Z" fill="${o.accent}"/>`;
    else if (o.decor === 'bunny-ears')
      top =
        `<rect x="31" y="-10" width="12" height="30" rx="6" fill="${o.hood}"/><rect x="57" y="-10" width="12" height="30" rx="6" fill="${o.hood}"/>` +
        `<rect x="34.5" y="-5" width="5" height="20" rx="2.5" fill="${o.accent}"/><rect x="60.5" y="-5" width="5" height="20" rx="2.5" fill="${o.accent}"/>`;
    else top = `<circle cx="28" cy="14" r="9" fill="${o.ear}"/><circle cx="72" cy="14" r="9" fill="${o.ear}"/>`;
    const teeth = o.teeth
      ? `<path d="M33 27 L37 33 L41 25 L45 32 L50 24 L55 32 L59 25 L63 33 L67 27 Q50 16 33 27 Z" fill="#ffffff"/>`
      : '';
    return `<svg viewBox="0 -12 100 112">${top}${hoodie}${teeth}</svg>`;
  }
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
