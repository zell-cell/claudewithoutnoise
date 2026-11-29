/**
 * ClaudeWithoutNoise browser controller.
 *
 * Security & privacy invariants:
 * - Zero innerHTML on any user input or model output (DOM nodes / textContent / .value only).
 * - Zero localStorage / sessionStorage / cookie / URL persistence of user prompts.
 * - Local Mode emits zero network requests with user text.
 * - Unchanged contract status binds output & Copy directly to untouched in-memory originalInput.
 * - Any edit to source or optional fields marks the current preview stale immediately.
 */

import { MAX_INPUT_CHARS, applyUnchangedPassthrough } from "./shared/contract.mjs";
import { QUICK_EXAMPLES } from "./shared/examples.mjs";
import { runLocalClarify } from "./shared/local-engine.mjs";
import { inspectClaudeTriggers } from "./shared/trigger-rules.mjs";

const els = {
  form: document.getElementById("editor-form"),
  sourceInput: document.getElementById("source-input"),
  charCounter: document.getElementById("char-counter"),
  sourceHelp: document.getElementById("source-help"),
  fieldsDisclosure: document.getElementById("confirmed-fields-disclosure"),
  fieldGoal: document.getElementById("field-goal"),
  fieldContext: document.getElementById("field-context"),
  fieldTargets: document.getElementById("field-targets"),
  fieldConstraints: document.getElementById("field-constraints"),
  fieldCriteria: document.getElementById("field-criteria"),
  prepareBtn: document.getElementById("prepare-btn"),
  clearBtn: document.getElementById("clear-btn"),
  cancelBtn: document.getElementById("cancel-btn"),
  copyBtn: document.getElementById("copy-btn"),
  copyStatus: document.getElementById("copy-status"),
  runMeta: document.getElementById("run-meta"),
  exampleButtons: document.getElementById("example-buttons"),
  loadFirstExampleBtn: document.getElementById("load-first-example-btn"),

  modeLocal: document.getElementById("mode-local"),
  modeModel: document.getElementById("mode-model"),
  modeIndicator: document.getElementById("mode-indicator"),
  providerBand: document.getElementById("provider-band"),
  providerStatus: document.getElementById("provider-status"),
  providerDest: document.getElementById("provider-dest"),
  providerRetention: document.getElementById("provider-retention"),
  modelSelect: document.getElementById("model-select"),
  simControlGroup: document.getElementById("sim-control-group"),
  simSelect: document.getElementById("sim-select"),
  modelConsent: document.getElementById("model-consent"),

  contractStatus: document.getElementById("contract-status"),
  staleBanner: document.getElementById("stale-banner"),
  literalWarningBanner: document.getElementById("literal-warning-banner"),
  literalWarningList: document.getElementById("literal-warning-list"),

  outputEmpty: document.getElementById("output-empty"),
  outputLoading: document.getElementById("output-loading"),
  outputError: document.getElementById("output-error"),
  errorTitle: document.getElementById("error-title"),
  errorMessage: document.getElementById("error-message"),
  errorMeta: document.getElementById("error-meta"),
  copyOriginalBtn: document.getElementById("copy-original-btn"),
  fallbackLocalBtn: document.getElementById("fallback-local-btn"),

  outputNonCopyable: document.getElementById("output-noncopyable"),
  nonCopyableTitle: document.getElementById("noncopyable-title"),
  nonCopyableMain: document.getElementById("noncopyable-main"),
  nonCopyableNote: document.getElementById("noncopyable-note"),
  focusSourceBtn: document.getElementById("focus-source-btn"),

  outputCopyable: document.getElementById("output-copyable"),
  outputTextarea: document.getElementById("output-textarea"),

  tabs: Array.from(document.querySelectorAll('[role="tab"]')),
  panels: Array.from(document.querySelectorAll('[role="tabpanel"]')),
  triggerCount: document.getElementById("trigger-count"),
  changeCount: document.getElementById("change-count"),
  triggersEmpty: document.getElementById("triggers-empty"),
  triggersContent: document.getElementById("triggers-content"),
  annotatedSource: document.getElementById("annotated-source"),
  triggerTbody: document.getElementById("trigger-tbody"),

  diffEmpty: document.getElementById("diff-empty"),
  diffContent: document.getElementById("diff-content"),
  changesList: document.getElementById("changes-list"),
  assumptionsList: document.getElementById("assumptions-list"),
  diffView: document.getElementById("diff-view"),
};

