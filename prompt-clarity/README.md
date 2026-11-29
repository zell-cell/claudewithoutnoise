# Prompt Clarity

<img src=".claude-plugin/icon.png" alt="Prompt Clarity mark" width="72" height="72" align="right">

Two manual commands for Claude Code. Use `clarify` to prepare a task for a later turn and `diagnose` to triage an unexpected CLI outcome using the evidence you supply.

## Load the plugin

Install and sign in to Claude Code, then run the following commands from this checkout. Verified with CLI `2.1.310` on Windows.

```sh
claude plugin validate --strict ./prompt-clarity
claude --plugin-dir ./prompt-clarity
```

In Windows PowerShell, `claude.cmd` works if execution policy blocks the `claude.ps1` shim.

```powershell
claude.cmd plugin validate --strict ./prompt-clarity
claude.cmd --plugin-dir ./prompt-clarity
```

Run the commands below inside the loaded session. Use `/reload-plugins` after editing a skill in the checkout. [Claude Code plugin development guide](https://code.claude.com/docs/en/plugins/create)

## Commands

### Clarify a task

```text
/prompt-clarity:clarify Fix duplicate CSV rows in src/export_csv.py when an item has two tags. Keep the column order unchanged and run the existing export tests.
```

The skill prepares a Markdown preview for a future turn. It aims to preserve the task language, output language, read-only or edit scope, file paths, identifiers, code blocks, and explicit exclusions. Review the result before sending it as a separate message.

| Status | Output |
| --- | --- |
| `rewrite` | A copyable preview and one to three substantive changes |
| `unchanged` | A preview of the original input |
| `needs_context` | One question about a missing detail or contradiction |
| `out_of_scope` | A brief boundary explanation |

Only `rewrite` and `unchanged` include a copyable prompt. Exact text is part of the contract, but live traces recorded two failure modes: Opus normalized a decomposed Unicode sequence in an `unchanged` preview, and Haiku omitted an inline Python block in a `rewrite` preview. For tasks that depend on exact characters or embedded code, compare the preview with the source before using it. [Four-state contract](../handoff/rewrite-result.schema.json) · [Benchmark findings](../docs/benchmarks.md)

### Diagnose an unexpected outcome

```text
/prompt-clarity:diagnose Claude Code stopped mid-response while writing a Markdown summary. The terminal showed no error code.
```

The skill uses the supplied error, logs, or observations. It returns a category, a confidence level, the supporting evidence, missing signals, one next check, and a redacted draft for you to review.

| Category | Evidence it describes |
| --- | --- |
| `text_refusal` | A decline in the model's text response |
| `server_classifier` | An explicit provider refusal signal, such as `stop_reason: "refusal"` |
| `model_switch` | A notification or response field showing a different served model |
| `tool_permission` | A tool block, permission denial, or restricted mode |
| `limit_interruption` | A generation, context, rate, or session limit |
| `environment_error` | A runtime, authentication, network, or filesystem error |
| `patch_mismatch` | A returned patch that violates the stated task constraints |
| `unknown` | Insufficient evidence to distinguish a category |

Include observed values for CLI version, model requested, model served, effort, and stop reason when available. With a sparse report like the example above, expect `unknown` with low confidence and one check to narrow down the cause. The resulting draft stays in Claude Code for manual review.

## Invocation and scope

Both skills declare `disable-model-invocation: true` for manual invocation. They instruct the model to prepare a response from the supplied text and list disallowed tools for that turn. They install no hooks or MCP servers. Keep normal Claude Code permissions in place in subsequent turns. [Claude Code skill frontmatter](https://code.claude.com/docs/en/skills)

The CLI applies its own session and data settings. Using a signed-in Claude Code session is independent of the optional API key in the [browser editor](../web/README.md).

## Validate a checkout

```sh
claude plugin validate --strict --json ./prompt-clarity
claude plugin validate --strict --json ./prompt-clarity/skills
claude plugin validate --strict --profile directory --json ./prompt-clarity
```

The manifest includes a 512 × 512 PNG for the plugin listing. Claude Code's terminal uses the plugin name and commands when it loads the plugin. The icon is also used on the project website. [Icon field reference](https://code.claude.com/docs/en/plugins/manifest-reference#directory-listing-metadata)

The saved smoke and matrix runs used Claude Code print mode and recorded zero tools on the skill turns. Use the checkouts in the [benchmark report](../docs/benchmarks.md#archived-claude-code-runs) for the observed statuses and known limitations. Interactive multiline paste and reloading were outside that recorded suite.

| Path | Contents |
| --- | --- |
| [`.claude-plugin/plugin.json`](.claude-plugin/plugin.json) | Plugin name, version, and listing icon |
| [`skills/clarify/SKILL.md`](skills/clarify/SKILL.md) | Clarification instructions and output layouts |
| [`skills/diagnose/SKILL.md`](skills/diagnose/SKILL.md) | Diagnostic categories and confidence rules |

[Project overview](../README.md) · [Benchmarks](../docs/benchmarks.md)
