import { test } from "node:test";
import assert from "node:assert/strict";
import { batchesFor, review, diagnostic } from "./review.js";
import { passes } from "./policy.js";
const files = [{ filename: "a", patch: "@@ -1 +1 @@\n-a\n+b" }];
const pass = JSON.stringify({ verdict: "pass", summary: "ok", findings: [] });
const block = JSON.stringify({
  verdict: "block",
  summary: "issue",
  findings: [],
});
function mock(outputs) {
  const requests = [];
  const formats = [];
  const send = async (_, opts) => {
    const q = JSON.parse(opts.body);
    assert.equal(q.max_tokens, 32768);
    formats.push(q.response_format?.type);
    requests.push(q.messages[1].content);
    const next = outputs.shift();
    if (next === null) return new Response("");
    return Response.json({
      choices: [
        {
          finish_reason: next === "length" ? "length" : "stop",
          message: { content: next },
        },
      ],
    });
  };
  return {
    requests,
    formats,
    run: () => review(files, "test", { send, base: "https://example.invalid" }),
  };
}
test("retry two empty responses including an empty body", async () => {
  const m = mock([" ", null, pass]);
  assert.ok(passes(await m.run()));
  assert.equal(m.requests.length, 3);
  assert.equal(new Set(m.requests).size, 1);
});
test("stop after three empty responses", async () => {
  const m = mock(["", "", "", pass]);
  await assert.rejects(m.run, /empty response/);
  assert.equal(m.requests.length, 3);
});
test("truncation splits one file and retains a blocking child", async () => {
  const m = mock(["length", pass, block]);
  assert.equal(passes(await m.run()), false);
  assert.equal(
    m.requests
      .slice(1)
      .map((s) => JSON.parse(s).patch)
      .join(""),
    files[0].patch,
  );
});
test("partial results never pass", async () => {
  await assert.rejects(
    mock(["length", pass, "bad", "bad", "bad"]).run,
    SyntaxError,
  );
  await assert.rejects(mock(["length", "length"]).run, /indivisible/);
});
test("batch limits include escaped JSON and separators and preserve line numbers", () => {
  const patch = "@@ -8,1 +8,2001 @@\n-old\n" + '+line "two"\n'.repeat(2000);
  const batches = batchesFor([{ filename: "a", patch }, ...files]);
  assert.ok(batches.length > 1);
  for (const parts of batches)
    assert.ok(parts.map((p) => JSON.stringify(p)).join("\n").length <= 16000);
  assert.equal(
    batches
      .flat()
      .map((p) => p.patch)
      .join(""),
    patch + files[0].patch,
  );
  assert.equal(
    batches[1][0].startLine,
    8 + batches[0][0].patch.split("\n").filter((l) => l.startsWith("+")).length,
  );
});
test("diagnostics exclude provider output", () => {
  assert.equal(diagnostic(new SyntaxError("secret")), "invalid JSON");
  assert.equal(diagnostic(Error("Octopus 401")), "Octopus 401");
  assert.ok(!diagnostic(Error("secret")).includes("secret"));
});
test("retry changes provider mode but still requires a single validated object", async () => {
  const m = mock(["", "```json\n" + pass + "\n```"]);
  assert.ok(passes(await m.run()));
  assert.deepEqual(m.formats, ["json_object", undefined]);
  await assert.rejects(mock(["", "{}", "prefix " + pass]).run, SyntaxError);
});
test("English prose is required for summaries and inline findings, not file paths", async () => {
  const finding = {
    severity: "P2",
    path: "示例.js",
    line: 1,
    body: "Check the fallback.",
  };
  const reply = (summary, body) =>
    JSON.stringify({
      verdict: "pass",
      summary,
      findings: [{ ...finding, body }],
    });
  const m = mock([
    reply("评审通过", finding.body),
    reply("Review complete", "检查 fallback"),
    reply("Review complete", finding.body),
  ]);
  const r = await m.run();
  assert.equal(m.requests.length, 3);
  assert.deepEqual(r.findings, [finding]);
});
