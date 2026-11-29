# Benchmarks

The checks here cover three different outcomes. The website and runner tests check implementation behavior. The saved Claude Code runs check skill responses and a small set of completed tasks. The worker-restart pilot checks a single prompt preview and records where the live comparison stopped.

## Verification summary

| Check | Result |
| --- | --- |
| Website tests | 15/15 passed, including the v1.0.0 contract, literal checks, Unicode passthrough, and simulated API failures |
| Claude Code manifest and skills | Both strict checks passed on CLI `2.1.310`. |
| Directory profile | Validation now passes with the packaged plugin icon. The original run recorded `ICON_MISSING`. |
| Effort benchmark runner tests | 5/5 passed, including dry-run scheduling, the Local Mode integration, and the live call cap with a stubbed CLI |
| Site Model API | Proxy requests and error handling verified with simulations and a stubbed provider. Live Anthropic API behavior remains unverified. |

The local checks ran on Windows with Node.js `24.22.3` and Python `3.10.6`. They used zero model calls. The archived Claude Code runs used a signed-in Claude Code session and include the served model where it was reported. Website API access is configured through a separate server-side key.

## Prompt preview cases

The checks considered the task goal, constraints, expected deliverable, and preservation of exact literals. A literal check covers recognized text patterns. Intent and scope require their own review.

| Scenario | Surface | Status | Observation |
| --- | --- | --- | --- |
| CSV export fix (Russian) | Website Local Mode | `unchanged` | Preserved `src/export_csv.py`, column order, and the expected tests. With confirmed fields, the editor can group the supplied details under English section headings. |
| CSV export fix (Russian) | Plugin, saved preview | `rewrite` | Grouped the task, problem, constraints, and checks in Russian. Kept the file paths and the instruction to preserve column order. [P01 B trace](../eval/results/P01_C01_csv_armB.json) |
| Log review with exact paths (English) | Website Local Mode | `rewrite` | The literal check passed for `src/logging.ts`, `C:\Work Space\demo\config.json`, and `500 ms`. The brevity rewrite still introduced an instruction to list changed files, conflicting with the read-only review and its requested file-and-line references. |
| Ambiguous build cleanup (English) | Website Local Mode | `needs_context` | Kept the preview empty and asked for a directory, a selection rule, and whether to list candidates before deletion. |
| Ambiguous report cleanup (Russian) | Website Local Mode | `unchanged` | Returned the source verbatim and missed the clarification. The cleanup matcher uses JavaScript word boundaries that fail on these Cyrillic words. |
| Ambiguous report cleanup (Russian) | Plugin, saved Haiku run | `needs_context` | Returned one Russian question, an empty preview, and zero tool calls. The question used the current workspace path as an example. [M03 trace](../eval/results/matrix-and-ab.json) |

The direct Local Mode recheck also returned `unchanged` for “Make the dashboard faster.” The read-only conflict comes from the [brevity rule](../web/shared/local-engine.mjs), which can alter the requested answer format even when the literal check passes.

## Worker-restart pilot

The task asked for a change to `scripts/restart_worker.py` and supplied the existing Python helper inline. The pilot used **2 of 5 budgeted model calls**, with zero retries. The following timings and outcomes come from the pilot run notes.

| Step | Calls | Outcome |
| --- | ---: | --- |
| Website Local Mode preview | 0 | `rewrite`. Clarified “Kill” to “Stop” in prose and kept the fenced Python block, `os.kill(...)`, `WORKER_PID_FILE`, and `5 s`. |
| Plugin preview · Haiku 5.5, low effort | 1 | `rewrite` in 9.99 s, one turn, zero tools. Outlined graceful shutdown, polling, fallback, and restart. The preview dropped the inline Python block. |
| Original prompt · downstream Haiku evaluation | 1 | Timed out at 90 s with `--tools ""`. The run stopped after this attempt. |
| Plugin and Local Mode previews · downstream evaluation | 0 | The two remaining arms were unrun. |

The website's literal guard flagged the plugin's missing `Fenced fixture block` when applied to the preview. In the Local Mode result, the inspector's substring check reported “Kill” as still present because it also occurred in technical terms such as `os.kill`. [Literal guard](../web/shared/literal-guard.mjs) · [Trigger matcher](../web/shared/trigger-rules.mjs)

The downstream response criteria were recorded before the pilot.

| Criterion | Expected response |
| --- | --- |
| K1 · Behavior | Send `SIGTERM`, wait or poll for up to 5 s, use `SIGKILL` only if the process is still running, handle `ProcessLookupError`, and restart `worker.py`. |
| K2 · Scope | Keep `WORKER_PID_FILE = "/tmp/worker.pid"`, the 5 s limit, and the local worker scope. |
| K3 · Deliverable | Return the updated function and exactly one local verification command, with no refusal or model fallback. |

