// === SIMILARITY MODULE ===
// Levenshtein distance + fuzzy matching for training mode.

/**
 * Computes the Levenshtein (edit) distance between two strings.
 * Uses the classic O(n*m) dynamic programming approach with a single-row
 * optimization for memory.
 */
function levenshteinDistance(a, b) {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  // Ensure 'a' is the shorter string for the row optimization
  if (a.length > b.length) {
    [a, b] = [b, a];
  }

  const m = a.length;
  const n = b.length;

  // Single row
  let prevRow = new Uint16Array(m + 1);
  let currRow = new Uint16Array(m + 1);

  for (let i = 0; i <= m; i++) {
    prevRow[i] = i;
  }

  for (let j = 1; j <= n; j++) {
    currRow[0] = j;
    for (let i = 1; i <= m; i++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      currRow[i] = Math.min(
        prevRow[i] + 1,       // deletion
        currRow[i - 1] + 1,   // insertion
        prevRow[i - 1] + cost // substitution
      );
    }
    [prevRow, currRow] = [currRow, prevRow];
  }

  return prevRow[m];
}

/**
 * Similarity ratio between two strings (0.0 to 1.0).
 */
function similarity(a, b) {
  const aNorm = a.trim();
  const bNorm = b.trim();
  if (aNorm.length === 0 && bNorm.length === 0) return 1.0;
  const maxLen = Math.max(aNorm.length, bNorm.length);
  if (maxLen === 0) return 1.0;
  const dist = levenshteinDistance(aNorm, bNorm);
  return 1.0 - dist / maxLen;
}

/**
 * Finds the best match of `input` among an array of `phases`.
 * Returns { index, ratio } for the closest match, or { index: -1, ratio: 0 }.
 */
function findBestMatch(input, phases) {
  let bestIndex = -1;
  let bestRatio = 0;

  for (let i = 0; i < phases.length; i++) {
    const ratio = similarity(input, phases[i]);
    if (ratio > bestRatio) {
      bestRatio = ratio;
      bestIndex = i;
    }
  }

  return { index: bestIndex, ratio: bestRatio };
}
