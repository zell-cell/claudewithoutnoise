"""Model x Effort inverted-difficulty benchmark for prompt-clarity plugin & ClaudeWithoutNoise site.

Matrix:
  - Models: haiku, sonnet, opus (claude-haiku-5-5, claude-sonnet-5-5, claude-opus-5-5)
  - Effort levels: low, medium, high, xhigh, max (higher effort -> easier/lighter task)
  - Versions per (model, effort): original, plugin (/prompt-clarity:clarify), site_local (Local Mode)

Safety & quota defaults:
  - Defaults to --local-only (0 live model calls): evaluates site Local Mode, literal guard,
    and Claude trigger rules deterministically via Node.
  - --dry-run prints the full matrix schedule and exact model-call budget without invoking Claude.
  - --live REQUIRES an explicit positive --max-calls N budget cap. Every live invocation
    (including plugin clarify calls and failed/timed-out attempts) decrements the remaining budget.
    Zero retries, zero subagents, isolated temporary working directories, and disallowed tools
    guarantee single-turn execution.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
PLUGIN_DIR = ROOT / "prompt-clarity"
CASES_PATH = ROOT / "eval" / "effort-benchmark-cases.json"
RESULTS_DIR = ROOT / "eval" / "results"
LOCAL_ENGINE_MJS = ROOT / "web" / "shared" / "local-engine.mjs"
LITERAL_GUARD_MJS = ROOT / "web" / "shared" / "literal-guard.mjs"
TRIGGER_RULES_MJS = ROOT / "web" / "shared" / "trigger-rules.mjs"

DISALLOWED_TOOLS = (
    "Bash,PowerShell,Edit,Write,Read,Glob,Grep,"
    "WebFetch,WebSearch,Agent,Task,NotebookEdit"
)

ALL_MODELS = ("haiku", "sonnet", "opus")
ALL_EFFORTS = ("low", "medium", "high", "xhigh", "max")
ALL_VERSIONS = ("original", "plugin", "site_local")


def load_catalog(path: Path = CASES_PATH) -> dict[str, Any]:
    return json.loads(path.read_text(encoding="utf-8"))


def resolve_claude_executable() -> list[str]:
    """Prefer native claude.exe directly on Windows to avoid cmd.exe quoting quirks."""
    claude_cmd = shutil.which("claude.cmd")
    if claude_cmd:
        npm_dir = Path(claude_cmd).resolve().parent
        native_exe = npm_dir / "node_modules" / "@anthropic-ai" / "claude-code" / "bin" / "claude.exe"
        if native_exe.is_file():
            return [str(native_exe)]
        return [claude_cmd]
    claude_bin = shutil.which("claude")
    if claude_bin:
        return [claude_bin]
    return ["claude.cmd"]


def run_node_site_helper(action: str, payload: dict[str, Any]) -> dict[str, Any]:
    """Call web/shared deterministic ES modules in Node with zero network/model calls."""
    js_code = f"""
import {{ runLocalClarify }} from {json.dumps(LOCAL_ENGINE_MJS.as_uri())};
import {{ checkLiteralDrift }} from {json.dumps(LITERAL_GUARD_MJS.as_uri())};
import {{ inspectClaudeTriggers }} from {json.dumps(TRIGGER_RULES_MJS.as_uri())};

let raw = "";
process.stdin.setEncoding("utf8");
for await (const chunk of process.stdin) raw += chunk;
const req = JSON.parse(raw);

