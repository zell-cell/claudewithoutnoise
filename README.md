# ClaudeWithoutNoise

![Prompt Clarity. Prompt editing and diagnostics for Claude Code.](docs/images/cover.png)

Edit a coding prompt before sending it to Claude. The browser editor shows the source, a copyable preview, and a line-by-line diff. The Prompt Clarity plugin brings prompt editing and diagnostic triage into Claude Code.

[Quick start](#quick-start) · [Website guide](web/README.md) · [Plugin guide](prompt-clarity/README.md) · [Benchmarks](docs/benchmarks.md)

| Where | What you can do | Model access |
| --- | --- | --- |
| Website · Local Mode | Assemble confirmed details, review changes, and check paths, code blocks, numbers, and Unicode sequences | Runs in the browser |
| Website · Model API | Request a model-backed rewrite and inspect the same preview and checks | Anthropic API key on the local server |
| Claude Code · Prompt Clarity | Preview a clearer task or triage an unexpected CLI outcome | Uses the model in your Claude Code session |

## Quick start

```sh
git clone https://github.com/zell-cell/claudewithoutnoise.git
cd claudewithoutnoise
```

### Website

Install Node.js 18 or later and run the server from the repository root.

```sh
node web/server.mjs
```

Open [`http://127.0.0.1:4173`](http://127.0.0.1:4173). Paste a prompt or choose **Process restart** to load a working example. Select **Prepare prompt**, open **Changes and diff**, and copy the result when it matches your intent. Use **Confirmed fields** to supply the exact goal, target files, constraints, or completion criteria.

Local Mode is selected by default and prepares text in browser memory. The optional Model API sends the source and confirmed fields through the local server after you approve the transfer. Configuration, examples, and error handling are covered in the [website guide](web/README.md).

### Claude Code plugin

Install and sign in to Claude Code. The plugin was verified with CLI `2.1.310` and can be loaded from this checkout.

```sh
claude --plugin-dir ./prompt-clarity
```

Run either command inside that session.

```text
/prompt-clarity:clarify Fix duplicate CSV rows in src/export_csv.py. Keep column order unchanged and run the existing export tests.
/prompt-clarity:diagnose Claude Code stopped mid-response. The terminal showed no error code.
```

`clarify` returns a preview to review and send in a separate turn. `diagnose` classifies the observed symptom, identifies missing evidence, and drafts a redacted note for review. See the [plugin guide](prompt-clarity/README.md) for the response formats and Windows commands.

## Rewrite results

The editor and the `clarify` skill use the same four states. The website validates the [v1.0.0 JSON contract](handoff/rewrite-result.schema.json), and the plugin renders the equivalent statuses as Markdown.

| Status | Result |
| --- | --- |
| `rewrite` | A preview and a short list of substantive changes |
| `unchanged` | The original prompt, copied from the source in the website |
| `needs_context` | One question about missing information and an empty preview |
| `out_of_scope` | A short boundary explanation and an empty preview |

## Benchmarks

| Check | Observed result |
| --- | --- |
| Website tests, including simulated API responses | 15 passed |
| Effort benchmark runner tests | 5 passed |
| Local effort cases | 5 of 5 passed the literal checks. Three returned unchanged and two returned rewrites. |
| Saved Sonnet A/B runs | Original 3/3 and plugin preview 3/3 completed after review of test-generated cache files |
| Haiku worker-restart pilot | 2 of 5 budgeted calls used. The plugin preview lost the inline code. The original-prompt arm timed out after 90 seconds. |

The [benchmark report](docs/benchmarks.md) includes the individual cases, the archived traces, the criteria for the pilot, and commands to reproduce the local runs. The site's Model API has simulated and wire-format coverage. A live API run and a complete three-way comparison are still pending.

## Development

The website uses HTML, CSS, and JavaScript modules with a Node.js HTTP server. It runs directly from the checkout. Python 3.10 or later is needed for the benchmark runner.

```sh
node --test web/tests/run-tests.mjs
python -X utf8 -m unittest eval/test_effort_benchmark.py -v
claude plugin validate --strict ./prompt-clarity
```

| Directory | Contents |
| --- | --- |
| [`web/`](web/) | Browser editor, local rewrite rules, HTTP server, and website tests |
| [`prompt-clarity/`](prompt-clarity/) | Claude Code manifest and the two skill definitions |
| [`handoff/`](handoff/) | Shared response schema and model rewrite instructions |
| [`eval/`](eval/) | Synthetic fixtures, runners, and recorded results |
| [`docs/`](docs/) | Benchmark methodology and verification reports |

## Report a problem

Include a small synthetic example, the surface you used, and the expected and actual result. For CLI issues, include the Claude Code version and the requested and served model when available. For website issues, include the mode and whether the status, diff, or copy action was affected. [GitHub Issues](https://github.com/zell-cell/claudewithoutnoise/issues)
