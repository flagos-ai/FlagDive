import { review } from "./review.js";
if (!process.env.OCTOPUS_API_KEY) throw Error("Missing reviewer key");
try {
  const result = await review(
    [{ filename: "example.js", patch: "@@ -1 +1 @@\n-return 1\n+return 1;" }],
    process.env.OCTOPUS_API_KEY,
  );
  console.log("Model returned a validated review", result.verdict);
} catch (error) {
  console.error("Model check failed", /^Octopus \d+$/.test(error.message) ? error.message : error.cause?.code || error.name);
  process.exitCode = 1;
}
