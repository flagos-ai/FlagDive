import test from "node:test";
import assert from "node:assert/strict";
import { plan } from "./plan.js";
import {
  addedLines,
  annotate,
  checkpoint,
  restore,
  contextFor,
} from "./evidence.js";
import { review } from "./review.js";
import { owner, passes } from "./policy.js";

const file = {
  filename: "a.js",
  patch: "@@ -2,2 +2,2 @@\n context\n-old\n+new",
};
const finding = {
  severity: "P1",
  path: "a.js",
  line: 3,
  body: "New behavior breaks the caller.",
};
const initial = {
  verdict: "block",
  summary: "A possible regression",
  findings: [finding],
  complete: true,
};
const good = { verdict: "pass", summary: "No regression.", findings: [] };
const base = "https://example.invalid";
const output = (answer) =>
  Response.json({
    choices: [
      { finish_reason: "stop", message: { content: JSON.stringify(answer) } },
    ],
  });
const check = (status) => ({
  complete: true,
  decisions: [{ id: 0, status, reason: "Checked the old and new behavior." }],
});

test("comments select only their PR, fork CI matches repository, SHA and branch", async () => {
  const payload = {
    issue: { number: 7, pull_request: {} },
    comment: { body: "/review retry", user: { id: owner } },
  };
  assert.deepEqual(await plan("issue_comment", payload), [7]);
  payload.comment.user.id = 3;
  assert.deepEqual(await plan("issue_comment", payload), []);
  const run = {
    workflow_id: 474044114,
    event: "pull_request",
    head_sha: "abc",
    head_branch: "topic",
    head_repository: { id: 8 },
  };
  const pr = {
    number: 7,
    state: "open",
    draft: false,
    labels: [],
    updated_at: "2",
    base: { repo: { id: 1517757071 }, ref: "main" },
    head: { sha: "abc", ref: "topic", repo: { id: 8 } },
  };
  const list = async () => [
    pr,
    { ...pr, number: 8, head: { ...pr.head, repo: { id: 6 } } },
  ];
  assert.deepEqual(
    await plan("workflow_run", { workflow_run: run }, list, "1"),
    [7],
  );
  assert.deepEqual(
    await plan(
      "workflow_run",
      { workflow_run: { ...run, event: "push" } },
      list,
      "1",
    ),
    [],
  );
});
test("signed cache is scoped and tampering fails closed", () => {
  const state = { ids: ["x"], cache: { a: good } };
  const body = checkpoint(state, "key", "pr1");
  assert.deepEqual(restore(body, "key", "pr1"), state);
  assert.deepEqual(restore(body, "key", "pr2"), {});
  assert.deepEqual(restore(body, "other", "pr1"), {});
  assert.deepEqual(restore(body.slice(0, -5) + "x -->", "key", "pr1"), {});
});
test("only added lines are inline, exact duplicates preserve higher severity", () => {
  const patch = file.patch + "\n@@ -20 +30,2 @@\n keep\n+extra";
  assert.deepEqual([...addedLines(patch).keys()], [3, 31]);
  const results = annotate(
    [file],
    [
      { ...finding, severity: "P2" },
      finding,
      { ...finding, line: 2 },
      { ...finding, path: "unknown" },
    ],
  );
  assert.equal(results.length, 3);
  assert.equal(results.filter((f) => f.inline).length, 1);
  assert.equal(results[0].severity, "P1");
});
test("only request GitHub-provided blobs for bounded context", async () => {
  const ctx = await contextFor([{ ...file, sha: "123" }], async (path) => {
    assert.equal(path, "/git/blobs/123");
    return {
      size: 30,
      encoding: "base64",
      content: Buffer.from("function foo() {\n context\nnew\n}").toString(
        "base64",
      ),
    };
  });
  assert.match(ctx.get(file.filename), /function foo/);
});
test("P0 and P1 require complete independent verification, uncertainty blocks", async () => {
  for (const status of ["confirmed", "uncertain", "rejected", "pre-existing"]) {
    let calls = 0;
    const r = await review([file], "", {
      base,
      send: async (_, opts) => {
        const system = JSON.parse(opts.body).messages[0].content;
        if (++calls === 1) return output(initial);
        assert.match(system, /Independently audit/);
        return output(check(status));
      },
    });
    assert.equal(calls, 2);
    assert.equal(passes(r), ["rejected", "pre-existing"].includes(status));
  }
});
test("partial verification and failures cannot populate cache", async () => {
  for (const response of [
    { complete: true, decisions: [] },
    { complete: false, decisions: check("confirmed").decisions },
  ]) {
    const completed = {};
    let calls = 0;
    await assert.rejects(
      review([file], "", {
        base,
        completed,
        send: async () => output(++calls === 1 ? initial : response),
      }),
    );
    assert.deepEqual(completed, {});
  }
});
test("three concurrent batches, cache reuse and changed context invalidate a single batch", async () => {
  const files = Array.from({ length: 5 }, (_, i) => ({
    filename: i + ".js",
    patch: "+" + "a".repeat(9000),
  }));
  const completed = {};
  let calls = 0,
    active = 0,
    peak = 0;
  const send = async () => {
    calls++;
    peak = Math.max(peak, ++active);
    await new Promise((done) => setTimeout(done, 5));
    active--;
    return output(good);
  };
  await review(files, "", { base, send, completed });
  assert.equal(peak, 3);
  assert.equal(calls, 5);
  const r = await review(files, "", {
    base,
    send,
    cache: completed,
    context: new Map([["3.js", "new source"]]),
  });
  assert.equal(calls, 6);
  assert.equal(r.reused, 4);
});
test("retry after partial failure only requests remaining batch", async () => {
  const files = [file, { filename: "b", patch: "+" + "x".repeat(15950) }];
  const completed = {};
  let calls = 0;
  await assert.rejects(
    review(files, "", {
      base,
      completed,
      send: async () =>
        ++calls === 1 ? output(good) : new Response("", { status: 401 }),
    }),
  );
  assert.equal(Object.keys(completed).length, 1);
  const r = await review(files, "", {
    base,
    cache: completed,
    send: async () => output(good),
  });
  assert.equal(r.reused, 1);
});
test("changed readers provide context even when CSV and tests are separate batches", async () => {
  const files = [
    { filename: "verified-starts.csv" },
    { ...file, filename: "test.py", sha: "123" },
  ];
  const source =
    'with open("verified-starts.csv") as stream:\n  reader = csv.DictReader(stream)';
  const ctx = await contextFor(files, async () => ({
    encoding: "base64",
    size: source.length,
    content: Buffer.from(source).toString("base64"),
  }));
  assert.match(ctx.get("verified-starts.csv"), /DictReader/);
});
test("an incomplete first pass cannot be cleared by rejecting a finding", async () => {
  let calls = 0;
  const r = await review([file], "", {
    base,
    send: async () =>
      output(
        ++calls === 1 ? { ...initial, complete: false } : check("rejected"),
      ),
  });
  assert.equal(passes(r), false);
});
test("resource limits stop new model calls before a partial pass", async () => {
  let calls = 0;
  await assert.rejects(
    review([file], "", {
      base,
      maxCalls: 1,
      send: async () => {
        calls++;
        return output(initial);
      },
    }),
    /request limit/,
  );
  assert.equal(calls, 1);
  await assert.rejects(
    review([file], "", {
      base,
      maxMs: 0,
      send: async () => {
        calls++;
        return output(good);
      },
    }),
    /request limit/,
  );
  assert.equal(calls, 1);
});
test("timeout splits large patches, retry resumes at the missing child only", async () => {
  const files = [{ filename: "large", patch: "+a\n".repeat(2000) }];
  const completed = {};
  let calls = 0;
  await assert.rejects(
    review(files, "", {
      base,
      completed,
      send: async () => {
        calls++;
        if (calls === 1) throw new DOMException("timeout", "TimeoutError");
        return calls === 2 ? output(good) : new Response("", { status: 403 });
      },
    }),
    /403/,
  );
  const r = await review(files, "", {
    base,
    cache: completed,
    send: async () => {
      calls++;
      return output(good);
    },
  });
  assert.equal(calls, 4);
  assert.equal(r.reused, 1);
});
test("verifier timeout retries verification only and cannot authorize a partial review", async () => {
  let calls = 0;
  const r = await review([file], "", {
    base,
    send: async () => {
      calls++;
      if (calls === 1) return output(initial);
      if (calls === 2) return new Response("", { status: 524 });
      return output(check("uncertain"));
    },
  });
  assert.equal(calls, 3);
  assert.equal(passes(r), false);
});
