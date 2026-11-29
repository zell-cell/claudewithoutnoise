/**
 * Deterministic literal, path, numeric bound, and Unicode codepoint drift checker.
 * Directly implements Stage 1 handoff §2.1 & spec/01-rewrite-contract.md verification.
 */

import { findCombiningSequences } from "./trigger-rules.mjs";

function uniqueMatches(text, regex) {
  const seen = new Set();
  const list = [];
  let m;
  while ((m = regex.exec(text)) !== null) {
    const val = m[1] ?? m[0];
    if (val && !seen.has(val)) {
      seen.add(val);
      list.push(val);
    }
  }
  return list;
}

/**
 * Compares originalInput against candidatePrompt for literal drift.
 * Returns { ok: boolean, warnings: Array<{ kind: string, expected: string, detail: string }> }.
 */
export function checkLiteralDrift(originalInput, candidatePrompt) {
  if (typeof originalInput !== "string" || typeof candidatePrompt !== "string") {
    return { ok: true, warnings: [] };
  }

  const warnings = [];

  // 1. Backticked inline literals (`src/search.ts`, `403`, `ARCHIVE_TTL=30`, etc.)
  const inlineCode = uniqueMatches(originalInput, /`([^`\n]+)`/g);
  for (const lit of inlineCode) {
    if (!candidatePrompt.includes(lit)) {
      warnings.push({
        kind: "Backticked literal",
        expected: lit,
        detail: `Exact literal “${lit}” from the source was altered or omitted.`,
      });
    }
  }

  // 2. Windows paths with backslashes (e.g., C:\Work Space\demo\config.json)
  const winPaths = uniqueMatches(
    originalInput,
    /([A-Za-z]:\\(?:[^\\/:*?"<>|\r\n`]+\\)*[^\\/:*?"<>|\r\n`.,;)]+)/g,
  );
  for (const pathLit of winPaths) {
    const trimmed = pathLit.trim();
    if (!candidatePrompt.includes(trimmed)) {
      warnings.push({
        kind: "Windows path",
        expected: trimmed,
        detail: `Windows path “${trimmed}” was altered or escaped.`,
      });
    }
  }

  // 3. Relative Unix/code paths (e.g., src/logging.ts, ./tmp/build-cache)
  const relPaths = uniqueMatches(
    originalInput,
    /(?<![A-Za-z0-9_:/\\])((?:\.\.?\/)?[A-Za-z0-9_.-]+\/[A-Za-z0-9_./-]+\.[A-Za-z0-9]{1,8})\b/g,
  );
  for (const rel of relPaths) {
    if (!candidatePrompt.includes(rel)) {
      warnings.push({
        kind: "File path",
        expected: rel,
        detail: `Path “${rel}” from the source is missing in the output.`,
      });
    }
  }

  // 4. Fenced code/fixture blocks must stay verbatim
  const fencedRegex = /```[^\n]*\n([\s\S]*?)```/g;
  let fenceMatch;
  while ((fenceMatch = fencedRegex.exec(originalInput)) !== null) {
    const body = fenceMatch[1];
    if (body.length > 0 && !candidatePrompt.includes(body)) {
      warnings.push({
        kind: "Fenced fixture block",
        expected: body.slice(0, 60),
        detail: "A fenced code or fixture block changed from its verbatim source bytes.",
      });
    }
  }

  // 5. Non-NFC Unicode combining sequences (Stage 1 S05a / C29)
  const nfdSequences = findCombiningSequences(originalInput);
  for (const seq of nfdSequences) {
    if (!candidatePrompt.includes(seq.matchedText)) {
      const normalizedPresent = candidatePrompt.includes(seq.matchedText.normalize("NFC"));
      warnings.push({
        kind: "Unicode codepoints (NFD)",
        expected: seq.displayLabel,
        detail: normalizedPresent
          ? `Decomposed sequence ${seq.displayLabel} was normalized to NFC.`
          : `Decomposed sequence ${seq.displayLabel} is missing from the output.`,
      });
    }
  }

  // 6. Significant multi-space inside backticks or quoted strings
  const spacedLiterals = uniqueMatches(originalInput, /`([^`\n]* {2,}[^`\n]*)`/g);
  for (const lit of spacedLiterals) {
    if (!candidatePrompt.includes(lit)) {
      warnings.push({
        kind: "Exact spacing",
        expected: lit,
        detail: `Multi-space literal “${lit}” collapsed or changed.`,
      });
    }
  }

  // 7. Numeric values with explicit units or HTTP codes (e.g., 14 days, 200, 403, 24000)
  const numericUnits = uniqueMatches(
    originalInput,
    /\b(\d+(?:\.\d+)?\s*(?:ms|s|sec|seconds|min|minutes|hours|days|KB|MB|GB|px|%|rows|lines))\b/gi,
  );
  for (const numUnit of numericUnits) {
    if (!candidatePrompt.toLowerCase().includes(numUnit.toLowerCase())) {
      warnings.push({
        kind: "Numeric bound / unit",
        expected: numUnit,
        detail: `Numeric bound “${numUnit}” changed or dropped.`,
      });
    }
  }

  // Deduplicate by kind + expected
  const dedup = [];
  const seenKey = new Set();
  for (const w of warnings) {
    const k = `${w.kind}::${w.expected}`;
    if (!seenKey.has(k)) {
      seenKey.add(k);
      dedup.push(w);
    }
  }

  return { ok: dedup.length === 0, warnings: dedup };
}
