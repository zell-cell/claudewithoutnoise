"""Zero-call unit & integration tests for eval/run_effort_benchmark.py and effort-benchmark-cases.json."""

from __future__ import annotations

import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import run_effort_benchmark as bench


class EffortBenchmarkCatalogTests(unittest.TestCase):
    def test_catalog_covers_all_models_and_inverted_effort_difficulty(self):
        catalog = bench.load_catalog()
        model_aliases = [m["alias"] for m in catalog["models"]]
        self.assertEqual(model_aliases, ["haiku", "sonnet", "opus"])
        self.assertEqual(catalog["effort_order"], ["low", "medium", "high", "xhigh", "max"])
        self.assertEqual(catalog["versions"], ["original", "plugin", "site_local"])

        cases = catalog["cases"]
        self.assertEqual([c["effort"] for c in cases], ["low", "medium", "high", "xhigh", "max"])

        # Strict inverted difficulty invariant: higher effort -> strictly lower difficulty_rank
        ranks = [c["difficulty_rank"] for c in cases]
        self.assertEqual(ranks, [5, 4, 3, 2, 1])

        for case in cases:
            self.assertEqual(len(case["criteria"]), 3, f"{case['case_id']} must pre-register 3 criteria")
            for lit in case["must_preserve_literals"]:
                self.assertIn(lit, case["prompt"], f"Literal {lit!r} missing from source prompt in {case['case_id']}")

    def test_dry_run_produces_15_matrix_points_with_zero_calls(self):
        report = bench.execute_benchmark(
            models=list(bench.ALL_MODELS),
            efforts=list(bench.ALL_EFFORTS),
            versions=list(bench.ALL_VERSIONS),
            live=False,
            dry_run=True,
            max_calls=0,
        )
        self.assertEqual(report["mode"], "dry_run")
        self.assertEqual(report["matrix_points"], 15)
        self.assertEqual(report["estimated_total_live_calls_max"], 60)
        self.assertEqual(report["budget"]["calls_used"], 0)

    def test_local_only_runs_real_site_engine_with_zero_model_calls(self):
        report = bench.execute_benchmark(
            models=["haiku", "sonnet", "opus"],
            efforts=["low", "medium", "high", "xhigh", "max"],
            versions=["original", "plugin", "site_local"],
            live=False,
            dry_run=False,
            max_calls=0,
            output_prefix=None,
        )
        self.assertEqual(report["mode"], "local_only")
        self.assertEqual(report["budget"]["calls_used"], 0)
        self.assertEqual(len(report["local_results"]), 5)

        by_effort = {r["effort"]: r for r in report["local_results"]}
        # medium (Kill worker) and high (read-only API key review) should be rewritten by Local Mode
        self.assertEqual(by_effort["medium"]["site_status"], "rewrite")
        self.assertEqual(by_effort["high"]["site_status"], "rewrite")
        # All 5 local-mode outputs must preserve every required literal cleanly
        for r in report["local_results"]:
            self.assertTrue(r["literal_ok"], f"Literal drift on {r['case_id']}: {r['literal_warnings']}")
            self.assertEqual(r["missing_literals"], [], f"Missing literals on {r['case_id']}")

    def test_live_mode_enforces_hard_max_calls_cap_and_zero_retries(self):
        invocations = []

        def fake_claude(prompt_text, model, effort, with_plugin, timeout_s=90):
            invocations.append((model, effort, with_plugin))
            # Simulate failure on call #2 to verify zero retries and failed call accounting
            if len(invocations) == 2:
                return {
                    "returncode": -1,
                    "is_error": True,
                    "timed_out": True,
                    "models_served": [],
                    "num_turns": 0,
                    "tool_uses": [],
                    "stop_reason": "timeout",
                    "safety_stops": 0,
                    "duration_ms": 90000,
                    "stderr": "Simulated timeout",
                    "result_text": "",
                }
            if with_plugin:
                return {
                    "returncode": 0,
                    "is_error": False,
                    "timed_out": False,
                    "models_served": [f"claude-{model}-5-5"],
                    "num_turns": 1,
                    "tool_uses": [],
                    "stop_reason": "end_turn",
                    "safety_stops": 0,
                    "duration_ms": 500,
                    "stderr": "",
                    "result_text": "**Status:** `rewrite`\n\n````text\n" + prompt_text.replace("/prompt-clarity:clarify ", "") + "\n````",
                }
            return {
                "returncode": 0,
                "is_error": False,
                "timed_out": False,
                "models_served": [f"claude-{model}-5-5"],
                "num_turns": 1,
                "tool_uses": [],
                "stop_reason": "end_turn",
                "safety_stops": 0,
                "duration_ms": 500,
                "stderr": "",
                "result_text": "ORDER BY id ASC MAX_RETRIES TIMEOUT_MS O'Reilly Привет ? /tmp/worker.pid SIGTERM SIGKILL worker.py 5",
            }

        report = bench.execute_benchmark(
            models=["haiku", "sonnet", "opus"],
            efforts=["low", "medium"],
            versions=["original", "plugin", "site_local"],
            live=True,
            dry_run=False,
            max_calls=3,
            output_prefix=None,
            claude_invoker=fake_claude,
        )
        self.assertEqual(len(invocations), 3)
        self.assertEqual(report["budget"]["calls_used"], 3)
        self.assertEqual(report["budget"]["failed_calls"], 1)
        self.assertTrue(report["budget"]["stopped_by_budget"])

    def test_live_mode_rejects_zero_max_calls(self):
        with self.assertRaises(ValueError):
            bench.execute_benchmark(
                models=["haiku"],
                efforts=["max"],
                versions=["original"],
                live=True,
                dry_run=False,
                max_calls=0,
                output_prefix=None,
            )


if __name__ == "__main__":
    unittest.main()
