import { z } from "zod";
export const owner = 12846585;
export const repo = "flagos-ai/FlagDive";
export const model = "deepseek-v4.1-flash";
// Catch regressions to Chinese prose without restricting repository paths.
export const reviewText = z
  .string()
  .trim()
  .min(1)
  .max(1500)
  .regex(/[a-z]/i)
  .refine((text) => !/\p{Script=Han}/u.test(text));
export const result = z.strictObject({
  complete: z.boolean().optional(),
  verdict: z.enum(["pass", "block"]),
  summary: reviewText,
  findings: z
    .array(
      z.strictObject({
        severity: z.enum(["P0", "P1", "P2"]),
        path: z.string().min(1),
        line: z.number().int().positive(),
        body: reviewText,
      }),
    )
    .max(20),
});
export function passes(review) {
  return (
    review.complete !== false &&
    review.verdict === "pass" &&
    !review.findings.some((f) => f.severity !== "P2")
  );
}
export function commands(comments, since, observed, author) {
  let hold = false,
    grant = false,
    retry = 0;
  for (const c of comments) {
    if (
      c.user?.id !== owner ||
      c.created_at <= since ||
      c.updated_at !== c.created_at
    )
      continue;
    const cmd = c.body.trim();
    if (cmd === "/hold") {
      hold = true;
      grant = false;
    }
    if (cmd === "/resume") hold = false;
    if (cmd === "/automerge" && c.created_at > observed && !hold) grant = true;
    if (["/review", "/review full", "/review retry"].includes(cmd))
      retry = c.id;
  }
  return { hold, allowed: !hold && (author === owner || grant), retry };
}
export function eligible(p) {
  return (
    p.state === "open" &&
    p.draft === false &&
    p.base.repo.id === 1517757071 &&
    p.base.ref === "main" &&
    !p.labels.some((l) =>
      ["do-not-merge", "needs-human", "wip"].includes(l.name.toLowerCase()),
    )
  );
}
export function green(p, checks, run, status) {
  return (
    p.mergeable === true &&
    p.mergeable_state === "clean" &&
    checks.total_count === checks.check_runs.length &&
    checks.check_runs.every(
      (c) =>
        c.head_sha === p.head.sha &&
        c.conclusion === "success" &&
        c.status === "completed",
    ) &&
    checks.check_runs.some(
      (c) =>
        c.name === "logic" &&
        c.app.id === 15368 &&
        c.check_suite.id === run.check_suite_id,
    ) &&
    run.workflow_id === 474044114 &&
    run.event === "pull_request" &&
    run.head_sha === p.head.sha &&
    run.head_branch === p.head.ref &&
    run.head_repository.id === p.head.repo.id &&
    run.status === "completed" &&
    run.conclusion === "success" &&
    (status.total_count === 0 || status.state === "success")
  );
}
export function validateFiles(p, files) {
  if (!files.length || files.length !== p.changed_files || files.length > 300)
    throw Error("file count");
  for (const f of files) {
    if (
      !f.patch ||
      f.patch.split("\n").filter((l) => l.startsWith("+")).length !==
        f.additions ||
      f.patch.split("\n").filter((l) => l.startsWith("-")).length !==
        f.deletions
    )
      throw Error("incomplete patch");
  }
}
export function sensitive(files) {
  return files.some((f) =>
    [f.filename, f.previous_filename].some(
      (path) =>
        path &&
        /(^|\/)(\.github\/|SECURITY\.md$|auth\/|permissions\/)/i.test(path),
    ),
  );
}