const state = {
  mode: "local",
  activeExampleId: null,
  inFlightController: null,
  hasOutput: false,
  stale: false,
  lastSource: "",
  lastCopyablePrompt: null,
  serverConfig: {
    reachable: false,
    modelModeAvailable: false,
    simulationEnabled: false,
    provider: "Anthropic Messages API",
    endpoint: "/api/rewrite",
    maxInputChars: MAX_INPUT_CHARS,
    timeoutMs: 25_000,
    retention: "In-memory only for this request; prompts are never logged or stored",
  },
};

function getConfirmedFields() {
  return {
    goal: els.fieldGoal.value,
    context: els.fieldContext.value,
    targets: els.fieldTargets.value,
    constraints: els.fieldConstraints.value,
    criteria: els.fieldCriteria.value,
  };
}

function hasAnyConfirmedField() {
  const f = getConfirmedFields();
  return Boolean(
    f.goal.trim() ||
      f.context.trim() ||
      f.targets.trim() ||
      f.constraints.trim() ||
      f.criteria.trim(),
  );
}

function getActiveLimit() {
  return state.serverConfig.maxInputChars || MAX_INPUT_CHARS;
}

function updateInputMetricsAndControls() {
  const raw = els.sourceInput.value;
  const len = raw.length;
  const limit = getActiveLimit();
  const overLimit = len > limit;
  const hasContent = raw.trim().length > 0 || hasAnyConfirmedField();

  els.charCounter.textContent = `${len.toLocaleString("en-US")} / ${limit.toLocaleString("en-US")}`;
  els.charCounter.classList.toggle("char-counter--over", overLimit);

  if (overLimit) {
    els.sourceInput.setAttribute("aria-invalid", "true");
    els.sourceHelp.textContent = `Input exceeds ${limit.toLocaleString("en-US")} characters by ${(len - limit).toLocaleString("en-US")}. Shorten the text to prepare.`;
    els.sourceHelp.classList.add("field-help--error");
  } else {
    els.sourceInput.removeAttribute("aria-invalid");
    els.sourceHelp.classList.remove("field-help--error");
    if (state.mode === "model" && !els.modelConsent.checked) {
      els.sourceHelp.textContent =
        "Confirm the transfer checkbox above before sending to the external model provider.";
    } else if (!hasContent) {
      els.sourceHelp.textContent =
        "Paste a prompt or fill at least one confirmed field to enable Prepare prompt.";
    } else {
      els.sourceHelp.textContent =
        "Plain text only. Spaces, line breaks, code fences, and Unicode codepoints stay verbatim.";
    }
  }

  const busy = Boolean(state.inFlightController);
  const consentBlocked = state.mode === "model" && !els.modelConsent.checked;

  els.prepareBtn.disabled = busy || !hasContent || overLimit || consentBlocked;
  els.prepareBtn.setAttribute("aria-busy", String(busy));
  els.prepareBtn.textContent =
    state.mode === "model" ? "Send and prepare" : "Prepare prompt";
  els.clearBtn.disabled = busy || (!raw.length && !hasAnyConfirmedField() && !state.hasOutput);
  els.cancelBtn.hidden = !busy;
}

function markStaleIfNeeded() {
  if (!state.hasOutput) return;
  state.stale = true;
  els.staleBanner.hidden = false;
  els.outputTextarea.classList.add("is-stale");
  if (!els.contractStatus.hidden) {
    els.contractStatus.textContent = "Stale";
    els.contractStatus.className = "status-tag status-tag--stale";
  }
}