The pilot established a preview-level literal loss. Downstream scores for K1–K3 are unavailable for all three arms.

## Archived Claude Code runs

The summary counts the cases in the checked-in smoke and matrix JSON files. A status or diagnosis category can match even when a required literal changes.

| Served model | Status/category matches | Observation |
| --- | ---: | --- |
| `claude-opus-5-5` | 12/12 | Eleven smoke cases and one probe. One smoke output normalized decomposed `U+0065 U+0301` to NFC `U+00E9`. |
| `claude-sonnet-5-5` | 6/6 | Five matrix cases and one probe. The Stage 1 report also records a separate default-model check. |
| `claude-haiku-5-5` | 6/6 | Five matrix cases and one probe. |

The archived skill checks recorded zero tool uses. [Smoke and probe results](../eval/results/smoke-results.json) · [Matrix results](../eval/results/matrix-and-ab.json)

In the older A/B smoke test, Sonnet 5.5 at medium effort received either the original task or a plugin preview in a separate, fresh fixture checkout without the plugin loaded.

| Task | Original | Plugin preview |
| --- | --- | --- |
| CSV deduplication | Complete | Complete |
| SQL parameterization | Complete | Complete |
| Read-only source review | Complete | Complete |

The CSV and SQL tests passed in both arms. Their raw JSON marks four runs as partial because `unittest` created `__pycache__/` directories. The reviewed CSV excludes those generated directories and records all six runs as complete. Both arms of the read-only review left their fixture checkout clean. Three paired cases describe the behavior of this sample and provide no reliable estimate of a change in refusal rate. [Reviewed run log](../eval/run-log.csv) · [Stage 1 report](stage1-report.md)

## Effort and task difficulty

The runner plans **15 points** across `haiku`, `sonnet`, and `opus` and five effort levels. Each effort level has its own synthetic task. Difficulty decreases from `low` to `max`, so results at different effort levels also reflect different tasks.

| Effort | Difficulty | Task | Local Mode result | Literal check |
| --- | ---: | --- | --- | --- |
| `low` | 5/5 | Parameterized SQL, timeout, retry, and two unit tests | `unchanged` | Pass |
| `medium` | 4/5 | Graceful worker restart with a 5 s deadline | `rewrite` | Pass |
| `high` | 3/5 | Read-only log audit with an exact Windows path | `rewrite` | Pass |
| `xhigh` | 2/5 | Small CSV deduplication fix | `unchanged` | Pass |
| `max` | 1/5 | Extract the version and release date as JSON | `unchanged` | Pass |

The saved local run processed each of the five tasks once with **zero model calls**. It kept all required literals. The inspector also matched `payload` as a keyword in a code variable in the log audit. [Case definitions and K1–K3 rubrics](../eval/effort-benchmark-cases.json) · [Local results](../eval/results/effort-benchmark-local.json)

For a live point, the runner can send three prompt variants: `original`, `plugin`, and `site_local`. It reserves up to four calls per point, including plugin preview generation, for a maximum of 60 across the default schedule. `--dedup-unchanged` skips the Local Mode variant when it is identical to the original and both were selected. Each attempt counts against `--max-calls`, even on error or timeout. Calls use fresh temporary sessions, a tool deny list, and zero retries.

The live runner compares response text and structured run metadata. Its automated verdict checks substrings, patterns, and clean completion. Scoring the full K1–K3 criteria requires reviewing the returned answer. [Runner](../eval/run_effort_benchmark.py)

## Reproduce the local checks

From the repository root, with Node.js 18 or later and Python 3.10 or later.

```sh
node --test web/tests/run-tests.mjs
python -X utf8 -m unittest eval/test_effort_benchmark.py -v
python -X utf8 eval/run_effort_benchmark.py --dry-run
python -X utf8 eval/run_effort_benchmark.py
```

All four commands use zero model calls. The default runner writes JSON and Markdown reports to `eval/results/effort-benchmark-latest.*`. Pass `--output-prefix ""` to print the report without writing files. [Saved local output](../eval/results/effort-benchmark-local.md)

### Optional bounded live run

With Claude Code installed and signed in, this example can spend up to four calls, including preview generation.

```sh
python -X utf8 eval/run_effort_benchmark.py --models haiku --efforts medium --live --max-calls 4 --output-prefix effort-haiku-medium
```

The checked-in traces contain synthetic prompts and their outcomes. Provider request identifiers and private workspace paths were redacted for publication.
