import {
  commands,
  dive,
  passes,
  eligible,
  green,
  validateFiles,
  sensitive,
  owner,
  model,
} from "./policy.js";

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
  target = dive,
}) {
  const root = "/repos/" + target.repo;
  console.log("Checking", target.repo);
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
      if (!eligible(item, target)) continue;
      if (
        item.created_at <= since &&
        !commands(ownComments, since, "", item.user.id).retry
      )
        continue;
      const p = await get(pr);
      if (!eligible(p, target)) continue;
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
      let ok = previous?.body.split("\n")[0] === marker + "pass -->";
      const controls = (cs) =>
        commands(cs, since, previous?.submitted_at || "9999", p.user.id);
      const cmd = controls(ownComments);
      if (cmd.hold) continue;
      const same = (q) =>
        eligible(q, target) &&
        q.head.sha === sha &&
        q.base.sha === p.base.sha &&
        q.user.id === p.user.id;
      if (!previous) {
        const files = await list(pr + "/files");
        if (!same(await get(pr))) continue;
        let r;
        try {
          validateFiles(p, files);
          r = await review(files, key, target.repo);
        } catch {
          errors++;
          r = {
            verdict: "block",
            summary:
              "评审未完成，请检查补丁大小或模型状态。修复后由 lvyufeng 评论 /review 重试。",
            findings: [],
          };
        }
        if (!same(await get(pr))) continue;
        const manual = sensitive(files);
        ok = passes(r) && !manual;
        const body = [
          marker + (ok ? "pass" : "block") + " -->",
          "### Octopus · " +
            model +
            " · " +
            (passes(r) ? "评审通过" : "暂停合入"),
          sha,
          plain(r.summary),
          manual
            ? "敏感路径需要人工合入。"
            : p.user.id === owner
              ? "CI 和合入条件满足后自动 squash。"
              : "等待 lvyufeng 评论 /automerge 授权本次提交。",
          ...r.findings.map(
            (f) =>
              "**" +
              f.severity +
              "** " +
              plain(f.path) +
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
        (c) => c.name === target.check && c.app.id === 15368,
      );
      if (!logic) continue;
      const runs = await get(
        "/actions/workflows/" + target.workflow + "/runs",
        {
          event: "pull_request",
          head_sha: sha,
          per_page: 100,
        },
      );
      const run = runs.workflow_runs.find(
        (r) =>
          r.head_branch === p.head.ref &&
          r.head_repository?.id === p.head.repo.id,
      );
      if (!run || run.check_suite_id !== logic.check_suite.id) continue;
      const status = await get("/commits/" + sha + "/status");
      if (!green(p, checks, run, status, target)) continue;
      const data = await gh.graphql(
        `query($n:Int!,$name:String!){repository(owner:"flagos-ai",name:$name){pullRequest(number:$n){reviewDecision reviewThreads(first:100){pageInfo{hasNextPage} nodes{isResolved comments(first:1){nodes{author{login}}}}}}}}`,
        { n, name: target.repo.split("/")[1] },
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
        !green(q, latestChecks, run, latestStatus, target)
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