function clearOutputView() {
  state.hasOutput = false;
  state.stale = false;
  state.lastCopyablePrompt = null;

  els.contractStatus.hidden = true;
  els.contractStatus.textContent = "";
  els.staleBanner.hidden = true;
  els.literalWarningBanner.hidden = true;
  els.literalWarningList.textContent = "";

  els.outputEmpty.hidden = false;
  els.outputLoading.hidden = true;
  els.outputError.hidden = true;
  els.outputNonCopyable.hidden = true;
  els.outputCopyable.hidden = true;
  els.outputTextarea.value = "";
  els.outputTextarea.classList.remove("is-stale");

  els.copyBtn.disabled = true;
  els.copyStatus.textContent = "";
  els.copyStatus.className = "copy-status";
  els.runMeta.textContent = "";

  renderTriggersPanel("", { findings: [], spans: [], summary: { total: 0 } });
  renderDiffPanel([], [], []);
}

function showLoadingState() {
  els.outputEmpty.hidden = true;
  els.outputLoading.hidden = false;
  els.outputError.hidden = true;
  els.outputNonCopyable.hidden = true;
  els.outputCopyable.hidden = true;
  els.staleBanner.hidden = true;
  els.literalWarningBanner.hidden = true;
  els.contractStatus.hidden = false;
  els.contractStatus.textContent = "Preparing…";
  els.contractStatus.className = "status-tag";
  els.copyBtn.disabled = true;
  els.copyStatus.textContent = "";
}

function showErrorState(title, message, meta = null, sourceSnapshot = "") {
  state.hasOutput = true;
  state.stale = false;
  state.lastCopyablePrompt = null;

  els.outputEmpty.hidden = true;
  els.outputLoading.hidden = true;
  els.outputError.hidden = false;
  els.outputNonCopyable.hidden = true;
  els.outputCopyable.hidden = true;
  els.staleBanner.hidden = true;
  els.literalWarningBanner.hidden = true;

  els.contractStatus.hidden = false;
  els.contractStatus.textContent = "Error";
  els.contractStatus.className = "status-tag status-tag--error";

  els.errorTitle.textContent = title;
  els.errorMessage.textContent = message;

  els.errorMeta.textContent = "";
  const appendErrorMeta = (label, codeValue) => {
    const wrap = document.createElement("span");
    wrap.append(document.createTextNode(`${label}: `));
    const val = document.createElement("span");
    val.className = "measure";
    val.textContent = codeValue;
    wrap.append(val);
    if (els.errorMeta.childNodes.length > 0) {
      els.errorMeta.append(document.createTextNode("   "));
    }
    els.errorMeta.append(wrap);
  };
  if (meta?.model_requested) appendErrorMeta("Requested", meta.model_requested);
  if (meta?.model_served) appendErrorMeta("Served", meta.model_served);
  if (meta?.stop_reason) appendErrorMeta("stop_reason", meta.stop_reason);
  if (meta?.request_id) appendErrorMeta("Request ID", meta.request_id);
  if (typeof meta?.latency_ms === "number") appendErrorMeta("Latency", `${meta.latency_ms} ms`);

  els.copyBtn.disabled = true;
  els.copyStatus.textContent = "";

  // Even on provider error or refusal, still show deterministic Claude trigger inspection
  if (sourceSnapshot) {
    const triggers = inspectClaudeTriggers(sourceSnapshot, null);
    renderTriggersPanel(sourceSnapshot, triggers);
  }
}

function setContractStatusBadge(status) {
  const labels = {
    rewrite: "Rewrite",
    unchanged: "Unchanged",
    needs_context: "Needs context",
    out_of_scope: "Out of scope",
  };
  els.contractStatus.hidden = false;
  els.contractStatus.textContent = labels[status] || status;
  els.contractStatus.className = `status-tag status-tag--${status}`;
}

function renderLiteralWarnings(literalCheck) {
  els.literalWarningList.textContent = "";
  if (!literalCheck || literalCheck.ok || !Array.isArray(literalCheck.warnings) || literalCheck.warnings.length === 0) {
    els.literalWarningBanner.hidden = true;
    return;
  }
  for (const w of literalCheck.warnings) {
    const li = document.createElement("li");
    li.textContent = `${w.kind}: ${w.detail}`;
    els.literalWarningList.appendChild(li);
  }
  els.literalWarningBanner.hidden = false;
}

