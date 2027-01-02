import fs from "node:fs";
import { pathToFileURL } from "node:url";
import { eligible, repo, owner } from "./policy.js";

export async function plan(event, payload, list, since) {
  if (event === "issue_comment") {
    const { issue, comment } = payload;
    if (
      !issue.pull_request ||
      comment.user.id !== owner ||
      ![
        "/review",
        "/review full",
        "/review retry",
        "/automerge",
        "/hold",
        "/resume",
      ].includes(comment.body.trim())
    )
      return [];
    return [issue.number];
  }
  const run = payload.workflow_run;
  if (
    event === "workflow_run" &&
    (run.workflow_id !== 474044114 || run.event !== "pull_request")
  )
    return [];
  const items = await list();
  return items
    .filter(
      (p) =>
        eligible(p) &&
        p.updated_at > since &&
        (!run ||
          (p.head.sha === run.head_sha &&
            p.head.ref === run.head_branch &&
            p.head.repo?.id === run.head_repository?.id)),
    )
    .map((p) => p.number);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const event = process.env.GITHUB_EVENT_NAME;
  const payload = JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH));
  async function list() {
    const items = [];
    for (let page = 1; page <= 10; page++) {
      const r = await fetch(
        "https://api.github.com/repos/" +
          repo +
          "/pulls?base=main&state=open&per_page=100&page=" +
          page,
        { headers: { Authorization: "Bearer " + process.env.GH_TOKEN } },
      );
      if (!r.ok) throw Error("PR list " + r.status);
      const rows = await r.json();
      items.push(...rows);
      if (rows.length < 100) return items;
    }
    throw Error("PR pagination limit");
  }
  const prs = await plan(event, payload, list, process.env.ENABLED_SINCE);
  if (prs.some((n) => !Number.isSafeInteger(n) || n < 1) || prs.length > 256)
    throw Error("invalid matrix");
  fs.appendFileSync(
    process.env.GITHUB_OUTPUT,
    "prs=" + JSON.stringify(prs) + "\n",
  );
}
