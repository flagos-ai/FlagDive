import {
  annotate,
  checkpoint,
  contextFor,
  restore,
  statusHeader,
} from "./evidence.js";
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
export async function processRepo({
  gh,
  install,
  since,
  review,
  key,
  numbers,
  phase = "both",
  stateKey,
}) {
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
  const open = numbers
    ? numbers.map((number) => ({ number }))
    : await list("/pulls", { base: "main", state: "open" });

  let errors = 0;
  for (const item of open) {
    const n = item.number,
      pr = "/pulls/" + n,
      issue = "/issues/" + n + "/comments";
    try {
      const current = numbers ? await get(pr) : item;
      if (current.updated_at <= since || !eligible(current)) continue;
      const ownComments = await list(issue, { since: since });

      if (
        current.created_at <= since &&
        !commands(ownComments, since, "", current.user.id).retry
      )
        continue;
      const p = numbers ? current : await get(pr);
      if (!eligible(p)) continue;
      const sha = p.head.sha;
      const bot = install.app_slug + "[bot]";
      const retry = commands(ownComments, since, "", p.user.id).retry;
      const version = [sha, p.base.sha, retry, model].join(":");
      const marker = "<!-- octopus:v2:" + version + ":";
      const scope = repo + "#" + n;
      const statusComment = ownComments.find(
        (c) =>
          c.user?.type === "Bot" &&
          c.user.login === bot &&
          c.body?.startsWith(statusHeader + "\n"),
      );
      const prior = restore(statusComment?.body, stateKey, scope);
      async function publish(text, state) {
        if (!stateKey) return;
        const body =
          statusHeader + "\n" + text + checkpoint(state, stateKey, scope);
        if (statusComment)
          await request("PATCH", "/issues/comments/" + statusComment.id, {
            body,
          });
        else await request("POST", issue, { body });
      }
      const history = await list(pr + "/reviews");
      const previous = history
        .filter(
          (r) =>
            r.user?.type === "Bot" &&
            r.user.login === bot &&
            r.commit_id === sha &&
            r.state === "COMMENTED" &&
            r.body?.startsWith(marker),
        )
        .at(-1);
      // Do not replay a completed V1 review during migration or grant it V2 merge rights.
      if (
        !previous &&
        history.some(
          (r) =>
            r.user?.type === "Bot" &&
            r.user.login === bot &&
            r.commit_id === sha &&
            r.state === "COMMENTED" &&
            r.body?.startsWith("<!-- octopus:v1:" + version + ":"),
        )
      )
        continue;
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
      if (phase === "merge" && (!previous || !ok)) continue;
      if (!previous || failed) {
        const files = await list(pr + "/files");
        if (!same(await get(pr))) continue;
        const command = ownComments.find((c) => c.id === retry)?.body.trim();
        const force = command === "/review full" && prior.retry !== retry;
        let reusable =
          prior.base === p.base.sha && prior.model === model && !force;
        if (reusable && prior.sha !== sha) {
          try {
            const comparison = await get(
              "/compare/" + prior.sha + "..." + sha,
              { per_page: 1 },
            );
            reusable =
              comparison.status === "ahead" &&
              comparison.merge_base_commit.sha === prior.sha;
          } catch {
            reusable = false;
          }
        }
        const completed = {};
        const oldIds = prior.ids ?? [];
        const state = {
          base: p.base.sha,
          sha,
          model,
          retry,
          cache: completed,
          ids: oldIds,
        };
        let r;
        try {
          validateFiles(p, files);
          const context = await contextFor(files, get);
          if (
            files.some((f) =>
              /(?:^|\/)(?:package(-lock)?\.json|.*\.d\.ts|.*\.proto|.*\.h|.*\.hpp)$/.test(
                f.filename,
              ),
            )
          )
            reusable = false;
          r = await review(files, key, {
            context,
            cache: reusable ? prior.cache : {},
            completed,
          });
        } catch (error) {
          errors++;
          console.error("PR", n, "review failed", diagnostic(error));
          if (!same(await get(pr))) continue;
          await publish(
            "### Octopus · Review incomplete\n\n" +
              sha +
              " · " +
              Object.keys(completed).length +
              " batches saved. Merge paused. Use `/review retry` to retry failed batches.",
            state,
          );
          if (!failed) {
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
        r.findings = annotate(files, r.findings);
        const ids = r.findings.map((f) => f.id);
        const fresh = ids.filter((id) => !oldIds.includes(id)).length;
        const gone = oldIds.filter((id) => !ids.includes(id)).length;
        state.ids = ids;
        const counts =
          fresh +
          " new · " +
          (ids.length - fresh) +
          " recurring · " +
          gone +
          " no longer reported";
        const coverage =
          (r.batches ?? 1) + " batches · " + (r.reused ?? 0) + " reused";

        ok = passes(r) && !manual;
        const body = [
          marker + (ok ? "pass" : "block") + " -->",
          "### Octopus · " +
            model +
            " · " +
            (passes(r) ? "Review passed" : "Merge paused"),
          sha,
          counts + " · " + coverage,
          plain(r.summary).slice(0, 12000),
          !passes(r)
            ? "Resolve the blocking issues before requesting another review."
            : manual
              ? "This PR changes sensitive files and requires a manual merge."
              : p.user.id === owner
                ? "Octopus will squash and merge this PR once CI and all other checks pass."
                : "Waiting for lvyufeng to authorize this commit by commenting `/automerge`.",
          ...(r.findings.length > 20
            ? [
                "Showing the first 20 findings. The merge decision includes all findings.",
              ]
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
          .filter((f) => f.inline && !oldIds.includes(f.id))
          .slice(0, 10)
          .map((f) => ({
            path: f.path,
            line: f.line,
            side: "RIGHT",
            body: f.severity + " " + plain(f.body),
          }));
        if (stateKey) {
          const currentCommands = controls(await list(issue, { since }));
          if (
            currentCommands.hold ||
            currentCommands.retry !== retry ||
            !same(await get(pr))
          )
            continue;
        }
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
        await publish(
          [
            "### Octopus · " +
              (ok
                ? "Review passed"
                : manual && passes(r)
                  ? "Manual merge required"
                  : "Merge paused"),
            sha,
            counts,
            coverage,
            "See the latest review for details. Use `/review full` to recompute every batch.",
          ].join("\n\n"),
          state,
        );
      }
      if (phase === "review" || !ok || !cmd.allowed) continue;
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
      if (phase === "merge") {
        const last = reviews
          .filter(
            (r) =>
              r.user?.login === bot &&
              r.user.type === "Bot" &&
              r.commit_id === sha &&
              r.body?.startsWith(marker),
          )
          .at(-1);
        if (!last || last.id !== previous.id || last.state !== "COMMENTED")
          continue;
      }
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