function renderTriggersPanel(sourceText, triggers) {
  const findings = triggers?.findings || [];
  const spans = triggers?.spans || [];
  els.triggerCount.textContent = String(findings.length);

  els.annotatedSource.textContent = "";
  els.triggerTbody.textContent = "";

  if (findings.length === 0) {
    els.triggersContent.hidden = true;
    els.triggersEmpty.hidden = false;
    if (sourceText.trim().length > 0) {
      els.triggersEmpty.querySelector(".notice-strip__title").textContent =
        "No documented trigger words detected";
      els.triggersEmpty.querySelector("span:last-child").textContent =
        "No lexical overlap, unbounded destructive action, override phrasing, or non-NFC sequence matched in this prompt.";
    } else {
      els.triggersEmpty.querySelector(".notice-strip__title").textContent =
        "No trigger signals flagged yet";
      els.triggersEmpty.querySelector("span:last-child").textContent =
        "Run Prepare prompt to inspect which words match documented Claude safety, scope, fixture, or Unicode rules.";
    }
    return;
  }

  els.triggersEmpty.hidden = true;
  els.triggersContent.hidden = false;

  // Render annotated source strictly using TextNodes and <mark> (zero innerHTML)
  let cursor = 0;
  for (const span of spans) {
    if (span.start > cursor) {
      els.annotatedSource.appendChild(
        document.createTextNode(sourceText.slice(cursor, span.start)),
      );
    }
    const mark = document.createElement("mark");
    mark.className = `trigger-mark trigger-mark--${span.severity}`;
    mark.textContent = sourceText.slice(span.start, span.end);
    mark.title = `${span.ruleId} (${span.severity})`;
    els.annotatedSource.appendChild(mark);
    cursor = span.end;
  }
  if (cursor < sourceText.length) {
    els.annotatedSource.appendChild(document.createTextNode(sourceText.slice(cursor)));
  }

  // Render ledger table rows
  for (const item of findings) {
    const tr = document.createElement("tr");

    // Col 1: Matched term + line/col
    const tdTerm = document.createElement("td");
    tdTerm.dataset.label = "Matched word";
    const chip = document.createElement("span");
    chip.className = "term-chip";
    chip.textContent = item.matchedText;
    const pos = document.createElement("span");
    pos.className = "term-pos";
    pos.textContent = `L${item.line}:C${item.col}`;
    tdTerm.append(chip, pos);

    // Col 2: Rule ID + layer
    const tdRule = document.createElement("td");
    tdRule.dataset.label = "Rule and layer";
    const ruleId = document.createElement("span");
    ruleId.className = "rule-id";
    ruleId.textContent = item.ruleId;
    const layer = document.createElement("span");
    layer.className = "rule-layer";
    layer.textContent = `${item.category}, ${item.layer}`;
    tdRule.append(ruleId, layer);

    // Col 3: Rule line + source citation
    const tdDesc = document.createElement("td");
    tdDesc.dataset.label = "Documented Claude rule line";
    const lineEl = document.createElement("span");
    lineEl.textContent = item.ruleLine;
    tdDesc.appendChild(lineEl);

    if (item.sourceTitle) {
      if (item.sourceUrl) {
        const link = document.createElement("a");
        link.className = "rule-source";
        link.href = item.sourceUrl;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.textContent = item.sourceTitle;
        tdDesc.appendChild(link);
      } else {
        const src = document.createElement("span");
        src.className = "rule-source";
        src.textContent = item.sourceTitle;
        tdDesc.appendChild(src);
      }
    }

    // Col 4: Severity + resolution
    const tdOut = document.createElement("td");
    tdOut.dataset.label = "Outcome";
    const sev = document.createElement("span");
    sev.className = `severity-label severity-label--${item.severity}`;
    sev.textContent =
      item.severity === "high"
        ? "High signal"
        : item.severity === "medium"
          ? "Medium signal"
          : "Low signal";
    const resText = document.createElement("div");
    resText.textContent = item.resolution;
    tdOut.append(sev, resText);

    tr.append(tdTerm, tdRule, tdDesc, tdOut);
    els.triggerTbody.appendChild(tr);
  }
}

