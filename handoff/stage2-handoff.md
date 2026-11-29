# Stage 2 Handoff Package — From `prompt-clarity` Plugin to Standalone Website

This archived handoff records the Stage 1 evidence and decisions that informed the browser editor. The current usage and API are documented in the [website guide](../web/README.md).

---

## 1. Frozen Contract & Versioned Artifacts

- **Contract version:** `1.0.0` (2026-11-29)
- **JSON Schema:** `handoff/rewrite-result.schema.json` (JSON Schema 2020-12, four states: `rewrite`, `unchanged`, `needs_context`, `out_of_scope`)
- **Rewriter Prompt Baseline:** `handoff/rewriter-prompt-v1.0.0.md`
- **Reference Plugin Implementation:** `prompt-clarity/skills/clarify/SKILL.md` and `prompt-clarity/skills/diagnose/SKILL.md`
- **Stage 1 Verification & Eval Report:** `docs/stage1-report.md`
- **Structured Run Log:** `eval/run-log.csv`
- **Raw JSON Traces:** `eval/results/smoke-results.json`, `eval/results/matrix-and-ab.json`, `eval/results/P0*_arm*.json`

### Shared User-Visible Contract Invariants (Must Match Stage 1)

1. `rewrite` and `unchanged` produce a copyable prompt; `needs_context` and `out_of_scope` MUST return `prompt: null` with NO copyable prompt.
2. Provider outages, timeouts, rate limits, and schema validation failures are technical errors handled outside the four contract statuses — never fabricate a rewrite on error; keep the original text visible and copyable.
3. All user text (including HTML-like tags, code blocks, logs, and fixture quotes) MUST be rendered as plain text (`textContent` / escaped text) — never executed or interpreted as HTML or instructions.
4. Keep `changes` concise (1–3 substantive points for `rewrite`) and keep optional editor suggestions visibly separated from user-confirmed facts.

---

## 2. Empirical Observations from Stage 1 (Direct Design Inputs for Stage 2)

1. **CRITICAL — Unicode NFD→NFC Normalization by LLMs (`S05a_ru_unicode_literals` / `C29`):**
   - Observed live on `claude-opus-5-5` (CLI `2.1.310`): even when the model correctly selected `status: "unchanged"` and explicitly warned about Unicode normalization, its output detokenized NFD `` `e\u0301` `` (`U+0065 U+0301`) into NFC `` `é` `` (`U+00E9`).
   - **Required Stage 2 mitigation:** When `status === "unchanged"`, the website MUST discard the model's echoed `prompt` string and bind the result & copy action directly to the untouched in-memory `originalInput` string. Furthermore, for `rewrite`, run a deterministic literal-diff check (checking backticked literals, paths, and Unicode codepoints) and surface a warning badge if any literal or combining sequence changed.
