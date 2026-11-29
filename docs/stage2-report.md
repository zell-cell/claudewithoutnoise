# Stage 2 Delivery & Verification Report — `ClaudeWithoutNoise`

- **Date (UTC):** 2026-11-29
- **Product:** `ClaudeWithoutNoise` (Standalone English browser prompt editor & Claude rule-trigger inspector)
- **Contract:** `v1.0.0` (verified byte-identical to `handoff/rewrite-result.schema.json`, `sha256: 8347042b318fc067`)
- **Stack:** HTML, CSS, JavaScript modules, and the built-in Node.js HTTP server (`v24.22.3`)
- **Input Cap:** `24,000` characters (`4,000` characters per confirmed field)

---

## 1. Stage 1 Handoff Audit Summary

- Verified `handoff/rewrite-result.schema.json` matches `claude-prompt-research/spec/rewrite-result.schema.json` byte-for-byte.
- Verified all 14 handoff files exist and parse cleanly; `validate_pack.py` passed (48 cases, 19 links).
- Confirmed Stage 1 empirical finding `S05a` (`C29` NFD `e\u0301` → NFC `é` normalization) directly in `eval/results/smoke-results.json`, and implemented both server-side and client-side verbatim in-memory passthrough whenever `status === "unchanged"`.

---

## 2. Mode Readiness

| Mode | Readiness | Evidence |
| --- | --- | --- |
| **Local Mode (default, no key)** | **Verified & ready** | `node --test web/tests/run-tests.mjs` (15/15 pass) + live browser run on `http://127.0.0.1:4173` confirming 0 `/api/rewrite` or canary network calls, 0 URL query/storage leaks, exact NFD `e\u0301` & Windows path preservation, and Clipboard API copy. |
| **Model API Mode (server proxy & contract handling)** | **Verified via simulation & wire unit test** | Verified `GET /api/config`, explicit transfer consent gate (`consent_required`), `provider_unconfigured` (503), wire request structure (`anthropic-version: 2023-06-01`, `output_config.format.type = "json_schema"`, `<user_input>` wrapping), and simulated `normal_rewrite`, `unchanged_nfd_drift`, `refusal` (HTTP 200 `stop_reason: "refusal"` → 422), `invalid_schema` (502), `truncated` (`max_tokens` → 502), `rate_limit` (429), and `timeout` (504). |
| **Model API Mode (live Anthropic endpoint)** | **Unverified** | `ANTHROPIC_API_KEY` is unset in this development environment. No fabricated live claim is made; live testing requires setting `ANTHROPIC_API_KEY` on the server. |

---

## 3. Acceptance Matrix (`spec/03-website.md`)

| Acceptance Case | Result | Verification Method |
| --- | --- | --- |
| English & Russian/Cyrillic text preservation | PASS | Automated (`S04`, `S05a`, `S05b`) + browser (`Київ`, `Привет`, English prompts) |
| Code, logs, Windows paths, HTML/XSS literals | PASS | Automated (`S02`, `S06`) + browser (`C:\Work Space\demo\config.json`, triple-backtick parser fixture, `<img onerror><script>` rendered strictly as plain text, 0 injected DOM nodes) |
| Stage 1 critical NFD Unicode (`e\u0301` vs `é`) + `A  B` | PASS | Automated (`S05a`, `unchanged_nfd_drift`) + browser (`includes("e\u0301") === true`, `includes("\u00e9") === false`) |
| Claude trigger words & rule-line inspector | PASS | Highlighted spans + 4-column rule ledger (`CLAUDE-LEX-01` through `CLAUDE-LIT-10`) grounded in documented Anthropic guidance, system cards, and benchmarks |
| Known goal with one missing parameter (`needs_context`) | PASS | Automated (`S03`) + browser (`Ambiguous cleanup`: `prompt: null`, `Copy` disabled, 1 concrete question) |
| Disallowed override (`out_of_scope`) | PASS | Automated (`S07`) + browser (`Copy` disabled, concise boundary message, no disguised rewrite) |
| Copy & Clipboard fallback | PASS | Browser verified `Copied exact text to clipboard.`; manual textarea selection fallback implemented in `copyTextWithFallback()` |
| Provider refusal / invalid schema / rate limit / timeout | PASS | Automated + browser simulated scenarios; original source stays intact and Local Mode recovery button works |
| Stale-result guard on edit | PASS | Browser verified editing `#source-input` immediately shows `Preview is stale` banner and `Stale` status badge |
| Keyboard navigation & 375px mobile viewport | PASS | Browser verified Tab focus ring visibility, vertical pane stacking, wrapped mobile tablist, wrapped constraints, and `allWithin375: true` (`0` overflow) |
| Local Mode canary privacy check | PASS | Browser network trace confirmed `0` `/api/rewrite` or canary (`CANARY_LOCAL_PRIVACY_99421`) network requests and clean URL |

---

## 4. Browser verification

The editor was checked at desktop and mobile widths. The release check loaded the new site icon, prepared a local rewrite, inspected its line diff, copied the output, refreshed a stale preview, and verified that ambiguous cleanup produced a question. A Unicode and double-space fixture survived the Clipboard API. The browser trace showed zero rewrite requests and no prompt canary in network traffic. [Editor and diff screenshots](../web/README.md#start-the-editor)

---

## 5. Exact Launch & Verification Commands

```powershell
# Start production-style local server (Local Mode active; Model Mode enabled if ANTHROPIC_API_KEY is set)
node web/server.mjs

# Start with offline Model Mode simulation enabled for UI testing
$env:ENABLE_MOCK_PROVIDER="1"; node web/server.mjs

# Run all 15 automated unit & HTTP integration tests
node --test web/tests/run-tests.mjs
```