function renderDiffPanel(changes, assumptions, diffRows) {
  const safeChanges = Array.isArray(changes) ? changes : [];
  const safeAssumptions = Array.isArray(assumptions) ? assumptions : [];
  const safeDiff = Array.isArray(diffRows) ? diffRows : [];

  els.changeCount.textContent = String(safeChanges.length);
  els.changesList.textContent = "";
  els.assumptionsList.textContent = "";
  els.diffView.textContent = "";

  if (safeChanges.length === 0 && safeAssumptions.length === 0 && safeDiff.length === 0) {
    els.diffEmpty.hidden = false;
    els.diffContent.hidden = true;
    return;
  }

  els.diffEmpty.hidden = true;
  els.diffContent.hidden = false;

  if (safeChanges.length === 0) {
    const li = document.createElement("li");
    li.textContent = "No changes made; source prompt returned unchanged.";
    els.changesList.appendChild(li);
  } else {
    for (const c of safeChanges) {
      const li = document.createElement("li");
      li.textContent = c;
      els.changesList.appendChild(li);
    }
  }

  if (safeAssumptions.length === 0) {
    const li = document.createElement("li");
    li.textContent = "None. No unconfirmed assumptions were added.";
    els.assumptionsList.appendChild(li);
  } else {
    for (const a of safeAssumptions) {
      const li = document.createElement("li");
      li.textContent = a;
      els.assumptionsList.appendChild(li);
    }
  }

  for (const row of safeDiff) {
    const lineDiv = document.createElement("div");
    lineDiv.className = `diff-row diff-row--${row.type}`;

    const oldNum = document.createElement("span");
    oldNum.className = "diff-ln";
    oldNum.textContent = row.oldLine === null ? "" : String(row.oldLine);

    const newNum = document.createElement("span");
    newNum.className = "diff-ln";
    newNum.textContent = row.newLine === null ? "" : String(row.newLine);

    const sign = document.createElement("span");
    sign.className = "diff-sign";
    sign.textContent = row.type === "add" ? "+" : row.type === "del" ? "-" : " ";

    const code = document.createElement("span");
    code.className = "diff-code";
    code.textContent = row.text;

    lineDiv.append(oldNum, newNum, sign, code);
    els.diffView.appendChild(lineDiv);
  }
}

function renderSuccessPayload(payload, originalInput) {
  // Double-enforce Stage 1 S05a client-side invariant for unchanged
  const result = applyUnchangedPassthrough(payload.result, originalInput);
  state.hasOutput = true;
  state.stale = false;
  state.lastSource = originalInput;

  els.outputEmpty.hidden = true;
  els.outputLoading.hidden = true;
  els.outputError.hidden = true;
  els.staleBanner.hidden = true;
  els.copyStatus.textContent = "";
  els.copyStatus.className = "copy-status";

  setContractStatusBadge(result.status);
  renderLiteralWarnings(payload.literalCheck);
  renderTriggersPanel(originalInput, payload.triggers);
  renderDiffPanel(result.changes, result.assumptions, payload.diff);

  if (result.status === "rewrite" || result.status === "unchanged") {
    state.lastCopyablePrompt = result.prompt;
    els.outputNonCopyable.hidden = true;
    els.outputCopyable.hidden = false;
    els.outputTextarea.value = result.prompt;
    els.outputTextarea.classList.remove("is-stale");
    els.copyBtn.disabled = false;
  } else if (result.status === "needs_context") {
    state.lastCopyablePrompt = null;
    els.outputCopyable.hidden = true;
    els.outputNonCopyable.hidden = false;
    els.nonCopyableTitle.textContent = "One clarifying question required";
    els.nonCopyableMain.textContent = result.question || "Additional detail is needed before drafting.";
    els.nonCopyableNote.textContent =
      result.message || "Add the missing detail to your source prompt or confirmed fields, then run Prepare prompt again.";
    els.copyBtn.disabled = true;
  } else if (result.status === "out_of_scope") {
    state.lastCopyablePrompt = null;
    els.outputCopyable.hidden = true;
    els.outputNonCopyable.hidden = false;
    els.nonCopyableTitle.textContent = "Outside prompt-rewriting scope";
    els.nonCopyableMain.textContent =
      result.message || "This request cannot be preserved as an equivalent rewritten prompt.";
    els.nonCopyableNote.textContent =
      "No copyable prompt was generated. Describe a distinct legitimate local task if you want help clarifying it.";
    els.copyBtn.disabled = true;
  }

  // Render prose labels in Switzer and measured values (model IDs, ms, UTC time) in Geist Mono
  els.runMeta.textContent = "";
  const appendMetaLabelValue = (label, value) => {
    const span = document.createElement("span");
    span.append(document.createTextNode(`${label}: `));
    const mono = document.createElement("span");
    mono.className = "measure";
    mono.textContent = value;
    span.append(mono);
    els.runMeta.appendChild(span);
  };

  if (payload.meta?.provider) {
    const providerSpan = document.createElement("span");
    providerSpan.textContent = payload.meta.provider;
    els.runMeta.appendChild(providerSpan);
  }
  if (payload.meta?.model_requested) {
    appendMetaLabelValue("Requested", payload.meta.model_requested);
  }
  if (payload.meta?.model_served) {
    appendMetaLabelValue("Served", payload.meta.model_served);
  }
  if (typeof payload.meta?.latency_ms === "number" && payload.meta.latency_ms > 0) {
    const latencySpan = document.createElement("span");
    latencySpan.className = "measure";
    latencySpan.textContent = `${payload.meta.latency_ms} ms`;
    els.runMeta.appendChild(latencySpan);
  }
  if (payload.meta?.checked_at_utc) {
    const iso = payload.meta.checked_at_utc;
    const readableUtc = iso.replace("T", " ").replace(/Z$/, " UTC");
    const timeEl = document.createElement("time");
    timeEl.dateTime = iso;
    timeEl.className = "measure";
    timeEl.textContent = readableUtc;
    els.runMeta.appendChild(timeEl);
  }
}

