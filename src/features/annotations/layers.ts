import { hueToHsla, hueToSolidColor, userHue } from '../../lib/hash';
import type { CollaboratorLayer } from '../../types/collaborator';

export function getLayerHighlightRgba(layer: CollaboratorLayer, alpha = 0.35): string {
  return hueToHsla(layer.hue, alpha);
}

export function getLayerAccentColor(layer: CollaboratorLayer): string {
  return hueToSolidColor(layer.hue);
}

export function getLayerCssHighlightName(authorId: string): string {
  const safe = authorId.replace(/[^a-zA-Z0-9_-]/g, '_');
  return `pdf-layer-${safe}`;
}

export function createEmptyUserLayer(params: {
  authorId: string;
  authorEmail: string;
  authorName?: string;
  visible?: boolean;
}): CollaboratorLayer {
  return {
    authorId: params.authorId,
    authorEmail: params.authorEmail,
    authorName: params.authorName,
    hue: userHue(params.authorId),
    visible: params.visible ?? true,
    updatedAt: new Date().toISOString(),
    annotations: [],
    bookmarks: [],
  };
}