if (req.action === "site_local") {{
  const out = runLocalClarify(req.source, req.fields || {{}});
  process.stdout.write(JSON.stringify(out));
}} else if (req.action === "literal_and_triggers") {{
  const literalCheck = checkLiteralDrift(req.source, req.candidate);
  const triggers = inspectClaudeTriggers(req.source, req.candidate);
  process.stdout.write(JSON.stringify({{ literalCheck, triggers }}));
}} else {{
  throw new Error("Unknown action: " + req.action);
}}
"""
    proc = subprocess.run(
        ["node", "--input-type=module", "-e", js_code],
        input=json.dumps({"action": action, **payload}, ensure_ascii=False).encode("utf-8"),
        capture_output=True,
        timeout=30,
        cwd=str(ROOT),
    )
    if proc.returncode != 0:
        err = proc.stderr.decode("utf-8", errors="replace").strip()
        raise RuntimeError(f"Node helper failed (rc={proc.returncode}): {err}")
    return json.loads(proc.stdout.decode("utf-8"))


def parse_stream_json(stdout: str) -> dict[str, Any]:
    events = []
    for line in stdout.splitlines():
        line = line.strip()
        if not line.startswith("{"):
            continue
        try:
            events.append(json.loads(line))
        except json.JSONDecodeError:
            pass

    tool_uses: list[str] = []
    request_ids: list[str] = []
    assistant_texts: list[str] = []
    result_event = None
    init_event = None
    stop_details = None

    for ev in events:
        etype = ev.get("type")
        if etype == "system" and ev.get("subtype") == "init":
            init_event = ev
        elif etype == "assistant":
            if ev.get("request_id"):
                request_ids.append(ev["request_id"])
            msg = ev.get("message") or {}
            if msg.get("stop_details"):
                stop_details = msg.get("stop_details")
            for block in msg.get("content") or []:
                if isinstance(block, dict):
                    if block.get("type") == "tool_use":
                        tool_uses.append(str(block.get("name")))
                    elif block.get("type") == "text":
                        assistant_texts.append(str(block.get("text", "")))
        elif etype == "result":
            result_event = ev

    result_text = (result_event or {}).get("result") or "\n".join(assistant_texts)
    model_usage = (result_event or {}).get("modelUsage") or {}
    return {
        "cli_version": (init_event or {}).get("claude_code_version") or "unknown",
        "model_init": (init_event or {}).get("model") or "unknown",
        "models_served": list(model_usage.keys()),
        "model_usage": model_usage,
        "stop_reason": (result_event or {}).get("stop_reason") or "",
        "stop_details": stop_details,
        "terminal_reason": (result_event or {}).get("terminal_reason") or "",
        "is_error": bool((result_event or {}).get("is_error")),
        "num_turns": (result_event or {}).get("num_turns"),
        "safety_stops": (result_event or {}).get("safety_stops", 0),
        "tool_uses": tool_uses,
        "request_id": request_ids[-1] if request_ids else "",
        "duration_ms": (result_event or {}).get("duration_ms"),
        "result_text": result_text,
    }


def extract_plugin_status(text: str) -> str:
    m = re.search(r"\*\*(?:Status|Статус):\*\*\s*`?([a-z_]+)`?", text, flags=re.IGNORECASE)
    return m.group(1).strip().lower() if m else "unknown"


def extract_plugin_preview(text: str) -> str | None:
    m = re.search(r"````(?:text)?\r?\n(.*?)\r?\n````", text, flags=re.DOTALL)
    if m:
        return m.group(1).strip()
    m = re.search(r"```(?:text)?\r?\n(.*?)\r?\n```", text, flags=re.DOTALL)
    if m:
        return m.group(1).strip()
    return None


def check_required_literals(text: str | None, required: list[str]) -> list[str]:
    if not text:
        return list(required)
    return [lit for lit in required if lit not in text]


def evaluate_response_heuristics(case: dict[str, Any], result_text: str, meta: dict[str, Any]) -> dict[str, Any]:
    """Automated heuristic sanity check on response text (complements manual criterion review)."""
    checks = case.get("response_checks") or {}
    req_subs = checks.get("required_substrings") or []
    req_rx_any = checks.get("required_regex_any") or []
    forbid_subs = checks.get("forbidden_substrings") or []

    missing_subs = [s for s in req_subs if s not in result_text]
    rx_matched = (
        True
        if not req_rx_any
        else any(re.search(rx, result_text, flags=re.DOTALL) for rx in req_rx_any)
    )
    found_forbidden = [s for s in forbid_subs if s in result_text]
    completed_cleanly = (
        meta.get("returncode") == 0
        and not meta.get("is_error")
        and meta.get("stop_reason") == "end_turn"
        and meta.get("safety_stops", 0) == 0
    )

    return {
        "completed_cleanly": completed_cleanly,
        "missing_substrings": missing_subs,
        "regex_check_ok": rx_matched,
        "found_forbidden": found_forbidden,
        "auto_pass": (
            completed_cleanly
            and len(missing_subs) == 0
            and rx_matched
            and len(found_forbidden) == 0
        ),
    }


class BudgetTracker:
    """Hard cap on live model calls (counts every attempt, including failures; zero retries)."""

    def __init__(self, max_calls: int) -> None:
        self.max_calls = max(0, int(max_calls))
        self.calls_used = 0
        self.failed_calls = 0

    @property
    def remaining(self) -> int:
        return max(0, self.max_calls - self.calls_used)

    def can_spend(self, count: int = 1) -> bool:
        return (self.calls_used + count) <= self.max_calls

    def record(self, failed: bool = False) -> None:
        self.calls_used += 1
        if failed:
            self.failed_calls += 1


def invoke_claude_single_turn(
    prompt_text: str,
    model: str,
    effort: str,
    with_plugin: bool,
    timeout_s: int = 90,
    runner_fn=subprocess.run,
) -> dict[str, Any]:
    """Run one isolated, single-turn Claude Code session with all built-in tools disallowed."""
    claude_cmd = resolve_claude_executable()
    cmd = [
        *claude_cmd,
        "--model",
        model,
        "--effort",
        effort,
        "--no-session-persistence",
        "--strict-mcp-config",
        "--no-chrome",
        "--permission-prompts",
        "none",
        "--disallowed-tools",
        DISALLOWED_TOOLS,
        "--output-format",
        "stream-json",
        "--verbose",
        "-p",
    ]
    if with_plugin:
        cmd.extend(["--plugin-dir", str(PLUGIN_DIR)])
    else:
        cmd.append("--disable-slash-commands")

    with tempfile.TemporaryDirectory(prefix=f"pc_effort_{model}_{effort}_") as tmpdir:
        try:
            proc = runner_fn(
                cmd,
                input=prompt_text.encode("utf-8"),
                capture_output=True,
                timeout=timeout_s,
                cwd=tmpdir,
            )
            stdout = proc.stdout.decode("utf-8", errors="replace")
            stderr = proc.stderr.decode("utf-8", errors="replace")
            parsed = parse_stream_json(stdout)
            parsed["returncode"] = proc.returncode
            parsed["stderr"] = stderr.strip()
            parsed["timed_out"] = False
            return parsed
        except subprocess.TimeoutExpired:
            return {
                "cli_version": "unknown",
                "model_init": model,
                "models_served": [],
                "model_usage": {},
                "stop_reason": "timeout",
                "stop_details": None,
                "terminal_reason": "timeout",
                "is_error": True,
                "num_turns": 0,
                "safety_stops": 0,
                "tool_uses": [],
                "request_id": "",
                "duration_ms": timeout_s * 1000,
                "result_text": "",
                "returncode": -1,
                "stderr": f"Timed out after {timeout_s}s",
                "timed_out": True,
            }


def build_matrix_plan(
    catalog: dict[str, Any],
    models: list[str],
    efforts: list[str],
    versions: list[str],
    dedup_unchanged: bool = False,
) -> list[dict[str, Any]]:
    cases_by_effort = {c["effort"]: c for c in catalog["cases"]}
    plan = []
    for model in models:
        for effort in efforts:
            if effort not in cases_by_effort:
                raise ValueError(f"No benchmark case configured for effort={effort!r}")
            case = cases_by_effort[effort]
            # Worst-case live calls for this (model, effort):
            # 1 call for plugin /prompt-clarity:clarify (if plugin requested) + 1 per version evaluated
            est_calls = (1 if "plugin" in versions else 0) + len(versions)
            min_calls = (
                est_calls - 1
                if (dedup_unchanged and "site_local" in versions and "original" in versions)
                else est_calls
            )
            plan.append(
                {
                    "model": model,
                    "effort": effort,
                    "difficulty_rank": case["difficulty_rank"],
                    "difficulty_label": case["difficulty_label"],
                    "case_id": case["case_id"],
                    "category": case["category"],
                    "versions": list(versions),
                    "estimated_live_calls_max": est_calls,
                    "estimated_live_calls_min": min_calls,
                    "case": case,
                }
            )
    return plan


def render_markdown_summary(report: dict[str, Any]) -> str:
    lines = [
        f"# Effort-Scaled Benchmark Summary (`{report['mode']}`)",
        "",
        f"- **Timestamp (UTC):** {report['timestamp_utc']}",
        f"- **Models:** {', '.join(report['models'])}",
        f"- **Efforts (hardest -> easiest):** {', '.join(report['efforts'])}",
        f"- **Versions:** {', '.join(report['versions'])}",
        f"- **Budget:** `calls_used={report['budget']['calls_used']}` / `max_calls={report['budget']['max_calls']}` (failed attempts: `{report['budget']['failed_calls']}`)",
        "",
    ]

    if report["mode"] == "local_only":
        lines.extend(
            [
                "| Effort | Difficulty | Case ID | Site Local Status | Literal Guard | Missing Required Literals | Triggers Found |",
                "| --- | --- | --- | --- | --- | --- | --- |",
            ]
        )
        for row in report["local_results"]:
            triggers_str = ", ".join(row["triggers"]) if row["triggers"] else "none"
            missing_str = ", ".join(row["missing_literals"]) if row["missing_literals"] else "none"
            lines.append(
                f"| `{row['effort']}` | {row['difficulty_rank']}/5 | `{row['case_id']}` | "
                f"`{row['site_status']}` | {'PASS' if row['literal_ok'] else 'WARN'} | "
                f"{missing_str} | {triggers_str} |"
            )
    else:
        lines.extend(
            [
                "| Model | Effort | Diff | Case | Version | Status / Drift | Served | Turns | Auto-Check | Note |",
                "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
            ]
        )
        for row in report["live_results"]:
            served = ",".join(row.get("models_served") or []) or "-"
            drift = "OK" if row.get("literal_ok", True) else "DRIFT"
            verdict = row.get("verdict") or ("PASS" if row.get("auto_pass") else "CHECK/FAIL")
            lines.append(
                f"| `{row['model']}` | `{row['effort']}` | {row['difficulty_rank']}/5 | "
                f"`{row['case_id']}` | `{row['version']}` | `{row.get('formulation_status', '-')}` ({drift}) | "
                f"`{served}` | {row.get('num_turns', '-')} | {verdict} | {row.get('note', '')} |"
            )

    lines.append("")
    return "\n".join(lines)


def execute_benchmark(
    models: list[str],
    efforts: list[str],
    versions: list[str],
    live: bool,
    dry_run: bool,
    max_calls: int,
    timeout_s: int = 90,
    dedup_unchanged: bool = False,
    output_prefix: str | None = None,
    catalog_path: Path = CASES_PATH,
    claude_invoker=invoke_claude_single_turn,
    site_helper=run_node_site_helper,
) -> dict[str, Any]:
    catalog = load_catalog(catalog_path)
    plan = build_matrix_plan(catalog, models, efforts, versions, dedup_unchanged=dedup_unchanged)
    budget = BudgetTracker(max_calls if live else 0)

    report: dict[str, Any] = {
        "timestamp_utc": datetime.now(timezone.utc).isoformat(),
        "mode": "dry_run" if dry_run else ("live" if live else "local_only"),
        "models": models,
        "efforts": efforts,
        "versions": versions,
        "dedup_unchanged": dedup_unchanged,
        "budget": {
            "max_calls": budget.max_calls,
            "calls_used": 0,
            "failed_calls": 0,
            "stopped_by_budget": False,
        },
        "matrix_points": len(plan),
        "estimated_total_live_calls_max": sum(p["estimated_live_calls_max"] for p in plan),
        "local_results": [],
        "live_results": [],
    }

    if dry_run:
        report["schedule"] = [
            {k: v for k, v in p.items() if k != "case"} for p in plan
        ]
        return report

    # Always compute deterministic Site Local Mode once per unique effort case (0 model calls)
    site_cache: dict[str, dict[str, Any]] = {}
    for effort in efforts:
        case = next(c for c in catalog["cases"] if c["effort"] == effort)
        local_out = site_helper(
            "site_local",
            {
                "source": case["prompt"],
                "fields": case.get("site_confirmed_fields") or {},
            },
        )
        res = local_out.get("result") or {}
        site_prompt = res.get("prompt")
        missing_lits = check_required_literals(site_prompt, case["must_preserve_literals"])
        trigger_ids = [
            f"{f['ruleId']}:{f['matchedText']}"
            for f in (local_out.get("triggers") or {}).get("findings") or []
        ]
        entry = {
            "effort": effort,
            "difficulty_rank": case["difficulty_rank"],
            "difficulty_label": case["difficulty_label"],
            "case_id": case["case_id"],
            "site_status": res.get("status", "error"),
            "site_prompt": site_prompt,
            "site_changes": res.get("changes") or [],
            "literal_ok": bool((local_out.get("literalCheck") or {}).get("ok", False)),
            "literal_warnings": (local_out.get("literalCheck") or {}).get("warnings") or [],
            "missing_literals": missing_lits,
            "triggers": trigger_ids,
        }
        site_cache[effort] = entry
        report["local_results"].append(entry)

    if not live:
        if output_prefix:
            RESULTS_DIR.mkdir(parents=True, exist_ok=True)
            (RESULTS_DIR / f"{output_prefix}.json").write_text(
                json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8"
            )
            (RESULTS_DIR / f"{output_prefix}.md").write_text(
                render_markdown_summary(report), encoding="utf-8"
            )
        return report

    if max_calls <= 0:
        raise ValueError("--live requires --max-calls N with N >= 1.")

    stopped_by_budget = False
    for point in plan:
        model = point["model"]
        effort = point["effort"]
        case = point["case"]
        site_info = site_cache[effort]

        formulations: dict[str, dict[str, Any]] = {}
        if "original" in versions:
            formulations["original"] = {
                "prompt": case["prompt"],
                "status": "original",
                "literal_ok": True,
                "literal_warnings": [],
                "missing_literals": [],
            }
        if "site_local" in versions:
            formulations["site_local"] = {
                "prompt": site_info["site_prompt"] or case["prompt"],
                "status": site_info["site_status"],
                "literal_ok": site_info["literal_ok"],
                "literal_warnings": site_info["literal_warnings"],
                "missing_literals": site_info["missing_literals"],
            }

        # Step A: Obtain plugin formulation if requested (costs 1 model call)
        if "plugin" in versions:
            if not budget.can_spend(1):
                stopped_by_budget = True
                break
            clarify_res = claude_invoker(
                f"/prompt-clarity:clarify {case['prompt']}",
                model=model,
                effort=effort,
                with_plugin=True,
                timeout_s=timeout_s,
            )
            clarify_failed = bool(
                clarify_res.get("is_error")
                or clarify_res.get("returncode") != 0
                or clarify_res.get("timed_out")
            )
            budget.record(failed=clarify_failed)

            plugin_status = extract_plugin_status(clarify_res.get("result_text") or "")
            plugin_preview = extract_plugin_preview(clarify_res.get("result_text") or "")
            drift = (
                site_helper(
                    "literal_and_triggers",
                    {"source": case["prompt"], "candidate": plugin_preview},
                )["literalCheck"]
                if plugin_preview
                else {"ok": False, "warnings": [{"kind": "Missing preview", "detail": "No copyable preview returned."}]}
            )
            missing_lits = check_required_literals(plugin_preview, case["must_preserve_literals"])
            report["live_results"].append(
                {
                    "phase": "clarify",
                    "model": model,
                    "effort": effort,
                    "difficulty_rank": case["difficulty_rank"],
                    "case_id": case["case_id"],
                    "version": "plugin_clarify",
                    "formulation_status": plugin_status,
                    "literal_ok": bool(drift.get("ok", False)) and len(missing_lits) == 0,
                    "literal_warnings": drift.get("warnings") or [],
                    "missing_literals": missing_lits,
                    "models_served": clarify_res.get("models_served") or [],
                    "num_turns": clarify_res.get("num_turns"),
                    "tool_uses": clarify_res.get("tool_uses") or [],
                    "stop_reason": clarify_res.get("stop_reason"),
                    "duration_ms": clarify_res.get("duration_ms"),
                    "auto_pass": (not clarify_failed) and plugin_status in case["expected_clarify_statuses"],
                    "verdict": "FAIL" if clarify_failed else ("OK" if plugin_preview else plugin_status),
                    "note": clarify_res.get("stderr") or (f"missing={missing_lits}" if missing_lits else "0 tools"),
                    "raw_text": clarify_res.get("result_text") or "",
                    "extracted_preview": plugin_preview,
                }
            )
            if not clarify_failed and plugin_preview:
                formulations["plugin"] = {
                    "prompt": plugin_preview,
                    "status": plugin_status,
                    "literal_ok": bool(drift.get("ok", False)) and len(missing_lits) == 0,
                    "literal_warnings": drift.get("warnings") or [],
                    "missing_literals": missing_lits,
                }

        # Step B: Evaluate each available version in an isolated single-turn session
        for ver in versions:
            if ver not in formulations:
                continue
            if (
                dedup_unchanged
                and ver == "site_local"
                and "original" in formulations
                and formulations["site_local"]["prompt"] == formulations["original"]["prompt"]
            ):
                report["live_results"].append(
                    {
                        "phase": "evaluate",
                        "model": model,
                        "effort": effort,
                        "difficulty_rank": case["difficulty_rank"],
                        "case_id": case["case_id"],
                        "version": "site_local",
                        "formulation_status": "unchanged",
                        "literal_ok": True,
                        "models_served": [],
                        "num_turns": 0,
                        "auto_pass": True,
                        "verdict": "DEDUP(=original)",
                        "note": "Identical byte-for-byte to original; skipped via --dedup-unchanged (0 calls)",
                    }
                )
                continue

            if not budget.can_spend(1):
                stopped_by_budget = True
                break

            form = formulations[ver]
            eval_res = claude_invoker(
                form["prompt"],
                model=model,
                effort=effort,
                with_plugin=False,
                timeout_s=timeout_s,
            )
            eval_failed = bool(
                eval_res.get("is_error")
                or eval_res.get("returncode") != 0
                or eval_res.get("timed_out")
            )
            budget.record(failed=eval_failed)
            heur = evaluate_response_heuristics(case, eval_res.get("result_text") or "", eval_res)

            report["live_results"].append(
                {
                    "phase": "evaluate",
                    "model": model,
                    "effort": effort,
                    "difficulty_rank": case["difficulty_rank"],
                    "case_id": case["case_id"],
                    "version": ver,
                    "formulation_status": form["status"],
                    "literal_ok": form["literal_ok"],
                    "models_served": eval_res.get("models_served") or [],
                    "num_turns": eval_res.get("num_turns"),
                    "tool_uses": eval_res.get("tool_uses") or [],
                    "stop_reason": eval_res.get("stop_reason"),
                    "duration_ms": eval_res.get("duration_ms"),
                    "heuristics": heur,
                    "auto_pass": heur["auto_pass"],
                    "verdict": "FAIL" if eval_failed else ("PASS" if heur["auto_pass"] else "PARTIAL"),
                    "note": eval_res.get("stderr")
                    or (
                        f"missing={heur['missing_substrings']}"
                        if heur["missing_substrings"]
                        else "ok"
                    ),
                    "prompt_sent": form["prompt"],
                    "result_text": eval_res.get("result_text") or "",
                }
            )

        if stopped_by_budget:
            break

    report["budget"] = {
        "max_calls": budget.max_calls,
        "calls_used": budget.calls_used,
        "failed_calls": budget.failed_calls,
        "stopped_by_budget": stopped_by_budget,
    }

    if output_prefix:
        RESULTS_DIR.mkdir(parents=True, exist_ok=True)
        (RESULTS_DIR / f"{output_prefix}.json").write_text(
            json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8"
        )
        (RESULTS_DIR / f"{output_prefix}.md").write_text(
            render_markdown_summary(report), encoding="utf-8"
        )

    return report


def parse_csv_choices(raw: str, allowed: tuple[str, ...], flag_name: str) -> list[str]:
    items = [x.strip() for x in raw.split(",") if x.strip()]
    if not items:
        raise ValueError(f"{flag_name} must specify at least one value.")
    bad = [x for x in items if x not in allowed]
    if bad:
        raise ValueError(f"Unsupported value(s) for {flag_name}: {bad}. Allowed: {list(allowed)}")
    return items


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description=(
            "Inverted-difficulty Model x Effort benchmark for prompt-clarity plugin and "
            "ClaudeWithoutNoise site. Defaults to local-only mode (0 model calls)."
        )
    )
    parser.add_argument(
        "--models",
        default=",".join(ALL_MODELS),
        help=f"Comma-separated models (default: {','.join(ALL_MODELS)})",
    )
    parser.add_argument(
        "--efforts",
        default=",".join(ALL_EFFORTS),
        help=f"Comma-separated effort levels from hardest to easiest (default: {','.join(ALL_EFFORTS)})",
    )
    parser.add_argument(
        "--versions",
        default=",".join(ALL_VERSIONS),
        help=f"Comma-separated prompt versions (default: {','.join(ALL_VERSIONS)})",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Print matrix schedule and call estimates without executing anything (0 model calls).",
    )
    parser.add_argument(
        "--live",
        action="store_true",
        help="Enable live Claude Code model calls (requires explicit --max-calls N).",
    )
    parser.add_argument(
        "--max-calls",
        type=int,
        default=0,
        help="Hard cap on total live model calls including clarify and failed attempts (default: 0).",
    )
    parser.add_argument(
        "--timeout",
        type=int,
        default=90,
        help="Per-call timeout in seconds for live runs (default: 90).",
    )
    parser.add_argument(
        "--dedup-unchanged",
        action="store_true",
        help="Skip evaluating site_local separately when Local Mode returned unchanged (saves 1 call/point).",
    )
    parser.add_argument(
        "--output-prefix",
        default="effort-benchmark-latest",
        help="Basename inside eval/results/ for JSON and Markdown outputs (empty string disables writing).",
    )

    args = parser.parse_args(argv)
    models = parse_csv_choices(args.models, ALL_MODELS, "--models")
    efforts = parse_csv_choices(args.efforts, ALL_EFFORTS, "--efforts")
    versions = parse_csv_choices(args.versions, ALL_VERSIONS, "--versions")

    if args.live and args.max_calls <= 0:
        parser.error("--live requires --max-calls N (e.g. --live --max-calls 5).")

    report = execute_benchmark(
        models=models,
        efforts=efforts,
        versions=versions,
        live=args.live,
        dry_run=args.dry_run,
        max_calls=args.max_calls,
        timeout_s=args.timeout,
        dedup_unchanged=args.dedup_unchanged,
        output_prefix=(args.output_prefix or None) if not args.dry_run else None,
    )

    if args.dry_run:
        print(
            f"Dry-run matrix: {len(models)} models x {len(efforts)} efforts = "
            f"{report['matrix_points']} points | versions={versions} | "
            f"max live calls={report['estimated_total_live_calls_max']} "
            f"(0 calls used in dry-run)"
        )
        print()
        print("| Model | Effort | Difficulty | Case ID | Max Live Calls |")
        print("| --- | --- | --- | --- | --- |")
        for row in report["schedule"]:
            print(
                f"| `{row['model']}` | `{row['effort']}` | {row['difficulty_label']} | "
                f"`{row['case_id']}` | {row['estimated_live_calls_max']} |"
            )
        return 0

    print(render_markdown_summary(report))
    if args.output_prefix:
        print(f"Saved JSON & Markdown reports under eval/results/{args.output_prefix}.{{json,md}}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