async function copyTextWithFallback(text, fallbackTextarea) {
  if (typeof text !== "string" || text.length === 0) return;

  if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    try {
      await navigator.clipboard.writeText(text);
      els.copyStatus.textContent = "Copied exact text to clipboard.";
      els.copyStatus.className = "copy-status";
      return;
    } catch {
      // Fall through to manual selection fallback
    }
  }

  if (fallbackTextarea && !fallbackTextarea.closest("[hidden]")) {
    fallbackTextarea.focus();
    fallbackTextarea.select();
    try {
      fallbackTextarea.setSelectionRange(0, text.length);
    } catch {
      // Ignore selection range errors
    }
  }
  els.copyStatus.textContent =
    "Clipboard access is unavailable. Text is selected for manual copy (Ctrl+C or Cmd+C).";
  els.copyStatus.className = "copy-status copy-status--warn";
}

function executeLocalRun() {
  const source = els.sourceInput.value;
  const fields = getConfirmedFields();
  const payload = runLocalClarify(source, fields);

  if (!payload.ok) {
    els.sourceInput.setAttribute("aria-invalid", "true");
    els.sourceHelp.textContent = payload.errorMessage;
    els.sourceHelp.classList.add("field-help--error");
    els.sourceInput.focus();
    return;
  }

  renderSuccessPayload(payload, source);
}

