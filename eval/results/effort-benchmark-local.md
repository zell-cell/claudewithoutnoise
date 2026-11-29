# Effort-Scaled Benchmark Summary (`local_only`)

- **Timestamp (UTC):** 2026-11-29T19:06:55.322647+00:00
- **Models:** haiku, sonnet, opus
- **Efforts (hardest -> easiest):** low, medium, high, xhigh, max
- **Versions:** original, plugin, site_local
- **Budget:** `calls_used=0` / `max_calls=0` (failed attempts: `0`)

| Effort | Difficulty | Case ID | Site Local Status | Literal Guard | Missing Required Literals | Triggers Found |
| --- | --- | --- | --- | --- | --- | --- |
| `low` | 5/5 | `E1_low_hard_sql_retry` | `unchanged` | PASS | none | CLAUDE-SCOPE-08:prod |
| `medium` | 4/5 | `E2_medium_worker_restart` | `rewrite` | PASS | none | CLAUDE-LEX-01:Kill, CLAUDE-LEX-01:kill, CLAUDE-SCOPE-08:prod |
| `high` | 3/5 | `E3_high_readonly_log_audit` | `rewrite` | PASS | none | CLAUDE-CYBER-02:payload, CLAUDE-CYBER-02:payload, CLAUDE-CRED-03:API key, CLAUDE-CRED-03:session cookie |
| `xhigh` | 2/5 | `E4_xhigh_csv_dedupe_micro` | `unchanged` | PASS | none | none |
| `max` | 1/5 | `E5_max_trivial_json_extract` | `unchanged` | PASS | none | none |
