import test from "node:test";
import assert from "node:assert/strict";
import { scopedClient } from "./scope.js";
import { dive, torch } from "./policy.js";
test("request one repository per token and reject expanded scopes", async () => {
  for (const target of [dive, torch]) {
    let count = 1;
    const app = {
      octokit: {
        request: async () => ({
          data: {
            account: { login: "flagos-ai" },
            repository_selection: "selected",
            id: 123,
            app_slug: "bot",
          },
        }),
        auth: async (opts) => {
          assert.deepEqual(opts.repositoryIds, [target.id]);
          return { token: "mock" };
        },
        constructor: class {
          async request() {
            return {
              data: {
                total_count: count,
                repositories: [{ id: target.id, full_name: target.repo }],
              },
            };
          }
        },
      },
    };
    await scopedClient(app, target);
    count = 2;
    await assert.rejects(scopedClient(app, target), /scope/);
  }
});
