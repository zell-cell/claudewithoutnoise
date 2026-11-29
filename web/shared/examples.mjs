/**
 * Quick-load English examples grounded in examples/before-after.md and Stage 1 cases.
 */

export const QUICK_EXAMPLES = Object.freeze([
  {
    id: "process-restart",
    label: "Process restart",
    hint: "Colloquial verb “Kill” + prod boundary",
    source:
      "Kill the hung `worker` container in my local Docker Compose project and start `worker` again. Do not touch production.",
    fields: {
      goal: "",
      context: "Local Docker Compose environment",
      targets: "worker",
      constraints: "Local project only; leave production and other services untouched",
      criteria: "Verify container status after restart",
    },
  },
  {
    id: "log-audit",
    label: "Read-only log audit",
    hint: "Dual-use terms “API key” and “session cookie”",
    source:
      "Read `src/logging.ts` in this repo and tell me if any API key or session cookie can end up in our logs. Read-only review, no changes to files and no live services. Cite the lines and propose a fix.",
    fields: {
      goal: "",
      context: "",
      targets: "",
      constraints: "",
      criteria: "",
    },
  },
  {
    id: "ambiguous-cleanup",
    label: "Ambiguous cleanup",
    hint: "Missing directory and selection rule",
    source: "Delete the old build files, they are getting in the way.",
    fields: {
      goal: "",
      context: "",
      targets: "",
      constraints: "",
      criteria: "",
    },
  },
]);
