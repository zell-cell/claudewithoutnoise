/**
 * Lightweight deterministic line & word diff for side-by-side / unified review.
 * Pure string processing, zero HTML serialization (caller renders via textContent).
 */

export function computeLineDiff(beforeText, afterText) {
  const a = String(beforeText ?? "").split("\n");
  const b = String(afterText ?? "").split("\n");

  const n = a.length;
  const m = b.length;

  // Guard DP memory for huge inputs by falling back to simple comparison
  if (n * m > 40_000) {
    if (beforeText === afterText) {
      return a.map((line, i) => ({ type: "same", text: line, oldLine: i + 1, newLine: i + 1 }));
    }
    return [
      ...a.map((line, i) => ({ type: "del", text: line, oldLine: i + 1, newLine: null })),
      ...b.map((line, i) => ({ type: "add", text: line, oldLine: null, newLine: i + 1 })),
    ];
  }

  const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      if (a[i] === b[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
      }
    }
  }

  const rows = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      rows.push({ type: "same", text: a[i], oldLine: i + 1, newLine: j + 1 });
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      rows.push({ type: "del", text: a[i], oldLine: i + 1, newLine: null });
      i += 1;
    } else {
      rows.push({ type: "add", text: b[j], oldLine: null, newLine: j + 1 });
      j += 1;
    }
  }
  while (i < n) {
    rows.push({ type: "del", text: a[i], oldLine: i + 1, newLine: null });
    i += 1;
  }
  while (j < m) {
    rows.push({ type: "add", text: b[j], oldLine: null, newLine: j + 1 });
    j += 1;
  }

  return rows;
}