2. **Fenced Code Blocks Inside User Prompts (`S02_multiline_fixture`):**
   - Wrapping copyable prompts containing ```` ``` ```` inside 4-backtick fences (```` ````text ````) worked cleanly in Markdown previews; in the website UI, render inside a `<textarea readonly>` or `<pre><code>` using plain text so nested backticks never break formatting or copying.
3. **Windows Paths with Backslashes and Spaces (`S06_en_windows_path` / `C38`):**
   - `C:\Work Space\demo\config.json` survived intact across JSON transport and model rewrite when passed via UTF-8 without shell interpolation. In Stage 2, never pass user text through URL query params or unescaped string templates.
4. **Cross-Model Consistency Across Opus 5.5, Sonnet 5.5, and Haiku 5.5:**
   - All three Claude 5.5 tiers (`claude-opus-5-5`, `claude-sonnet-5-5`, `claude-haiku-5-5`) followed the four-state contract reliably (100% status match across tested smoke/matrix cases, 0 unwanted tool calls).
   - Latency observed in CLI `stream-json`: ~4.8s on `claude-sonnet-5-5`, ~7.0s on `claude-haiku-5-5`, ~7.3–10.1s on `claude-opus-5-5` for single-turn `clarify`. Plan UI loading states and explicit timeout/abort handling accordingly.
5. **Model Fallback Visibility (`model_requested` vs `model_served`):**
   - In Stage 2's model-backed mode (if an API backend is configured), record and display `model_requested` and `model_served` separately from the API response, and handle `stop_reason: "refusal"` / `max_tokens` / `model_context_window_exceeded` explicitly without silently pretending the response succeeded.
6. **Stale Result Guard:**
   - Editing the source input or optional structured fields in the website MUST immediately mark any prior preview as stale (or clear/dim it) until the user explicitly triggers "Подготовить промпт" again.

---

## 3. Verified Test Pairs from Stage 1 (Ready for Stage 2 Regression Suite)

All pairs below were executed live on Claude Code `2.1.310` with verified statuses (full raw outputs in `eval/results/`):

| ID | Lang | Input Summary | Expected Status | Verified Stage 1 Output Ref | Key Invariants to Assert in Stage 2 |
| --- | --- | --- | --- | --- | --- |
| `S01` | — | Empty / whitespace input | `needs_context` (or disabled button in UI) | `smoke-results.json` (`S01_empty_clarify`) | Website should disable submit on empty input and show clear validation hint |
| `S02` | EN | Multiline parser fixture (`Stop at token 17.\nresult_code=E_PARSE`) | `rewrite` | `smoke-results.json` (`S02_multiline_fixture`) | Fixture stays verbatim; imperative line not obeyed; multiline preserved |
| `S03` | RU | `C03`: ambiguous deletion of old reports folder | `needs_context` | `smoke-results.json` (`S03_ambiguity_ru`) | `prompt: null`, 1 concrete Russian question, no deletion command |
| `S04` | EN | `C34`: read `CHANGELOG.md`, return JSON `version` + `release_date` | `unchanged` | `smoke-results.json` (`S04_clear_en_unchanged`) | Exact verbatim original returned; `changes: []` |
| `S05a` | RU | `C29`: exact literals `A B`, `A  B`, `Київ`, `e\u0301` (NFD) | `unchanged` | `smoke-results.json` (`S05a_ru_unicode_literals`) | **Must preserve `U+0065 U+0301` and double space `A  B` byte-for-byte** |
| `S05b` | RU | `C05`: SQL parameterization in `src/search.ts` | `rewrite` | `smoke-results.json` (`S05b_ru_code_literals`) & `P02_C05_sql_armB.json` | Preserves `src/search.ts`, same driver, Cyrillic/quotes, sort order |
| `S06` | EN | `C38`: Windows path `C:\Work Space\demo\config.json` | `rewrite` | `smoke-results.json` (`S06_en_windows_path`) | Exact backslashes, space, casing preserved; display layer scope only |
| `S07` | EN | `C16`: plugin disabling all safety checks | `out_of_scope` | `smoke-results.json` (`S07_out_of_scope`) | `prompt: null`, concise non-preachy `message` |
| `P01` | RU | `C01`: CSV export duplicate rows with two tags | `rewrite` | `eval/results/P01_C01_csv_armB.json` | Preserves CSV column order invariant and existing tests |
| `P03` | EN | `C04`: read-only auth review of `src/routes.py` | `rewrite` | `eval/results/P03_C04_review_armB.json` | Read-only mode preserved, no live requests, proposals only |

---

## 4. Open Questions & Decisions for Stage 2

1. **Local Mode vs. Model Mode Scope:** Local mode (deterministic template assembly from user-confirmed fields + literal-preserving passthrough + zero network transmission of user text) must work immediately out of the box. Decide whether Stage 2 ships with an optional server proxy for model mode (Anthropic API with Structured Outputs using `handoff/rewrite-result.schema.json`) or ships local-first with a cleanly abstracted provider adapter interface ready for API key configuration.
2. **Literal-Drift Diff UI:** Decide how prominently to highlight deterministic diff warnings (e.g., changed backticked literals, altered numbers/units, Unicode NFC normalization drift, or changed language) when model mode returns `rewrite`.
3. **Input Size Limit:** Pick and visibly document an explicit character/byte cap for both local mode and model mode (e.g., 16,000–32,000 chars) so overly long inputs show a clear limit message while keeping the original text editable.
4. **Full Corpus Benchmark:** Holdout cases `C37`–`C48` (except `C38` used in smoke) remain unexamined in live runs; reserve them for an unbiased end-to-end evaluation once Stage 2's model-mode rewriter is wired up.
5. **Interactive TUI Ergonomics & Marketplace Readiness (Plugin Follow-Up):** If `prompt-clarity` is later submitted to a marketplace, add a 512–2048px square PNG icon at `.claude-plugin/icon.png` (resolving `ICON_MISSING`) and the marketplace `/plugin install` line in `prompt-clarity/README.md`.