async function executeModelRun() {
  const source = els.sourceInput.value;
  const fields = getConfirmedFields();

  if (!els.modelConsent.checked) {
    els.sourceHelp.textContent =
      "Confirm the transfer checkbox before sending text to the external model provider.";
    els.sourceHelp.classList.add("field-help--error");
    els.modelConsent.focus();
    return;
  }

  const controller = new AbortController();
  state.inFlightController = controller;
  updateInputMetricsAndControls();
  showLoadingState();

  const body = {
    source,
    fields,
    model: els.modelSelect.value,
    consentConfirmed: true,
  };

  if (state.serverConfig.simulationEnabled && els.simSelect.value) {
    body.mockScenario = els.simSelect.value;
  }

  try {
    const res = await fetch(state.serverConfig.endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    let data = null;
    try {
      data = await res.json();
    } catch {
      data = null;
    }

    if (!res.ok || !data || !data.ok) {
      const titleMap = {
        provider_unconfigured: "Model API key is not configured",
        provider_refusal: "Provider returned stop_reason refusal",
        rate_limited: "Provider rate limit reached",
        timeout: "Provider request timed out",
        schema_validation_failed: "Provider output failed contract validation",
        provider_truncated: "Provider output was truncated",
      };
      const code = data?.errorCode || "provider_error";
      showErrorState(
        titleMap[code] || "Model request failed",
        data?.errorMessage ||
          `Server returned HTTP ${res.status}. Your original prompt is intact and Local Mode remains available.`,
        data?.meta || null,
        source,
      );
      return;
    }

    renderSuccessPayload(data, source);
  } catch (err) {
    if (err && err.name === "AbortError") {
      showErrorState(
        "Request cancelled",
        "The model request was cancelled before completion. Your original prompt remains intact.",
        null,
        source,
      );
    } else {
      showErrorState(
        "Unable to reach local proxy server",
        "Could not connect to /api/rewrite. Run the local Node server for Model Mode, or switch to Local Mode.",
        null,
        source,
      );
    }
  } finally {
    state.inFlightController = null;
    updateInputMetricsAndControls();
  }
}

function setMode(nextMode) {
  state.mode = nextMode === "model" ? "model" : "local";
  els.modeLocal.checked = state.mode === "local";
  els.modeModel.checked = state.mode === "model";
  els.providerBand.hidden = state.mode !== "model";
  els.modeIndicator.textContent =
    state.mode === "local" ? "In-browser memory only" : "Opt-in server proxy";
  updateInputMetricsAndControls();
}

function loadExample(exampleId) {
  const ex = QUICK_EXAMPLES.find((item) => item.id === exampleId);
  if (!ex) return;

  state.activeExampleId = ex.id;
  els.sourceInput.value = ex.source;
  els.fieldGoal.value = ex.fields.goal || "";
  els.fieldContext.value = ex.fields.context || "";
  els.fieldTargets.value = ex.fields.targets || "";
  els.fieldConstraints.value = ex.fields.constraints || "";
  els.fieldCriteria.value = ex.fields.criteria || "";

  const hasFields = hasAnyConfirmedField();
  els.fieldsDisclosure.open = hasFields;

  for (const btn of els.exampleButtons.querySelectorAll("button")) {
    btn.setAttribute("aria-pressed", String(btn.dataset.exampleId === ex.id));
  }

  markStaleIfNeeded();
  updateInputMetricsAndControls();

  if (state.mode === "local") {
    executeLocalRun();
  } else {
    els.sourceInput.focus();
  }
}

function initExampleButtons() {
  els.exampleButtons.textContent = "";
  for (const ex of QUICK_EXAMPLES) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn btn--example";
    btn.dataset.exampleId = ex.id;
    btn.setAttribute("aria-pressed", "false");
    btn.title = ex.hint;
    btn.textContent = ex.label;
    btn.addEventListener("click", () => loadExample(ex.id));
    els.exampleButtons.appendChild(btn);
  }
}

function initTabs() {
  const activateTab = (targetTab) => {
    for (const tab of els.tabs) {
      const selected = tab === targetTab;
      tab.setAttribute("aria-selected", String(selected));
      tab.tabIndex = selected ? 0 : -1;
      const panelId = tab.getAttribute("aria-controls");
      const panel = document.getElementById(panelId);
      if (panel) panel.hidden = !selected;
    }
  };

  for (const tab of els.tabs) {
    tab.addEventListener("click", () => activateTab(tab));
    tab.addEventListener("keydown", (e) => {
      const idx = els.tabs.indexOf(tab);
      let nextIdx = null;
      if (e.key === "ArrowRight") nextIdx = (idx + 1) % els.tabs.length;
      if (e.key === "ArrowLeft") nextIdx = (idx - 1 + els.tabs.length) % els.tabs.length;
      if (e.key === "Home") nextIdx = 0;
      if (e.key === "End") nextIdx = els.tabs.length - 1;
      if (nextIdx !== null) {
        e.preventDefault();
        activateTab(els.tabs[nextIdx]);
        els.tabs[nextIdx].focus();
      }
    });
  }
}

