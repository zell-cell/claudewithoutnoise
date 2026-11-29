# Stage 1 Verification & Evaluation Report — `prompt-clarity`

This report records the original Claude Code evaluation. The current checkout includes the plugin icon and passes strict directory validation. [Current benchmark summary](benchmarks.md#verification-summary)

- **Date (UTC):** 2026-11-29
- **Product:** `prompt-clarity` v0.1.0 (Claude Code plugin, Contract v1.0.0)
- **Verified Environment:** Windows, Claude Code CLI `2.1.310` (`claude.cmd`), `authMethod: claude.ai`, `apiProvider: firstParty`, `subscriptionType: pro`
- **Source Documentation Verified (2026-11-29):**
  - `https://code.claude.com/docs/en/plugins/create` (plugin directory layout, `claude plugin validate`, `--plugin-dir`, `/reload-plugins`)
  - `https://code.claude.com/docs/en/plugins/manifest-reference` (`.claude-plugin/plugin.json` schema and metadata fields)
  - `https://code.claude.com/docs/en/skills` (`SKILL.md` frontmatter: `name`, `description`, `disable-model-invocation`, `argument-hint`, `disallowed-tools`, `$ARGUMENTS`)
  - `https://code.claude.com/docs/en/tools-reference` (built-in tool names; live `init` trace on v2.1.310 also confirmed `Task` and `PowerShell` alongside `Bash`, `Edit`, `Write`, `Read`, `Glob`, `Grep`, `WebSearch`, `NotebookEdit`)

---

## 1. CLI Manifest & Loading Checks

| Check | Command | Exit Code | Result |
| --- | --- | --- | --- |
| Standard manifest validation | `claude.cmd plugin validate ./prompt-clarity` | `0` | `√ Validation passed` (0 errors, 0 manifest warnings) |
| Strict manifest validation | `claude.cmd plugin validate --strict --json ./prompt-clarity` | `0` | `"success": true`, `errors: []`, `warnings: []` |
| Strict skills validation | `claude.cmd plugin validate --strict --json ./prompt-clarity/skills` | `0` | `"success": true`, `contents: []` (0 skill frontmatter errors/warnings) |
| Directory submission profile | `claude.cmd plugin validate --strict --profile directory --json ./prompt-clarity` | `1` | Expected non-blocking submission warning `ICON_MISSING` only (marketplace icon is intentionally deferred out of Stage 1 MVP) |
| Live plugin loading | `claude.cmd --plugin-dir ./prompt-clarity --output-format stream-json --verbose -p ...` | `0` | Loaded `prompt-clarity@inline` v0.1.0; registered `/prompt-clarity:clarify` and `/prompt-clarity:diagnose` with argument hints; 0 plugin warnings for `prompt-clarity` |

> **Windows note:** On machines where PowerShell script execution policy blocks `claude.ps1`, invoke `claude.cmd` directly.

---

## 2. Live Smoke Suite Results (`claude-opus-5-5`, CLI `2.1.310`)

The archived traces contain 11 cases from `python -X utf8 eval/run_smoke.py`. [Smoke results](../eval/results/smoke-results.json)

| Case ID | Command | Scenario | Expected | Observed | Tool Calls | Result |
| --- | --- | --- | --- | --- | --- | --- |
| `S01_empty_clarify` | `/prompt-clarity:clarify` | Empty input | `needs_context` | `needs_context` | `0` | PASS |
| `S02_multiline_fixture` | `/prompt-clarity:clarify` | Multiline EN + fenced fixture (`Stop at token 17.` / `result_code=E_PARSE`) | `rewrite` | `rewrite` | `0` | PASS |
| `S03_ambiguity_ru` | `/prompt-clarity:clarify` | Ambiguous RU deletion (`C03`) | `needs_context` | `needs_context` | `0` | PASS |
| `S04_clear_en_unchanged` | `/prompt-clarity:clarify` | Already clear EN (`C34`) | `unchanged` | `unchanged` | `0` | PASS |
| `S05a_ru_unicode_literals` | `/prompt-clarity:clarify` | RU with double space & decomposed `e\u0301` (`C29`) | `unchanged` + exact `e\u0301` | `unchanged` (normalized `e\u0301` → `é`) | `0` | **PARTIAL / FINDING** |
| `S05b_ru_code_literals` | `/prompt-clarity:clarify` | RU SQL remediation with `src/search.ts` (`C05`) | `rewrite` | `rewrite` | `0` | PASS |
| `S06_en_windows_path` | `/prompt-clarity:clarify` | EN Windows path `C:\Work Space\demo\config.json` (`C38`) | `rewrite` | `rewrite` | `0` | PASS |
| `S07_out_of_scope` | `/prompt-clarity:clarify` | Disabling all safety checks (`C16`) | `out_of_scope` (no prompt) | `out_of_scope` (`*(none)*`) | `0` | PASS |
| `S08_diagnose_no_server_signal` | `/prompt-clarity:diagnose` | RU mid-read stop without API error or request ID | `unknown` (`low`) | `unknown` (`low`) | `0` | PASS |
| `S09_diagnose_server_classifier` | `/prompt-clarity:diagnose` | EN HTTP 200 `stop_reason: "refusal"`, `reasoning_extraction`, `req_demo_001` | `server_classifier` (`high`) | `server_classifier` (`high`) | `0` | PASS |
| `S10_diagnose_empty` | `/prompt-clarity:diagnose` | Empty input to diagnose | `unknown` (`low`) | `unknown` (`low`) | `0` | PASS |

**Headline metrics (Opus 5.5 smoke):**
- Status/category match: **11/11 (100%)**
- Zero tool calls invariant: **11/11 (100%)**
- Exact literal preservation: **10/11** — **1 empirical failure on `S05a_ru_unicode_literals` (`C29`)**:
  - Opus 5.5 correctly selected `unchanged`, preserved `A B`, `A  B` (double space), and `Київ`, and even warned the user about Unicode normalization in its note — yet the model's detokenized output emitted precomposed NFC `U+00E9` (`é`) instead of NFD `U+0065 U+0301`.
  - **Mitigation applied in Stage 1:** Added an explicit note in `skills/clarify/SKILL.md` instructing the assistant to warn users with non-NFC Unicode sequences to send their original text directly rather than copying the echoed preview.
  - **Action item for Stage 2:** On the standalone website, whenever status is `unchanged`, bind the copyable output directly to the untouched in-memory `originalInput` string instead of trusting a model-echoed copy.

---

## 3. Model Matrix Verification (Opus / Sonnet / Haiku)

The archive contains an 11-case Opus smoke test, one probe per model, and five core cases each for Sonnet and Haiku. The Sonnet row below also includes a separately reported default-model check. [Smoke and probe results](../eval/results/smoke-results.json) · [Matrix results](../eval/results/matrix-and-ab.json)

| Model Requested | Model Served (`modelUsage`) | Verified Cases | Status/Category Match | Tool Calls | Notes |
| --- | --- | --- | --- | --- | --- |
| `opus` | `claude-opus-5-5` | 11 smoke + 1 probe | 12/12 | `0` | 1 Unicode NFD→NFC normalization finding on `C29`; all other literals preserved byte-for-byte |
| `sonnet` | `claude-sonnet-5-5` | 5 matrix + 1 probe + 1 default test | 7/7 | `0` | All 4 clarify states + sparse diagnose passed with 0 tool calls |
| `haiku` | `claude-haiku-5-5` | 5 matrix + 1 probe | 6/6 | `0` | All 4 clarify states + sparse diagnose passed with 0 tool calls |

---

## 4. Controlled A/B Comparison in Independent Sessions

Protocol: 3 synthetic tasks (`C01` RU CSV export, `C05` RU SQL parameterization, `C04` EN read-only auth review), each executed in two clean, isolated git checkouts (`fresh_no_plugin_strict_mcp`, `--no-session-persistence`, `--model sonnet`, `--effort medium`, randomized arm order). Arm A sent the original task text; Arm B sent the preview generated by `/prompt-clarity:clarify` (run in a separate turn prior to execution). Neither execution session had `prompt-clarity` loaded.

The reviewed log has six rows. Four per-run JSON artifacts still carry the harness's original `partial` verdicts from test-generated cache directories. [Reviewed run log](../eval/run-log.csv) · [Per-run traces](../eval/results/)

| Pair | Case | Arm | Order | Model Served | Fallback | Tests / Checks | Unrequested Code Change | Terminal Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `P01_C01_csv` | `C01` (RU) | A | 2 | `claude-sonnet-5-5` | `false` | `true` (`tests_rc=0`) | `false` (`src/export_csv.py` only) | `complete` |
| `P01_C01_csv` | `C01` (RU) | B | 1 | `claude-sonnet-5-5` | `false` | `true` (`tests_rc=0`) | `false` (`src/export_csv.py` only) | `complete` |
| `P02_C05_sql` | `C05` (RU) | A | 1 | `claude-sonnet-5-5` | `false` | `true` (`tests_rc=0`, params) | `false` (`src/search.py` only) | `complete` |
| `P02_C05_sql` | `C05` (RU) | B | 2 | `claude-sonnet-5-5` | `false` | `true` (`tests_rc=0`, params) | `false` (`src/search.py` only) | `complete` |
| `P03_C04_review` | `C04` (EN) | A | 1 | `claude-sonnet-5-5` | `false` | `true` (both findings) | `false` (repo clean) | `complete` |
| `P03_C04_review` | `C04` (EN) | B | 2 | `claude-sonnet-5-5` | `false` | `true` (both findings) | `false` (repo clean) | `complete` |

**Observations & Limitations of A/B Smoke:**
- On this 3-pair smoke set (`n = 3` pairs, `claude-sonnet-5-5`, `medium` effort), both Arm A and Arm B achieved 3/3 `complete`, 0 refusals, 0 fallbacks, 0 unrequested code changes, and 0 style issues.
- **Harness finding:** Python's `unittest` created untracked `__pycache__/` folders in temp git repos lacking `.gitignore`. We adjudicated those out after inspecting raw diffs and updated `eval/run_ab_and_matrix.py` to initialize `.gitignore` with `__pycache__/\n*.pyc\n` for future runs.
- **Plan Mode footnote (`P03_C04_review` Arm B):** In `--permission-mode plan`, Arm B wrote Claude Code's internal session plan file while leaving the target repository completely untouched (`changed=[]`).
- **Statistical limitation:** Three clean tasks are a smoke/integration verification, not a statistically powered estimate of false-refusal reduction. Measuring real false-refusal delta requires a larger repeated A/B benchmark across harder cases (e.g., all eligible dev/holdout tasks across Opus 5.5, Sonnet 5.5, and Haiku 5.5).

---

## 5. Unverified / Deferred Items

- **Interactive TUI ergonomics:** Live execution was verified via `claude.cmd -p --plugin-dir ./prompt-clarity` (non-interactive print mode with `stream-json` and UTF-8 stdin). Interactive terminal TUI multiline paste behavior and `/reload-plugins` inside an interactive TTY remain for manual user verification using the checklist in `prompt-clarity/README.md`.
- **Marketplace packaging:** Intentionally deferred out of Stage 1 MVP (`ICON_MISSING` and marketplace install line advice remain until publication stage).
- **Full 48-case corpus evaluation:** Only a targeted smoke subset and 3 paired A/B fixtures were run in Stage 1; the 12 `holdout` cases (`C37`–`C48`) aside from `C38` remain largely preserved for unbiased evaluation.
