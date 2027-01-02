import test from "node:test";
import assert from "node:assert/strict";
import {
  commands,
  torch,
  eligible,
  green,
  owner,
  passes,
  result,
  sensitive,
  validateFiles,
} from "./policy.js";
const p = {
  head: { sha: "a", ref: "topic", repo: { id: 11 } },
  mergeable: true,
  mergeable_state: "clean",
  state: "open",
  draft: false,
  base: { repo: { id: 1517757071 }, ref: "main" },
  labels: [],
};
const run = {
  workflow_id: 474044114,
  check_suite_id: 3,
  event: "pull_request",
  head_sha: "a",
  head_branch: "topic",
  head_repository: { id: 11 },
  status: "completed",
  conclusion: "success",
};
const check = {
  name: "logic",
  app: { id: 15368 },
  check_suite: { id: 3 },
  head_sha: "a",
  status: "completed",
  conclusion: "success",
};
const ci = (r = {}, c = [check], s = { total_count: 0 }) =>
  green(p, { total_count: c.length, check_runs: c }, { ...run, ...r }, s);
const comment = (body, id = owner) => ({
  user: { id },
  body,
  created_at: "4",
  updated_at: "4",
  id: 10,
});
const grant = comment("/automerge");
test("only owner PR is automatic", () => {
  assert.ok(commands([], "1", "2", owner).allowed);
  assert.ok(!commands([], "1", "2", 42).allowed);
  assert.ok(commands([grant], "1", "2", 42).allowed);
  for (const c of [
    comment("/automerge", 42),
    { ...grant, updated_at: "5" },
    comment("text /automerge"),
  ])
    assert.ok(!commands([c], "1", "2", 42).allowed);
  assert.ok(!commands([grant], "1", "5", 42).allowed);
});
test("hold cancels grant", () => {
  assert.ok(
    !commands([grant, comment("/hold"), comment("/resume")], "1", "2", 42)
      .allowed,
  );
  assert.ok(!commands([comment("/hold")], "1", "2", owner).allowed);
});
test("only verified workflow on the same commit", () => {
  assert.ok(ci());
  for (const r of [
    { event: "push" },
    { head_sha: "b" },
    { workflow_id: 1 },
    { check_suite_id: 2 },
    { head_repository: { id: 3 } },
    { conclusion: "failure" },
  ])
    assert.ok(!ci(r));
  assert.ok(!ci({}, []));
  assert.ok(!ci({}, [{ ...check, app: { id: 1 } }]));
  assert.ok(!ci({}, [check, { ...check, conclusion: null }]));
  assert.ok(!ci({}, [check], { total_count: 1, state: "pending" }));
});
test("eligibility and sensitive paths", () => {
  assert.ok(eligible(p));
  for (const x of [
    { draft: true },
    { state: "closed" },
    { labels: [{ name: "needs-human" }] },
  ])
    assert.ok(!eligible({ ...p, ...x }));
  assert.ok(
    sensitive([
      { filename: "a", previous_filename: ".github/workflows/test.yml" },
    ]),
  );
});
test("incomplete or contradictory output cannot pass", () => {
  assert.throws(() => result.parse({ verdict: "pass" }));
  assert.ok(!passes({ verdict: "pass", findings: [{ severity: "P1" }] }));
  assert.ok(!passes({ verdict: "block", findings: [] }));
  assert.throws(() =>
    validateFiles({ changed_files: 1 }, [
      { patch: "+a", additions: 2, deletions: 0 },
    ]),
  );
});
test("Torch-FL requires successful hardware parity, even with optional jobs skipped", () => {
  const pr = { ...p, base: { ref: "main", repo: { id: torch.id } } };
  assert.ok(eligible(pr, torch));
  assert.ok(!eligible(pr));
  const valid = (gate, aux, workflow_id = torch.workflow) =>
    green(
      pr,
      {
        total_count: 2,
        check_runs: [
          { ...check, name: torch.check, conclusion: gate },
          { ...check, name: "optional", conclusion: aux },
        ],
      },
      { ...run, workflow_id },
      { total_count: 0 },
      torch,
    );
  assert.ok(valid("success", "skipped"));
  assert.ok(!valid("skipped", "success"));
  assert.ok(!valid("success", "failure"));
  assert.ok(!valid("success", "success", run.workflow_id));
});