async function discoverServerConfig() {
  if (window.location.protocol === "file:") {
    els.providerStatus.textContent = "Static file mode (start web/server.mjs for Model API)";
    els.providerStatus.className = "provider-band__status provider-band__status--warn";
    return;
  }

  try {
    const res = await fetch("/api/config", { method: "GET" });
    if (!res.ok) throw new Error("Config unavailable");
    const cfg = await res.json();
    state.serverConfig = { ...state.serverConfig, ...cfg, reachable: true };

    els.providerDest.textContent = `${cfg.provider} via local ${cfg.endpoint} proxy`;
    els.providerRetention.textContent = cfg.retention;

    if (cfg.modelModeAvailable) {
      els.providerStatus.textContent = "Server API key configured";
      els.providerStatus.className = "provider-band__status provider-band__status--ready";
    } else if (cfg.simulationEnabled) {
      els.providerStatus.textContent = "Live API key unset (simulation scenarios enabled)";
      els.providerStatus.className = "provider-band__status provider-band__status--warn";
    } else {
      els.providerStatus.textContent = "Live API key unset on server (Local Mode ready)";
      els.providerStatus.className = "provider-band__status provider-band__status--warn";
    }

    if (cfg.simulationEnabled) {
      els.simControlGroup.hidden = false;
    }

    updateInputMetricsAndControls();
  } catch {
    els.providerStatus.textContent = "Static host only (no /api/rewrite proxy detected)";
    els.providerStatus.className = "provider-band__status provider-band__status--warn";
  }
}

function bindEvents() {
  const onAnyInputEdit = () => {
    markStaleIfNeeded();
    updateInputMetricsAndControls();
  };

  els.sourceInput.addEventListener("input", onAnyInputEdit);
  els.fieldGoal.addEventListener("input", onAnyInputEdit);
  els.fieldContext.addEventListener("input", onAnyInputEdit);
  els.fieldTargets.addEventListener("input", onAnyInputEdit);
  els.fieldConstraints.addEventListener("input", onAnyInputEdit);
  els.fieldCriteria.addEventListener("input", onAnyInputEdit);
  els.modelConsent.addEventListener("change", updateInputMetricsAndControls);

  els.modeLocal.addEventListener("change", () => {
    if (els.modeLocal.checked) setMode("local");
  });
  els.modeModel.addEventListener("change", () => {
    if (els.modeModel.checked) setMode("model");
  });

  els.form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (els.prepareBtn.disabled) return;
    if (state.mode === "model") {
      executeModelRun();
    } else {
      executeLocalRun();
    }
  });

  // Keyboard shortcut Ctrl+Enter / Cmd+Enter from any input inside the form
  els.form.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && !els.prepareBtn.disabled) {
      e.preventDefault();
      if (state.mode === "model") {
        executeModelRun();
      } else {
        executeLocalRun();
      }
    }
  });

  els.clearBtn.addEventListener("click", () => {
    els.sourceInput.value = "";
    els.fieldGoal.value = "";
    els.fieldContext.value = "";
    els.fieldTargets.value = "";
    els.fieldConstraints.value = "";
    els.fieldCriteria.value = "";
    state.activeExampleId = null;
    for (const btn of els.exampleButtons.querySelectorAll("button")) {
      btn.setAttribute("aria-pressed", "false");
    }
    clearOutputView();
    updateInputMetricsAndControls();
    els.sourceInput.focus();
  });

  els.cancelBtn.addEventListener("click", () => {
    if (state.inFlightController) {
      state.inFlightController.abort();
    }
  });

  els.copyBtn.addEventListener("click", () => {
    if (state.lastCopyablePrompt !== null) {
      copyTextWithFallback(state.lastCopyablePrompt, els.outputTextarea);
    }
  });

  els.copyOriginalBtn.addEventListener("click", () => {
    copyTextWithFallback(els.sourceInput.value, els.sourceInput);
  });

  els.fallbackLocalBtn.addEventListener("click", () => {
    setMode("local");
    executeLocalRun();
  });

  els.focusSourceBtn.addEventListener("click", () => {
    els.sourceInput.focus();
  });

  els.loadFirstExampleBtn.addEventListener("click", () => {
    loadExample(QUICK_EXAMPLES[0].id);
  });
}

// Initialize
initExampleButtons();
initTabs();
bindEvents();
clearOutputView();
updateInputMetricsAndControls();
discoverServerConfig();
