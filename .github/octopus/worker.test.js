import test from "node:test";
import assert from "node:assert/strict";
import { processRepo } from "./worker.js";
import { owner, repo } from "./policy.js";
async function fixture({
  author = owner,
  change = false,
  blocked = false,
  grant = false,
  hold = false,
  cached = false,
  fake = false,
  phase = "both",
  targeted = false,
  stateKey,
  legacy = false,
  marker = "pass",
  submitted = "2024",
  fail = false,
  writes = [],
} = {}) {
  const p = {
    number: 4,
    updated_at: "2026",
    created_at: "2026",
    head: { sha: "abc", ref: "topic", repo: { id: 11 } },
    changed_files: 1,
    user: { id: author },
    mergeable: true,
    mergeable_state: "clean",
    state: "open",
    draft: false,
    base: { repo: { id: 1517757071 }, sha: "main", ref: "main" },
    labels: [],
  };
  const checks = {
    total_count: 1,
    check_runs: [
      {
        name: "logic",
        app: { id: 15368 },
        check_suite: { id: 3 },
        head_sha: "abc",
        status: "completed",
        conclusion: "success",
      },
    ],
  };
  const run = {
    workflow_id: 474044114,
    check_suite_id: 3,
    event: "pull_request",
    head_sha: "abc",
    head_branch: "topic",
    head_repository: { id: 11 },
    status: "completed",
    conclusion: "success",
  };

  let reads = 0,
    comments = 0;
  const gh = {
    graphql: async () => ({
      repository: {
        pullRequest: {
          reviewDecision: null,
          reviewThreads: { pageInfo: { hasNextPage: false }, nodes: [] },
        },
      },
    }),
    request: async (route, payload) => {
      const path = route.replace("/repos/" + repo, "");
      if (!path.startsWith("GET")) {
        writes.push([path, payload]);
        return { data: { merged: true } };
      }
      if (path === "GET /pulls/4" && ++reads === 4 && change)
        return { data: { ...p, head: { ...p.head, sha: "new" } } };
      const data = {
        "GET /pulls": [p],
        "GET /pulls/4": p,
        "GET /pulls/4/files": [
          { filename: "app.js", patch: "+abc", additions: 1, deletions: 0 },
        ],
        "GET /pulls/4/reviews": cached
          ? [
              {
                user: { login: fake ? "stranger" : "app[bot]", type: "Bot" },
                state: "COMMENTED",
                commit_id: "abc",
                submitted_at: submitted,
                body:
                  "<!-- octopus:" +
                  (legacy ? "v1" : "v2") +
                  ":abc:main:0:deepseek-v4.1-flash:" +
                  marker +
                  " -->",
              },
            ]
          : [],
        "GET /commits/abc/check-runs": checks,
        "GET /commits/abc/status": { total_count: 0 },
        "GET /actions/workflows/474044114/runs": { workflow_runs: [run] },
      };
      if (path === "GET /issues/4/comments")
        return {
          data:
            grant || (hold && ++comments === 2)
              ? [
                  {
                    user: { id: owner },
                    body: grant ? "/automerge" : "/hold",
                    created_at: "2025",
                    updated_at: "2025",
                  },
                ]
              : [],
        };
      return { data: data[path] };
    },
  };
  await processRepo({
    gh,
    phase,
    numbers: targeted ? [4] : undefined,
    stateKey,
    install: { app_slug: "app" },
    since: "2020",
    review: fail
      ? async () => {
          throw Error("private provider data");
        }
      : async () => ({
          summary: "ok",
          verdict: blocked ? "block" : "pass",
          findings: [],
        }),
  });
  return writes;
}
test("squash exact reviewed SHA only after all gates", async () => {
  for (const opts of [{}])
    assert.deepEqual((await fixture(opts))[1], [
      "PUT /pulls/4/merge",
      { sha: "abc", merge_method: "squash" },
    ]);
  for (const opts of [
    { author: 5 },
    { change: true },
    { blocked: true },
    { hold: true },
  ]) {
    const writes = await fixture(opts);
    assert.deepEqual(
      writes.map((w) => w[0]),
      ["POST /pulls/4/reviews"],
    );
  }
});

test("fresh runners reuse only authentic review and require subsequent owner grant", async () => {
  assert.deepEqual(
    (await fixture({ author: 5, grant: true, cached: true })).map((w) => w[0]),
    ["PUT /pulls/4/merge"],
  );
  for (const opts of [{ cached: true, fake: true }, { cached: false }])
    assert.deepEqual(
      (await fixture({ author: 5, grant: true, ...opts })).map((w) => w[0]),
      ["POST /pulls/4/reviews"],
    );
  assert.deepEqual(await fixture({ author: 5, cached: true }), []);
});
test("transient errors never merge and retry without duplicating notices", async () => {
  const writes = [];
  await assert.rejects(fixture({ fail: true, writes }), /incomplete/);
  assert.equal(writes.length, 1);
  assert.match(writes[0][1].body, /:error -->/);
  assert.doesNotMatch(writes[0][1].body, /private/);
  const failed = { cached: true, marker: "error" };
  await assert.rejects(
    fixture({ ...failed, fail: true, writes }),
    /incomplete/,
  );
  assert.equal(writes.length, 1);
  assert.deepEqual(
    await fixture({ ...failed, submitted: new Date().toISOString() }),
    [],
  );
  assert.deepEqual(await fixture({ cached: true, marker: "block" }), []);
  assert.deepEqual(
    (await fixture(failed)).map((w) => w[0]),
    ["POST /pulls/4/reviews", "PUT /pulls/4/merge"],
  );
  assert.equal(
    (await fixture({ ...failed, author: 5, grant: true })).length,
    1,
  );
});
test("GitHub status and failure notices use English", async () => {
  const writes = [];
  await assert.rejects(fixture({ fail: true, writes }), /incomplete/);
  assert.match(writes[0][1].body, /could not complete the review/);
  for (const [opts, message] of [
    [{}, /Review passed.*squash and merge/s],
    [{ author: 5 }, /authorize this commit/],
    [{ blocked: true }, /Merge paused.*blocking issues/s],
  ]) {
    const body = (await fixture(opts))[0][1].body;
    assert.match(body, message);
    assert.doesNotMatch(body, /\p{Script=Han}/u);
  }
});
test("production review phase can publish but cannot merge", async () => {
  const writes = await fixture({
    phase: "review",
    targeted: true,
    stateKey: "state-key",
  });
  assert.deepEqual(
    writes.map((x) => x[0]),
    ["POST /pulls/4/reviews", "POST /issues/4/comments"],
  );
  assert.match(writes[1][1].body, /octopus:data:/);
});
test("production merge phase never starts a review or promotes a legacy review", async () => {
  const opts = { phase: "merge", targeted: true };
  assert.deepEqual(await fixture(opts), []);
  assert.deepEqual(await fixture({ ...opts, cached: true, legacy: true }), []);
  assert.deepEqual(await fixture({ ...opts, cached: true, author: 6 }), []);
  assert.deepEqual(
    (await fixture({ ...opts, cached: true })).map((w) => w[0]),
    ["PUT /pulls/4/merge"],
  );
});
