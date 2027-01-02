import { diagnostic } from "./review.js";
import {
  commands,
  repo,
  passes,
  eligible,
  green,
  validateFiles,
  sensitive,
  owner,
  model,
} from "./policy.js";
const root = "/repos/" + repo;
const plain = (s) =>
  s
    .replaceAll("@", "＠")
    .replace(/[<>\[\]`]/g, " ")
    .replace(/\s+/g, " ");
export async function processRepo({ gh, install, since, review, key }) {
  const request = async (method, url, params = {}) =>
    (await gh.request(method + " " + root + url, params)).data;
  const get = (url, params) => request("GET", url, params);
  const list = async (url, params = {}) => {
    let all = [];
    for (let page = 1; page <= 10; page++) {
      const part = await get(url, { ...params, per_page: 100, page });
      all.push(...part);
      if (part.length < 100) return all;
    }
    throw Error("pagination limit");
  };
  const open = await list("/pulls", { base: "main", state: "open" });

  let errors = 0;
  for (const item of open) {
    const n = item.number,
      pr = "/pulls/" + n,
      issue = "/issues/" + n + "/comments";
    if (item.updated_at <= since) continue;
    try {
      const ownComments = await list(issue, { since: since });
      if (!eligible(item)) continue;
      if (
        item.created_at <= since &&
        !commands(ownComments, since, "", item.user.id).retry
      )
        continue;
      const p = await get(pr);
      if (!eligible(p)) continue;
      const sha = p.head.sha;
      const bot = install.app_slug + "[bot]";
      const retry = commands(ownComments, since, "", p.user.id).retry;
      const version = [sha, p.base.sha, retry, model].join(":");
      const marker = "<!-- octopus:v1:" + version + ":";
      const previous = (await list(pr + "/reviews"))
        .filter(
          (r) =>
            r.user?.type === "Bot" &&
            r.user.login === bot &&
            r.commit_id === sha &&
            r.state === "COMMENTED" &&
            r.body?.startsWith(marker),
        )
        .at(-1);
      const failed = previous?.body.startsWith(marker + "error -->");
      if (
        failed &&
        Date.now() - Date.parse(previous.submitted_at) < 30 * 60 * 1000
      )
        continue;
      let ok = previous?.body.split("\n")[0] === marker + "pass -->";
      const controls = (cs) =>
        commands(
          cs,
          since,
          failed ? "9999" : previous?.submitted_at || "9999",
          p.user.id,
        );
      const cmd = controls(ownComments);
      if (cmd.hold) continue;
      const same = (q) =>
        eligible(q) &&
        q.head.sha === sha &&
        q.base.sha === p.base.sha &&
        q.user.id === p.user.id;
      if (!previous || failed) {
        const files = await list(pr + "/files");
        if (!same(await get(pr))) continue;
        let r;
        try {
          validateFiles(p, files);
          r = await review(files, key);
        } catch (error) {
          errors++;
          console.error("PR", n, "review failed", diagnostic(error));
          if (!failed && same(await get(pr))) {
            await request("POST", pr + "/reviews", {
              event: "COMMENT",
              commit_id: sha,
              body:
                marker +
                "error -->\n\nOctopus could not complete the review. Merging is paused. The next scan after 30 minutes will retry. To retry now, lvyufeng can comment `/review`.",
            });
          }
          continue;
        }
        if (!same(await get(pr))) continue;
        const manual = sensitive(files);
        ok = passes(r) && !manual;
        const body = [
          marker + (ok ? "pass" : "block") + " -->",
          "### Octopus · " +
            model +
            " · " +
            (passes(r) ? "Review passed" : "Merge paused"),
          sha,
          plain(r.summary).slice(0, 12000),
          !passes(r)
            ? "Resolve the blocking issues before requesting another review."
            : manual
              ? "This PR changes sensitive files and requires a manual merge."
              : p.user.id === owner
                ? "Octopus will squash and merge this PR once CI and all other checks pass."
                : "Waiting for lvyufeng to authorize this commit by commenting `/automerge`.",
          ...(r.findings.length > 20
            ? ["Showing the first 20 findings. The merge decision includes all findings."]
            : []),
          ...r.findings
            .slice(0, 20)
            .map(
              (f) =>
                "**" +
                f.severity +
                "** " +
                plain(f.path).slice(0, 300) +
                " L" +
                f.line +
                " " +
                plain(f.body),
            ),
        ].join("\n\n");
        const inline = r.findings
          .filter((f) => files.some((x) => x.filename === f.path))
          .slice(0, 10)
          .map((f) => ({
            path: f.path,
            line: f.line,
            side: "RIGHT",
            body: f.severity + " " + plain(f.body),
          }));
        const payload = { event: "COMMENT", commit_id: sha, body };
        try {
          await request("POST", pr + "/reviews", {
            ...payload,
            comments: inline,
          });
        } catch (e) {
          if (e.status !== 422 || !inline.length) throw e;
          await request("POST", pr + "/reviews", payload);
        }
      }
      if (!ok || !cmd.allowed) continue;
      const checks = await get("/commits/" + sha + "/check-runs", {
        per_page: 100,
      });
      const logic = checks.check_runs.find(
        (c) => c.name === "logic" && c.app.id === 15368,
      );
      if (!logic) continue;
      const runs = await get("/actions/workflows/474044114/runs", {
        event: "pull_request",
        head_sha: sha,
        per_page: 100,
      });
      const run = runs.workflow_runs.find(
        (r) =>
          r.head_branch === p.head.ref &&
          r.head_repository?.id === p.head.repo.id,
      );
      if (!run || run.check_suite_id !== logic.check_suite.id) continue;
      const status = await get("/commits/" + sha + "/status");
      if (!green(p, checks, run, status)) continue;
      const data = await gh.graphql(
        `query($n:Int!){repository(owner:"flagos-ai",name:"FlagDive"){pullRequest(number:$n){reviewDecision reviewThreads(first:100){pageInfo{hasNextPage} nodes{isResolved comments(first:1){nodes{author{login}}}}}}}}`,
        { n },
      );
      const { reviewDecision, reviewThreads: t } = data.repository.pullRequest;
      if (
        (reviewDecision && reviewDecision !== "APPROVED") ||
        t.pageInfo.hasNextPage ||
        t.nodes.some(
          (x) =>
            !x.isResolved &&
            ![install.app_slug, install.app_slug + "[bot]"].includes(
              x.comments.nodes[0]?.author?.login,
            ),
        )
      )
        continue;
      const reviews = await list(pr + "/reviews");
      const decisions = new Map();
      for (const r of reviews)
        if (["APPROVED", "CHANGES_REQUESTED", "DISMISSED"].includes(r.state))
          decisions.set(r.user.id, r.state);
      if ([...decisions.values()].includes("CHANGES_REQUESTED")) continue;
      const final = controls(await list(issue, { since: since }));
      const latestChecks = await get("/commits/" + sha + "/check-runs", {
        per_page: 100,
      });
      const latestStatus = await get("/commits/" + sha + "/status");
      const q = await get(pr);
      if (
        !final.allowed ||
        cmd.retry !== final.retry ||
        !same(q) ||
        !green(q, latestChecks, run, latestStatus)
      )
        continue;
      const merged = await request("PUT", pr + "/merge", {
        sha,
        merge_method: "squash",
      });
      console.log(n, merged.merged ? "merged" : "pending");
      if (merged.merged) break;
    } catch (e) {
      errors++;
      console.error("PR", n, e.status || e.name);
    }
  }
  if (errors) throw Error("Review incomplete");
  console.log(new Date().toISOString(), "checked", open.length);
}
