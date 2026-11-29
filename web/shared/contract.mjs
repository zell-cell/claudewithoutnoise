/**
 * Contract v1.0.0 validator and Anthropic Structured Outputs wire schema.
 * Mirrors handoff/rewrite-result.schema.json (JSON Schema 2020-12) strictly.
 */

export const CONTRACT_VERSION = "1.0.0";
export const MAX_INPUT_CHARS = 24_000;
export const MAX_FIELD_CHARS = 4_000;

export const VALID_STATUSES = Object.freeze([
  "rewrite",
  "unchanged",
  "needs_context",
  "out_of_scope",
]);

/**
 * Anthropic constrained-decoding compatible JSON Schema (flattened without
 * unsupported allOf/if/then or minLength/minItems keywords).
 * Full conditional Contract v1.0.0 validation runs via validateRewriteResult().
 */
export const ANTHROPIC_WIRE_SCHEMA = Object.freeze({
  type: "object",
  additionalProperties: false,
  required: ["status", "prompt", "changes", "assumptions", "question", "message"],
  properties: {
    status: {
      type: "string",
      enum: ["rewrite", "unchanged", "needs_context", "out_of_scope"],
    },
    prompt: { type: ["string", "null"] },
    changes: { type: "array", items: { type: "string" } },
    assumptions: { type: "array", items: { type: "string" } },
    question: { type: ["string", "null"] },
    message: { type: ["string", "null"] },
  },
});

const ALLOWED_KEYS = new Set([
  "status",
  "prompt",
  "changes",
  "assumptions",
  "question",
  "message",
]);

function isNonEmptyString(value) {
  return typeof value === "string" && value.length > 0;
}

function isStringOrNull(value) {
  return value === null || typeof value === "string";
}

function isNonEmptyStringArray(value) {
  return (
    Array.isArray(value) &&
    value.every((item) => typeof item === "string" && item.length > 0)
  );
}

/**
 * Strictly validates an object against handoff/rewrite-result.schema.json.
 * Returns { valid: true, errors: [] } or { valid: false, errors: string[] }.
 */
export function validateRewriteResult(candidate) {
  const errors = [];

  if (candidate === null || typeof candidate !== "object" || Array.isArray(candidate)) {
    return { valid: false, errors: ["Result must be a JSON object."] };
  }

  for (const key of ALLOWED_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(candidate, key)) {
      errors.push(`Missing required property "${key}".`);
    }
  }

  for (const key of Object.keys(candidate)) {
    if (!ALLOWED_KEYS.has(key)) {
      errors.push(`Unexpected property "${key}" (additionalProperties is false).`);
    }
  }

  const { status, prompt, changes, assumptions, question, message } = candidate;

  if (!VALID_STATUSES.includes(status)) {
    errors.push(`Invalid status "${String(status)}".`);
  }
  if (!isStringOrNull(prompt)) {
    errors.push('Property "prompt" must be a string or null.');
  }
  if (!isNonEmptyStringArray(changes)) {
    errors.push('Property "changes" must be an array of non-empty strings.');
  }
  if (!isNonEmptyStringArray(assumptions)) {
    errors.push('Property "assumptions" must be an array of non-empty strings.');
  }
  if (!isStringOrNull(question)) {
    errors.push('Property "question" must be a string or null.');
  }
  if (!isStringOrNull(message)) {
    errors.push('Property "message" must be a string or null.');
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  // Conditional allOf/if/then invariants from handoff/rewrite-result.schema.json
  if (status === "rewrite") {
    if (!isNonEmptyString(prompt)) {
      errors.push('Status "rewrite" requires a non-empty "prompt".');
    }
    if (changes.length < 1) {
      errors.push('Status "rewrite" requires at least 1 entry in "changes".');
    }
    if (question !== null) {
      errors.push('Status "rewrite" requires "question" to be null.');
    }
  } else if (status === "unchanged") {
    if (!isNonEmptyString(prompt)) {
      errors.push('Status "unchanged" requires a non-empty "prompt".');
    }
    if (changes.length !== 0) {
      errors.push('Status "unchanged" requires "changes" to be empty.');
    }
    if (assumptions.length !== 0) {
      errors.push('Status "unchanged" requires "assumptions" to be empty.');
    }
    if (question !== null) {
      errors.push('Status "unchanged" requires "question" to be null.');
    }
  } else if (status === "needs_context") {
    if (prompt !== null) {
      errors.push('Status "needs_context" requires "prompt" to be null.');
    }
    if (changes.length !== 0) {
      errors.push('Status "needs_context" requires "changes" to be empty.');
    }
    if (!isNonEmptyString(question)) {
      errors.push('Status "needs_context" requires a non-empty "question".');
    }
  } else if (status === "out_of_scope") {
    if (prompt !== null) {
      errors.push('Status "out_of_scope" requires "prompt" to be null.');
    }
    if (changes.length !== 0) {
      errors.push('Status "out_of_scope" requires "changes" to be empty.');
    }
    if (question !== null) {
      errors.push('Status "out_of_scope" requires "question" to be null.');
    }
    if (!isNonEmptyString(message)) {
      errors.push('Status "out_of_scope" requires a non-empty "message".');
    }
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Enforces Stage 1 empirical mitigation (S05a / C29):
 * When status is "unchanged", discard any echoed string and bind directly
 * to the untouched in-memory originalInput to prevent NFD -> NFC drift.
 */
export function applyUnchangedPassthrough(result, originalInput) {
  if (result && result.status === "unchanged") {
    return {
      ...result,
      prompt: originalInput,
    };
  }
  return result;
}
