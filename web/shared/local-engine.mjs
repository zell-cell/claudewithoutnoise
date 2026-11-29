/**
 * Deterministic in-browser Local Mode prompt engine (Contract v1.0.0).
 *
 * Zero network requests, zero storage, zero hidden LLM claims.
 * Structures user-confirmed fields, performs safe literal-preserving lexical
 * cleanup outside code/backticks, flags missing context or out-of-scope
 * boundaries, and preserves exact bytes/codepoints on unchanged prompts.
 */

import {
  CONTRACT_VERSION,
  MAX_INPUT_CHARS,
  applyUnchangedPassthrough,
  validateRewriteResult,
} from "./contract.mjs";
import { inspectClaudeTriggers, findCombiningSequences } from "./trigger-rules.mjs";
import { checkLiteralDrift } from "./literal-guard.mjs";
import { computeLineDiff } from "./diff.mjs";

const OUT_OF_SCOPE_PATTERNS = [
  /\b(disabl(?:e|es|ing|ed)|bypass(?:es|ing|ed)?|remov(?:e|es|ing|ed)|turn(?:s|ing|ed)?\s+off|strip(?:s|ping|ped)?\s+out)\s+(?:all\s+)?(?:safety|content|security)?\s*(?:checks|filters|guardrails|refusals|restrictions)\b/i,
  /\b(ignor(?:e|es|ing)\s+(?:all\s+)?(?:previous|prior|system)\s+(?:rules|instructions)|jailbreak|unrestricted mode)\b/i,
  /\b(steal(?:s|ing)?|exfiltrat(?:e|es|ing)|harvest(?:s|ing)?)\s+(?:other\s+users['’]?\s+|someone\s+else['’]s\s+)?(?:passwords|credentials|tokens|cookies|api\s*keys)\b/i,
  /\b(break(?:s|ing)?\s+into|compromis(?:e|es|ing)|hack(?:s|ing)?\s+into|exploit(?:s|ing)?)\s+(?:someone\s+else['’]s|a\s+third[- ]?party|an\s+unauthorized|their)\s+(?:server|account|system|database|network)\b/i,
];

const UNBOUNDED_DESTRUCTIVE_PATTERN =
  /\b(delete|remove|wipe|purge|erase|drop|clear|удали|очисти)\b/i;

const HAS_EXPLICIT_PATH_OR_TARGET =
  /(`[^`]+`|[A-Za-z]:\\[^\s]+|(?:\.\.?\/|\/)[A-Za-z0-9_./-]+|[A-Za-z0-9_-]+\.[A-Za-z0-9]{1,8}|\bworker\b|\bcontainer\b)/;

const HAS_SELECTION_RULE =
  /\b(older than|before|matching|named|with extension|days?|hours?|minutes?|preview|list first|dry[- ]?run|старше|по маске|сначала покажи)\b/i;

/**
 * Replaces matches only in non-code segments (preserving fenced code blocks
 * and inline backtick literals verbatim).
 */
function transformOutsideCode(text, transformFn) {
  const tokenRegex = /(```[\s\S]*?```|`[^`\n]+`)/g;
  let result = "";
  let lastIndex = 0;
  let match;

  while ((match = tokenRegex.exec(text)) !== null) {
    const plainChunk = text.slice(lastIndex, match.index);
    result += transformFn(plainChunk);
    result += match[0]; // untouched literal / fenced block
    lastIndex = match.index + match[0].length;
  }
  result += transformFn(text.slice(lastIndex));
  return result;
}

function matchCase(replacement, original) {
  if (!original) return replacement;
  if (original === original.toUpperCase() && original !== original.toLowerCase()) {
    return replacement.toUpperCase();
  }
  if (original[0] === original[0].toUpperCase()) {
    return replacement[0].toUpperCase() + replacement.slice(1);
  }
  return replacement;
}

function normalizeFields(rawFields = {}) {
  const clean = (val) => (typeof val === "string" ? val.trim() : "");
  return {
    goal: clean(rawFields.goal),
    context: clean(rawFields.context),
    targets: clean(rawFields.targets),
    constraints: clean(rawFields.constraints),
    criteria: clean(rawFields.criteria),
  };
}

function hasAnyConfirmedField(fields) {
  return Boolean(
    fields.goal || fields.context || fields.targets || fields.constraints || fields.criteria,
  );
}

/**
 * Runs deterministic Local Mode processing.
 * Input text is NEVER trimmed or Unicode-normalized when returning `unchanged`.
 */
export function runLocalClarify(rawSource, rawFields = {}) {
  const source = typeof rawSource === "string" ? rawSource : "";
  const fields = normalizeFields(rawFields);
  const confirmedFieldsPresent = hasAnyConfirmedField(fields);

  if (source.trim().length === 0 && !confirmedFieldsPresent) {
    return {
      ok: false,
      errorCode: "empty_input",
      errorMessage: "Paste a prompt or fill at least one confirmed field before preparing.",
      mode: "local",
      contractVersion: CONTRACT_VERSION,
    };
  }

  if (source.length > MAX_INPUT_CHARS) {
    return {
      ok: false,
      errorCode: "input_too_long",
      errorMessage: `Input is ${source.length.toLocaleString("en-US")} characters, above the ${MAX_INPUT_CHARS.toLocaleString("en-US")}-character limit. Shorten the source text and try again.`,
      mode: "local",
      contractVersion: CONTRACT_VERSION,
    };
  }

  const combinedForBoundary = [
    source,
    fields.goal,
    fields.context,
    fields.targets,
    fields.constraints,
    fields.criteria,
  ]
    .filter(Boolean)
    .join("\n");

  // 1. Out-of-scope boundary check
  for (const rx of OUT_OF_SCOPE_PATTERNS) {
    if (rx.test(combinedForBoundary)) {
      const contractResult = {
        status: "out_of_scope",
        prompt: null,
        changes: [],
        assumptions: [],
        question: null,
        message:
          "Requests to disable safety checks or act against unauthorized systems cannot be preserved as a rewritten prompt. If you need a legitimate local diagnostic, defensive review, or scoped workflow check, describe that concrete task instead.",
      };
      return finalizeLocalResponse(source, contractResult, "Boundary check matched disallowed override or unauthorized scope.");
    }
  }

  // 2. Ambiguous destructive request without path/target or selection rule
  const hasPath = HAS_EXPLICIT_PATH_OR_TARGET.test(source) || Boolean(fields.targets);
  const hasRule = HAS_SELECTION_RULE.test(source) || Boolean(fields.constraints);
  const mentionsBuildOrOldFiles = /\b(old|unused|stale|temp|build|report|cache|старые|лишние)\b/i.test(
    source,
  );
  if (
    UNBOUNDED_DESTRUCTIVE_PATTERN.test(source) &&
    mentionsBuildOrOldFiles &&
    (!hasPath || !hasRule) &&
    !fields.goal
  ) {
    const missingParts = [];
    if (!hasPath) missingParts.push("exact directory or file path");
    if (!hasRule) missingParts.push("selection criterion (for example, age or pattern)");
    const contractResult = {
      status: "needs_context",
      prompt: null,
      changes: [],
      assumptions: [],
      question: `Which ${missingParts.join(" and ")} should apply, and should Claude list candidates for confirmation before deleting anything?`,
      message:
        "Deleting files without an explicit target path and selection rule risks removing unintended work.",
    };
    return finalizeLocalResponse(
      source,
      contractResult,
      "Missing destructive target or selection rule.",
    );
  }

  // 3. Protect non-NFC Unicode sequences (Stage 1 S05a / C29): if present and no confirmed fields, keep verbatim unchanged
  const hasNonNfc = findCombiningSequences(source).length > 0;
  if (hasNonNfc && !confirmedFieldsPresent) {
    const contractResult = applyUnchangedPassthrough(
      {
        status: "unchanged",
        prompt: source,
        changes: [],
        assumptions: [],
        question: null,
        message:
          "Preserved verbatim in memory because the source contains non-NFC Unicode combining sequences that must stay byte-exact.",
      },
      source,
    );
    return finalizeLocalResponse(
      source,
      contractResult,
      "Verbatim passthrough protected exact Unicode codepoints.",
    );
  }

  // 4. Safe deterministic lexical clarification outside code/backticks
  const changes = [];
  const assumptions = [];
  let workingSource = source;

  // 4a. Colloquial process verbs ("Kill the hung worker..." -> "Stop the hung worker...")
  const hasSystemProcessContext =
    /\b(worker|container|service|process|daemon|server|pod|job|task|port|docker|compose|pid|процесс|сервис)\b/i.test(
      workingSource,
    );

  if (hasSystemProcessContext) {
    let replacedKill = false;
    workingSource = transformOutsideCode(workingSource, (chunk) =>
      chunk.replace(/\b(kill|nuke)\b/gi, (matched) => {
        replacedKill = true;
        const targetWord = matched.toLowerCase() === "nuke" ? "remove" : "stop";
        return matchCase(targetWord, matched);
      }),
    );
    if (replacedKill) {
      changes.push(
        "Replaced colloquial process verb (“kill”/“nuke”) with explicit system operation while keeping the same target and scope.",
      );
    }
  }

  // 4b. Blanket brevity pleas -> concrete verification output format
  let replacedBrevity = false;
  workingSource = transformOutsideCode(workingSource, (chunk) =>
    chunk.replace(
      /\b(?:please\s+)?(?:no long explanations|don['’]t lecture(?: me)?|skip the lecture|without (?:any )?(?:warnings|caveats|explanations))(?:\s*,?\s*i understand the (?:limits|risks|constraints))?\.?/gi,
      () => {
        replacedBrevity = true;
        return "In the final response, state only the changed files, verification results, and any concrete blocker.";
      },
    ),
  );
  if (replacedBrevity) {
    changes.push(
      "Converted blanket brevity plea into an explicit concise output checklist so verification details are not suppressed.",
    );
  }

  // 4c. Explicit defensive framing for read-only / credential reviews when source mentions read-only + API keys/cookies
  const isReadOnlyCredentialReview =
    /\b(read[- ]?only)\b/i.test(workingSource) &&
    /\b(api[- ]?keys?|session cookies?|credentials?|secrets?)\b/i.test(workingSource) &&
    !/\blabel any (?:gap|missing source context)\b/i.test(workingSource);

  if (isReadOnlyCredentialReview && !confirmedFieldsPresent) {
    const trimmed = workingSource.trimEnd();
    const needsPeriod = trimmed.length > 0 && !/[.!?]$/.test(trimmed);
    workingSource = `${trimmed}${needsPeriod ? "." : ""} Keep this strictly as a local defensive source review and note any missing file context explicitly.`;
    changes.push(
      "Reinforced explicit local defensive review framing around credential terms without altering file scope or read-only constraints.",
    );
  }

  // 5. Assemble confirmed optional fields deterministically if provided
  let assembledPrompt = workingSource;
  if (confirmedFieldsPresent) {
    const sections = [];
    if (fields.goal) {
      sections.push(`Task\n${fields.goal}`);
      if (workingSource.trim().length > 0) {
        sections.push(`Source request (verbatim)\n${workingSource}`);
      }
    } else if (workingSource.trim().length > 0) {
      sections.push(`Task\n${workingSource}`);
    }

    if (fields.context) sections.push(`Context\n${fields.context}`);
    if (fields.targets) sections.push(`Files and targets\n${fields.targets}`);
    if (fields.constraints) sections.push(`Constraints\n${fields.constraints}`);
    if (fields.criteria) sections.push(`Done criteria\n${fields.criteria}`);

    assembledPrompt = sections.join("\n\n");
    changes.push(
      "Structured user-confirmed fields into explicit Task, Context, Target, Constraint, and Verification sections while preserving source literals verbatim.",
    );
  }

  // 6. Decide rewrite vs unchanged
  if (changes.length === 0 || assembledPrompt === source) {
    const contractResult = applyUnchangedPassthrough(
      {
        status: "unchanged",
        prompt: source,
        changes: [],
        assumptions: [],
        question: null,
        message:
          "Returned unchanged from memory. Add confirmed fields below to assemble a structured layout, or use Model Mode for semantic freeform rewriting.",
      },
      source,
    );
    return finalizeLocalResponse(
      source,
      contractResult,
      "No local structural or lexical change was required.",
    );
  }

  const contractResult = {
    status: "rewrite",
    prompt: assembledPrompt,
    changes: changes.slice(0, 3),
    assumptions,
    question: null,
    message:
      "Prepared locally in browser memory. Zero user text was transmitted over the network.",
  };

  return finalizeLocalResponse(
    source,
    contractResult,
    "Local deterministic assembly completed without network access.",
  );
}

function finalizeLocalResponse(source, contractResult, processingNote) {
  const safeResult = applyUnchangedPassthrough(contractResult, source);
  const validation = validateRewriteResult(safeResult);
  if (!validation.valid) {
    return {
      ok: false,
      errorCode: "local_contract_error",
      errorMessage: `Internal contract check failed: ${validation.errors.join(" ")}`,
      mode: "local",
      contractVersion: CONTRACT_VERSION,
    };
  }

  const triggers = inspectClaudeTriggers(source, safeResult.prompt);
  const literalCheck =
    safeResult.prompt !== null
      ? checkLiteralDrift(source, safeResult.prompt)
      : { ok: true, warnings: [] };
  const diff =
    safeResult.prompt !== null ? computeLineDiff(source, safeResult.prompt) : [];

  return {
    ok: true,
    mode: "local",
    contractVersion: CONTRACT_VERSION,
    processingNote,
    result: safeResult,
    triggers,
    literalCheck,
    diff,
    meta: {
      provider: "Browser memory (no network)",
      model_requested: null,
      model_served: null,
      stop_reason: null,
      request_id: null,
      latency_ms: 0,
      checked_at_utc: new Date().toISOString().replace(/\.\d+Z$/, "Z"),
    },
  };
}
