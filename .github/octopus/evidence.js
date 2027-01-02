import { createHash, createHmac } from "node:crypto";
import { deflateRawSync, inflateRawSync } from "node:zlib";

export const hash = (value) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
export const statusHeader = "<!-- octopus:status:v2 -->";

// Only include data already suitable for a public review. No prompts, source
// files or credentials. Bind checkpoints to this PR and authenticate edits.
export function checkpoint(state, key, scope) {
  if (!key) return "";
  const payload = deflateRawSync(JSON.stringify(state)).toString("base64");
  if (payload.length > 43000) return "";
  const tag = createHmac("sha256", key)
    .update(scope + ":" + payload)
    .digest("hex");
  return "\n<!-- octopus:data:" + tag + ":" + payload + " -->";
}
export function restore(body, key, scope) {
  const m = body?.match(
    /\n<!-- octopus:data:([a-f0-9]{64}):([A-Za-z0-9+/=]+) -->$/,
  );
  if (!m || !key) return {};
  const tag = createHmac("sha256", key)
    .update(scope + ":" + m[2])
    .digest("hex");
  if (tag !== m[1]) return {};
  try {
    return JSON.parse(
      inflateRawSync(Buffer.from(m[2], "base64"), { maxOutputLength: 2000000 }),
    );
  } catch {
    return {};
  }
}

export function addedLines(patch) {
  const lines = new Map();
  let line;
  for (const text of patch.split("\n")) {
    const h = text.match(/^@@ -\d+(?:,\d+)? \+(\d+)/);
    if (h) line = Number(h[1]);
    else if (line !== undefined) {
      if (text.startsWith("+")) lines.set(line++, text.slice(1));
      else if (text.startsWith(" ")) line++;
    }
  }
  return lines;
}
export function annotate(files, findings) {
  const paths = new Map(files.map((f) => [f.filename, addedLines(f.patch)]));
  const unique = new Map();
  for (const f of findings) {
    const line = paths.get(f.path)?.get(f.line);
    const id = hash([
      f.path,
      line?.trim() || f.line,
      f.body.toLowerCase().replace(/\s+/g, " ").trim(),
    ]).slice(0, 20);
    if (!unique.has(id) || unique.get(id).severity > f.severity)
      unique.set(id, { ...f, id, inline: line !== undefined });
  }
  return [...unique.values()].sort((a, b) =>
    a.severity.localeCompare(b.severity),
  );
}

// Context windows use the exact PR blob, never the current branch tip.
// Blob IDs come from GitHub's files API, not model-supplied file paths.
export async function contextFor(files, get) {
  const result = new Map();
  const sources = [];
  for (const f of files
    .filter(
      (f) =>
        f.sha &&
        f.status !== "removed" &&
        /\.(?:[cm]?[jt]sx?|py|swift|sh|ya?ml)$/.test(f.filename),
    )
    .slice(0, 24)) {
    try {
      const blob = await get("/git/blobs/" + f.sha);
      if (blob.encoding !== "base64" || blob.size > 512000) continue;
      const lines = Buffer.from(blob.content, "base64")
        .toString("utf8")
        .split("\n");
      sources.push({ path: f.filename, lines });
      const windows = [];
      let end = 0;
      for (const h of f.patch.matchAll(
        /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))?/gm,
      )) {
        const start = Number(h[1]) - 1;
        const after = start + Number(h[2] ?? 1);
        const from = Math.max(0, end, start - 15);
        if (from < start)
          windows.push([from + 1, lines.slice(from, start).join("\n")]);
        windows.push([after + 1, lines.slice(after, after + 8).join("\n")]);
        end = after + 8;
        if (windows.length >= 8) break;
      }
      result.set(f.filename, JSON.stringify(windows).slice(0, 2400));
    } catch (error) {
      if (![404, 409, 422].includes(error.status)) throw error;
    }
  }
  // A changed test or caller can supply direct evidence for another batch.
  for (const { filename } of files) {
    const leaf = filename.split("/").at(-1);
    if (leaf.length < 4) continue;
    const mentions = [];
    for (const { path, lines } of sources) {
      if (path === filename) continue;
      const index = lines.findIndex((line) => line.includes(leaf));
      if (index < 0) continue;
      const first = Math.max(0, index - 2);
      mentions.push([
        path,
        first + 1,
        lines
          .slice(first, index + 6)
          .join("\n")
          .slice(0, 700),
      ]);
      if (mentions.length === 2) break;
    }
    if (mentions.length)
      result.set(
        filename,
        JSON.stringify({ references: mentions, nearby: result.get(filename) }),
      );
  }
  return result;
}
