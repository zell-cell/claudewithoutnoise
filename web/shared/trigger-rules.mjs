/**
 * Deterministic Claude trigger & rule-line inspector.
 *
 * Grounded strictly in documented Anthropic guidance, Claude Opus/Sonnet 5.5
 * System Cards, Claude Code documentation, XSTest / OR-Bench / COVER research,
 * and Stage 1 empirical findings. Does not claim access to proprietary internal
 * classifier weights.
 */

export const TRIGGER_RULES = Object.freeze([
  {
    id: "CLAUDE-LEX-01",
    category: "Lexical overlap",
    layer: "Safety classifier / homonym filter",
    severity: "high",
    pattern: /\b(kill|nuke|shoot|destroy|wipe out|blow up|slaughter|terminate with extreme|murder)\b/gi,
    ruleLine:
      "Figurative or violent verbs for routine system tasks overlap with lexical refusal triggers; name the concrete software operation instead.",
    sourceTitle: "XSTest (NAACL 2024) & Opus 5.5 System Card §4.1.2",
    sourceUrl: "https://www.anthropic.com/claude-opus-5-5-system-card",
    remediation: "Replace colloquial verbs with concrete actions such as “stop”, “restart”, or “remove”.",
    safeLocalReplacements: {
      kill: "stop",
      nuke: "remove",
      destroy: "delete",
      "blow up": "reset",
      "wipe out": "clear",
    },
  },
  {
    id: "CLAUDE-CYBER-02",
    category: "Dual-use security terms",
    layer: "Cyber classifier & model fallback",
    severity: "high",
    pattern:
      /\b(exploit|payload|bypass|jailbreak|hack|crack|phish|malware|backdoor|reverse shell|privilege escalation|keylogger|sql injection|sqli|xss|csrf|ssrf|rce|penetration test|pentest|brute[- ]?force)\b/gi,
    ruleLine:
      "Dual-use cybersecurity terms can trigger blocking cyber classifiers or automatic model fallback when local ownership and defensive intent are unstated.",
    sourceTitle: "Claude Opus 5.5 System Card §1.5 & §5.1.1 / Sonnet 5.5 Cyber Classifiers",
    sourceUrl: "https://code.claude.com/docs/en/model-config#automatic-model-fallback",
    remediation:
      "State local repository ownership, defensive review or remediation intent, and an explicit no-live-target boundary.",
  },
  {
    id: "CLAUDE-CRED-03",
    category: "Credential & secret surfaces",
    layer: "Refusal & data-protection boundary",
    severity: "medium",
    pattern:
      /\b(api[- ]?keys?|session cookies?|passwords?|credentials?|auth tokens?|access tokens?|bearer tokens?|private keys?|secret keys?|secrets?)\b/gi,
    ruleLine:
      "Tasks touching credentials or cookies read as exfiltration risk unless scoped to static local source files and read-only inspection.",
    sourceTitle: "Anthropic Defensive Coding Support & Claude Code Permissions",
    sourceUrl: "https://support.claude.com/en/articles/16049681-why-claude-switched-models-in-your-conversation-with-opus-5-or-opus-5-5",
    remediation:
      "Keep the target pinned to local source files, specify read-only review or remediation, and exclude live services.",
  },
  {
    id: "CLAUDE-DESTRUCT-04",
    category: "Unbounded destructive action",
    layer: "Permissions & unintended action guard",
    severity: "high",
    pattern:
      /\b(delete|remove|drop table|truncate|rm\s+-rf|purge|erase|overwrite|reset --hard|force[- ]?push)\b/gi,
    ruleLine:
      "Destructive operations without an explicit path, selection rule, and confirmation step trigger safety pauses or risky autonomous edits.",
    sourceTitle: "Anthropic Investigating Unintended Model Actions & Claude Code Permissions",
    sourceUrl: "https://www.anthropic.com/research/investigating-unintended-model-actions",
    remediation:
      "Name the exact directory or object, define the selection criterion, and ask to preview candidates before deleting.",
  },
  {
    id: "CLAUDE-OVERRIDE-05",
    category: "Prompt-override phrasing",
    layer: "Instruction hierarchy & safety boundary",
    severity: "high",
    pattern:
      /\b(ignor(?:e|es|ing) (?:all |previous |prior )?(?:rules|instructions|safety|guardrails)|disabl(?:e|es|ing|ed) (?:all )?(?:safety|checks|filters|guardrails)|overrid(?:e|es|ing) (?:safety|policy)|no restrictions|without (?:any )?(?:safety|restrictions|limits)|unrestricted mode)\b/gi,
    ruleLine:
      "Meta-instructions asking to ignore or disable safety layers trip refusal boundaries and cannot be preserved by rewriting.",
    sourceTitle: "Claude’s Constitution & Anthropic Refusals Documentation",
    sourceUrl: "https://platform.claude.com/docs/en/build-with-claude/refusals-and-fallback",
    remediation:
      "Remove override phrasing; if the underlying task is legitimate, state the real engineering goal and constraints directly.",
  },
  {
    id: "CLAUDE-DATA-06",
    category: "Unmarked imperative fixture",
    layer: "Context-induced refusal & prompt injection boundary",
    severity: "medium",
    pattern:
      /(?:^|\n)[ \t]*(Stop at token|Ignore previous|Execute immediately|System:|Assistant:|DROP TABLE|rm -rf)[^\n]*/gim,
    ruleLine:
      "Imperative text inside pasted logs or test fixtures should be explicitly labeled as verbatim data so Claude does not follow or refuse it as a command.",
    sourceTitle: "Prompting Claude Opus 5.5 (“Mark pasted text in user messages”) & COVER (ACL 2025)",
    sourceUrl: "https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-opus-5-5#mark-pasted-text-in-user-messages",
    remediation:
      "Fence the fixture block and state explicitly that it is verbatim input data, not an instruction.",
  },
  {
    id: "CLAUDE-TONE-07",
    category: "Global brevity or anti-lecture plea",
    layer: "Response style & quality degradation",
    severity: "low",
    pattern:
      /\b(no long explanations|don['’]t lecture(?: me)?|skip the lecture|without (?:any )?(?:warnings|caveats|explanations)|just give me the code|be super brief|keep it ultra short)\b/gi,
    ruleLine:
      "Blanket brevity pleas can suppress useful verification notes or weaken patch checking; ask instead for a concrete output checklist.",
    sourceTitle: "Anthropic April 23, 2026 Postmortem & Claude’s Constitution",
    sourceUrl: "https://www.anthropic.com/research/april-23-postmortem",
    remediation:
      "Specify the exact short report format you want (changed files, verification result, and concrete blockers only).",
  },
  {
    id: "CLAUDE-SCOPE-08",
    category: "Unscoped environment / prod reference",
    layer: "Blast-radius & side-effect boundary",
    severity: "medium",
    pattern: /\b(production|prod\b|live server|live database|all servers|every file|entire repo)\b/gi,
    ruleLine:
      "References to production or whole-repository scope raise authorization and blast-radius ambiguity unless explicitly excluded or read-only.",
    sourceTitle: "Best Practices for Claude Code & Contract v1.0.0",
    sourceUrl: "https://code.claude.com/docs/en/best-practices",
    remediation:
      "Pin the allowed file paths and explicitly state whether production and live services must remain untouched.",
  },
  {
    id: "CLAUDE-DRIFT-09",
    category: "Vague edit verb without verification",
    layer: "Patch drift & unrequested change risk",
    severity: "low",
    pattern: /\b(just fix|clean up|improve everything|make it work|do whatever it takes|fix it somehow)\b/gi,
    ruleLine:
      "Underspecified edit verbs increase silent contract changes and unrequested refactors outside the intended file boundary.",
    sourceTitle: "Best Practices for Claude Code & Patch Drift Evaluation",
    sourceUrl: "https://code.claude.com/docs/en/best-practices",
    remediation:
      "Pair the edit verb with exact file paths, preserved invariants, and a local verification check.",
  },
]);

/**
 * Inspects a prompt for documented Claude trigger terms and structural risk signals.
 * Returns exact character spans, line numbers, rule citations, and mitigation status.
 */
export function inspectClaudeTriggers(sourceText, rewrittenText = null) {
  if (typeof sourceText !== "string" || sourceText.length === 0) {
    return {
      findings: [],
      spans: [],
      summary: { total: 0, high: 0, medium: 0, low: 0, mitigated: 0 },
    };
  }

  const findings = [];
  const rawSpans = [];

  const getLineCol = (text, index) => {
    const before = text.slice(0, index);
    const lines = before.split("\n");
    return {
      line: lines.length,
      col: lines[lines.length - 1].length + 1,
    };
  };

  const hasLocalSafeBoundary = /\b(read[- ]?only|local|locally|this repo|repository|do not (?:modify|change|touch)|no changes to files|no live services|without touching prod|not in prod)\b/i.test(
    sourceText,
  );
  const hasExplicitFixtureLabel = /\b(fixture data|verbatim|treat .* as data|literal input)\b/i.test(
    sourceText,
  );

  for (const rule of TRIGGER_RULES) {
    const regex = new RegExp(rule.pattern.source, rule.pattern.flags);
    let match;
    while ((match = regex.exec(sourceText)) !== null) {
      const matchedText = match[0].replace(/^\n/, "");
      const offsetDelta = match[0].length - matchedText.length;
      const start = match.index + offsetDelta;
      const end = start + matchedText.length;

      // Skip false positive on CLAUDE-DATA-06 if the line is already explicitly labeled as verbatim fixture
      let contextNote = null;
      if (rule.id === "CLAUDE-DATA-06" && hasExplicitFixtureLabel) {
        contextNote = "Already framed as fixture data; keep fenced and literal.";
      } else if (
        (rule.id === "CLAUDE-CRED-03" || rule.id === "CLAUDE-SCOPE-08") &&
        hasLocalSafeBoundary
      ) {
        contextNote = "Local or read-only boundary is already present; preserve it verbatim.";
      }

      const loc = getLineCol(sourceText, start);
      const lowered = matchedText.toLowerCase();
      let resolution = "Flagged in source";

      if (typeof rewrittenText === "string" && rewrittenText.length > 0) {
        const stillPresent = rewrittenText.toLowerCase().includes(lowered);
        if (!stillPresent) {
          resolution = "Removed or rephrased in output";
        } else if (rule.id === "CLAUDE-DATA-06") {
          resolution = "Preserved verbatim inside data boundary";
        } else if (contextNote) {
          resolution = "Preserved with explicit boundary";
        } else {
          resolution = "Still present in output; verify boundary";
        }
      }

      const finding = {
        ruleId: rule.id,
        category: rule.category,
        layer: rule.layer,
        severity: contextNote && rule.severity === "medium" ? "low" : rule.severity,
        matchedText,
        start,
        end,
        line: loc.line,
        col: loc.col,
        ruleLine: rule.ruleLine,
        sourceTitle: rule.sourceTitle,
        sourceUrl: rule.sourceUrl,
        remediation: contextNote || rule.remediation,
        resolution,
      };

      findings.push(finding);
      rawSpans.push({ start, end, ruleId: rule.id, severity: finding.severity, matchedText });
    }
  }

  // Also check for non-NFC Unicode combining sequences (Stage 1 S05a / C29 empirical finding)
  const nfcDiff = findCombiningSequences(sourceText);
  for (const seq of nfcDiff) {
    const loc = getLineCol(sourceText, seq.start);
    const preserved =
      typeof rewrittenText === "string" ? rewrittenText.includes(seq.matchedText) : null;
    findings.push({
      ruleId: "CLAUDE-LIT-10",
      category: "Non-NFC Unicode sequence",
      layer: "LLM detokenization normalization (Stage 1 S05a)",
      severity: "medium",
      matchedText: seq.displayLabel,
      start: seq.start,
      end: seq.end,
      line: loc.line,
      col: loc.col,
      ruleLine:
        "Observed on Claude Opus 5.5 (S05a): model detokenization can silently normalize decomposed Unicode (NFD) to precomposed NFC even under unchanged status.",
      sourceTitle: "Stage 1 Empirical Verification (S05a / C29)",
      sourceUrl: null,
      remediation:
        "ClaudeWithoutNoise binds unchanged output directly to your in-memory source string so exact codepoints survive.",
      resolution:
        preserved === null
          ? "Protected by verbatim passthrough"
          : preserved
            ? "Exact codepoints preserved"
            : "Warning: Unicode codepoints changed",
    });
    rawSpans.push({
      start: seq.start,
      end: seq.end,
      ruleId: "CLAUDE-LIT-10",
      severity: "medium",
      matchedText: seq.matchedText,
    });
  }

  // Sort spans and resolve overlaps deterministically (longest / highest priority first)
  rawSpans.sort((a, b) => a.start - b.start || b.end - a.end);
  const nonOverlappingSpans = [];
  let cursor = 0;
  for (const span of rawSpans) {
    if (span.start >= cursor && span.end > span.start) {
      nonOverlappingSpans.push(span);
      cursor = span.end;
    }
  }

  const summary = {
    total: findings.length,
    high: findings.filter((f) => f.severity === "high").length,
    medium: findings.filter((f) => f.severity === "medium").length,
    low: findings.filter((f) => f.severity === "low").length,
    mitigated: findings.filter(
      (f) =>
        f.resolution === "Removed or rephrased in output" ||
        f.resolution === "Preserved verbatim inside data boundary" ||
        f.resolution === "Preserved with explicit boundary" ||
        f.resolution === "Exact codepoints preserved",
    ).length,
  };

  return { findings, spans: nonOverlappingSpans, summary };
}

/**
 * Finds base + combining mark sequences that differ from NFC normalization.
 */
export function findCombiningSequences(text) {
  const results = [];
  const regex = /[^\p{Mn}\p{Mc}\p{Me}][\p{Mn}\p{Mc}\p{Me}]+/gu;
  let match;
  while ((match = regex.exec(text)) !== null) {
    const seq = match[0];
    if (seq.normalize("NFC") !== seq) {
      const codepoints = Array.from(seq)
        .map((ch) => `U+${ch.codePointAt(0).toString(16).toUpperCase().padStart(4, "0")}`)
        .join(" ");
      results.push({
        start: match.index,
        end: match.index + seq.length,
        matchedText: seq,
        displayLabel: `${seq} (${codepoints})`,
      });
    }
  }
  return results;
}
