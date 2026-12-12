/**
 * Normalize a selected text snippet to a single dictionary lookup word,
 * returning `null` for multi-word, numeric, or purely symbolic selections.
 */
export function normalizeLookupWord(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || /\s/.test(trimmed)) {
    return null;
  }

  // Strip leading/trailing punctuation and smart quotes, keeping internal letters, hyphens, or apostrophes.
  let cleaned = trimmed
    .replace(/^[^a-zA-Z]+|[^a-zA-Z]+$/g, '')
    .replace(/[’']/g, "'")
    .toLowerCase();

  if (cleaned.endsWith("'s") && cleaned.length > 2) {
    cleaned = cleaned.slice(0, -2);
  }

  if (!cleaned || !/[a-z]/.test(cleaned) || !/^[a-z'-]+$/.test(cleaned)) {
    return null;
  }

  return cleaned;
}

function pushUnique(out: string[], value: string): void {
  if (value && !out.includes(value)) {
    out.push(value);
  }
}

function addSuffixBaseVariants(out: string[], stem: string): void {
  const isDoubled =
    stem.length >= 2 && stem[stem.length - 1] === stem[stem.length - 2];
  const prefersSilentE =
    !isDoubled &&
    /(?:[^aeiou][aeiou][bcdfgjklmnpqrstvz]|^[bcdfghjklmnpqrstvwxyz]{1,2}[aeiou])$/i.test(
      stem,
    );

  if (prefersSilentE) {
    pushUnique(out, `${stem}e`);
    pushUnique(out, stem);
    return;
  }

  pushUnique(out, stem);
  pushUnique(out, `${stem}e`);
  if (isDoubled) {
    pushUnique(out, stem.slice(0, -1));
  }
}

/**
 * Generate ordered base-lemma candidates for an English surface word.
 */
export function generateLemmaCandidates(
  word: string,
  exceptions: Record<string, string>,
): string[] {
  const lower = word.toLowerCase();
  const candidates: string[] = [lower];

  if (Object.hasOwn(exceptions, lower) && exceptions[lower]) {
    pushUnique(candidates, exceptions[lower].toLowerCase());
  }

  if (lower.endsWith('ies') && lower.length > 4) {
    pushUnique(candidates, `${lower.slice(0, -3)}y`);
  }
  if (lower.endsWith('es') && lower.length > 3) {
    pushUnique(candidates, lower.slice(0, -2));
  }
  if (lower.endsWith('s') && lower.length > 2 && !lower.endsWith('ss')) {
    pushUnique(candidates, lower.slice(0, -1));
  }

  if (lower.endsWith('ied') && lower.length > 4) {
    pushUnique(candidates, `${lower.slice(0, -3)}y`);
  }
  if (lower.endsWith('ed') && lower.length > 3) {
    addSuffixBaseVariants(candidates, lower.slice(0, -2));
  }

  if (lower.endsWith('ing') && lower.length > 4) {
    addSuffixBaseVariants(candidates, lower.slice(0, -3));
  }

  if (lower.endsWith('ier') && lower.length > 4) {
    pushUnique(candidates, `${lower.slice(0, -3)}y`);
  }
  if (lower.endsWith('er') && lower.length > 3) {
    addSuffixBaseVariants(candidates, lower.slice(0, -2));
  }

  if (lower.endsWith('iest') && lower.length > 5) {
    pushUnique(candidates, `${lower.slice(0, -4)}y`);
  }
  if (lower.endsWith('est') && lower.length > 4) {
    addSuffixBaseVariants(candidates, lower.slice(0, -3));
  }

  if (lower.endsWith('ily') && lower.length > 4) {
    pushUnique(candidates, `${lower.slice(0, -3)}y`);
  }
  if (lower.endsWith('ly') && lower.length > 3) {
    pushUnique(candidates, lower.slice(0, -2));
  }

  return candidates;
}

export interface SelectionBarPermissions {
  showEditActions: boolean;
  lookupWord: string | null;
}

/**
 * Determine which SelectionActionBar controls are available for a selection.
 */
export function getSelectionBarPermissions(
  canEdit: boolean,
  rawQuote: string,
): SelectionBarPermissions {
  return {
    showEditActions: canEdit,
    lookupWord: normalizeLookupWord(rawQuote),
  };
}
