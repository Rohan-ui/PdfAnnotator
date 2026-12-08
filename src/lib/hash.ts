/**
 * Deterministic 32-bit FNV-1a hash so every collaborator ID maps consistently
 * to the same hue across all clients.
 */
export function stableHash(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function userHue(userId: string): number {
  return stableHash(userId) % 360;
}

export function hueToHsla(hue: number, alpha = 0.35): string {
  return `hsla(${hue}, 85%, 55%, ${alpha})`;
}

export function hueToSolidColor(hue: number): string {
  return `hsl(${hue}, 78%, 45%)`;
}

export function hueToRgb(hue: number): { r: number; g: number; b: number } {
  const s = 0.85;
  const l = 0.55;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = l - c / 2;

  let r1 = 0;
  let g1 = 0;
  let b1 = 0;

  if (hue < 60) {
    r1 = c;
    g1 = x;
  } else if (hue < 120) {
    r1 = x;
    g1 = c;
  } else if (hue < 180) {
    g1 = c;
    b1 = x;
  } else if (hue < 240) {
    g1 = x;
    b1 = c;
  } else if (hue < 300) {
    r1 = x;
    b1 = c;
  } else {
    r1 = c;
    b1 = x;
  }

  return {
    r: r1 + m,
    g: g1 + m,
    b: b1 + m,
  };
}

export const HIGHLIGHT_PALETTE = [
  { id: 'yellow', label: 'Yellow', hex: '#facc15' },
  { id: 'green', label: 'Green', hex: '#4ade80' },
  { id: 'blue', label: 'Blue', hex: '#60a5fa' },
  { id: 'pink', label: 'Pink', hex: '#f472b6' },
  { id: 'orange', label: 'Orange', hex: '#fb923c' },
  { id: 'purple', label: 'Purple', hex: '#c084fc' },
] as const;

export const PRIMARY_HIGHLIGHT_PALETTE = HIGHLIGHT_PALETTE.slice(0, 4);

export function hexToRgbUnit(
  hex: string,
): { r: number; g: number; b: number } | null {
  const clean = hex.replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) {
    return null;
  }
  return {
    r: parseInt(clean.slice(0, 2), 16) / 255,
    g: parseInt(clean.slice(2, 4), 16) / 255,
    b: parseInt(clean.slice(4, 6), 16) / 255,
  };
}

export function hexToRgba(hex: string, alpha = 0.35): string {
  const clean = hex.replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) {
    return `rgba(250, 204, 21, ${alpha})`;
  }
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function getInitials(label: string): string {
  const clean = label.trim();
  if (!clean) {
    return '?';
  }
  const base = clean.includes('@') ? clean.split('@')[0] : clean;
  const parts = base.split(/[\s._-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return base.slice(0, 2).toUpperCase();
}

