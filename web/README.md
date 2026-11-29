# ClaudeWithoutNoise website

Prepare a prompt in the browser, inspect the changes, and copy the result to Claude. The editor shows the source and preview side by side and keeps the active draft in memory.

![Local Mode showing the source and prepared worker-restart prompt side by side](../docs/images/editor.png)

## Start the editor

Run the following command from the repository root with Node.js 18 or later. The server uses built-in Node modules.

```sh
node web/server.mjs
```

Open [`http://127.0.0.1:4173`](http://127.0.0.1:4173). **Local** is the default mode.

1. Paste your task into **Source prompt**, or select one of the examples to see an existing result.
2. Expand **Confirmed fields** to supply a goal, context, targets, constraints, or done criteria. The editor uses the values you enter when it assembles the preview.
3. Select **Prepare prompt** or press **Ctrl+Enter** (**Cmd+Enter** on macOS).
4. Open **Changes and diff** to inspect the wording and check any literal warnings above the preview. Select **Copy** when the preview represents your request.

**Process restart** demonstrates editing prose around a protected identifier. **Read-only log audit** shows how the inspector highlights security-related terms even when a prompt already specifies a local review. **Ambiguous cleanup** shows a question in place of a copyable preview.

![The Changes and diff panel showing one changed line and two preserved lines](../docs/images/diff.png)

Editing the source or fields marks the previous result **Stale**. Prepare again to update the preview and its checks. If browser clipboard access is unavailable, the editor selects the text for manual copying. The Windows clipboard can convert line breaks from LF to CRLF.

## Local Mode

Local Mode applies deterministic rules in page memory. It structures confirmed fields, can ask for missing cleanup details, and handles a small set of wording patterns. With no applicable rule or confirmed fields, it returns the source as `unchanged`. General requests for clarification can require the plugin or Model API.

The inspector highlights text spans, their rule identifiers, and related sources. These are lexical matches and context clues. For example, it can match a word inside a code identifier. The line diff and literal checks help identify changes to inline code, fenced blocks, paths, quantities, spacing, and Unicode combining sequences. Use the diff to check whether the revised wording still asks for the same deliverable. [Benchmarks and known findings](../docs/benchmarks.md#prompt-preview-cases)

The page can request styles and fonts and query the local `GET /api/config` endpoint. Local prompt text stays in browser memory, with no prompt-body request, browser storage, or URL persistence. The **Data and privacy** tab describes the processing mode.

## Model API

Model API mode sends the source and confirmed fields through the Node server to the Anthropic Messages API after explicit confirmation. It uses a server-side Anthropic API key. The browser receives configuration and results, and the proxy logs request metadata such as status and duration. Anthropic's policies govern retention at the external endpoint. [Anthropic API data retention](https://platform.claude.com/docs/en/manage-claude/api-and-data-retention)

To enable it, set `ANTHROPIC_API_KEY` in the shell that launches the server.

```powershell
$env:ANTHROPIC_API_KEY = '<your Anthropic API key>'
node web/server.mjs
```

Open the editor, select **Model API**, choose a model, and review the transfer disclosure. Check the confirmation box and select **Send and prepare**. The output metadata shows the requested and served models when they are available.

| Server setting | Default | Purpose |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | Address on which the local server listens |
| `PORT` | `4173` | HTTP port |
| `ANTHROPIC_API_KEY` | Unset | Credentials for live model requests |
| `REWRITE_TIMEOUT_MS` | `25000` | Upstream model request timeout in milliseconds |
| `ENABLE_MOCK_PROVIDER` | Unset | Set to `1` to expose simulated responses in the editor |

The editor and proxy limit the source to 24,000 JavaScript string characters. The Model API proxy limits each confirmed field to 4,000 and the request body to 128 KiB.

### Simulate API responses

```powershell
$env:ENABLE_MOCK_PROVIDER = '1'
node web/server.mjs
```

Select **Model API** and choose a simulated provider scenario before confirming and submitting. The simulations cover a normal rewrite, Unicode drift on `unchanged`, refusal, invalid schema, truncation, rate limit, and timeout. Simulated scenarios run in the local proxy with zero model calls.

### HTTP endpoints

| Endpoint | Purpose |
| --- | --- |
| `GET /api/config` | Returns model and simulation availability, the allowlist of model IDs, limits, and timeout. |
| `POST /api/rewrite` | Accepts JSON with `source`, optional `fields`, `model`, and `consentConfirmed: true`. Returns a validated result, literal checks, rule matches, a diff, and run metadata. |

The five field keys are `goal`, `context`, `targets`, `constraints`, and `criteria`. The browser also sends `mockScenario` when a simulation is selected. The server checks the provider's stop reason before parsing structured output. For `unchanged`, it replaces the echoed prompt with the original and the browser again uses the original when rendering and copying. [Rewrite contract](../handoff/rewrite-result.schema.json) · [Anthropic Structured Outputs](https://platform.claude.com/docs/en/build-with-claude/structured-outputs)

| HTTP status | Error | What happened |
| --- | --- | --- |
| 400 | `consent_required` | The request omitted explicit transfer confirmation. |
| 422 | `provider_refusal` | The provider returned a refusal stop reason. |
| 429 | `rate_limited` | The provider rate-limited the request. |
| 502 | `provider_truncated` or `schema_validation_failed` | The response ended early or failed the JSON contract. |
| 503 | `provider_unconfigured` | The live model request needs a server API key. |
| 504 | `timeout` | The upstream request exceeded the configured deadline. |

When a request fails, the source stays available. The UI offers **Copy original** or **Run in Local Mode**. The proxy's behavior has been verified against simulated responses and a stubbed request. Live Anthropic API verification is pending. [Verification report](../docs/stage2-report.md)

## Code and tests

| File | Responsibility |
| --- | --- |
| [`index.html`](index.html), [`app.js`](app.js), [`styles/`](styles/) | Editor state, examples, rendering, keyboard controls, and clipboard |
| [`shared/local-engine.mjs`](shared/local-engine.mjs) | Rules and confirmed-field assembly for Local Mode |
| [`shared/contract.mjs`](shared/contract.mjs) | Response validation and exact-source passthrough |
| [`shared/literal-guard.mjs`](shared/literal-guard.mjs), [`shared/trigger-rules.mjs`](shared/trigger-rules.mjs), [`shared/diff.mjs`](shared/diff.mjs) | Preview checks and inspection data |
| [`server.mjs`](server.mjs) | Static files, local configuration, and the optional API proxy |

```sh
node --test web/tests/run-tests.mjs
```

[Project overview](../README.md) · [Benchmarks](../docs/benchmarks.md)
