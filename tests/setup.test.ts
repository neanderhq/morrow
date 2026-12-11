import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { extname } from "node:path";
import test from "node:test";
import { drizzle } from "drizzle-orm/node-postgres";
import type { Client } from "pg";

let locked = false;
const users: unknown[] = [];
const workspaces: unknown[] = [];
const memberships: unknown[] = [];

const client = {
  async query({ text }: { text: string }, params: unknown[]) {
    if (text === "begin") return { rows: [] };
    if (text === "commit" || text === "rollback") {
      locked = false;
      return { rows: [] };
    }
    if (text.includes("pg_advisory_xact_lock(hashtext('recruiting_workspace_bootstrap'))")) {
      locked = true;
      return { rows: [] };
    }
    if (text.startsWith('select ') && text.includes('from "workspace"')) {
      return { rows: workspaces.map(() => ["workspace-id"]) };
    }
    assert.ok(locked);
    if (text.startsWith('insert into "user"')) {
      users.push(params[0]);
    } else if (text.startsWith('insert into "workspace"')) {
      workspaces.push(params[0]);
      return { rows: [["workspace-id"]] };
    } else if (text.startsWith('insert into "workspace_member"')) {
      memberships.push(params);
    } else {
      assert.fail(`Unexpected query: ${text}`);
    }
    return { rows: [] };
  },
};

export const getDb = () => drizzle({ client: client as unknown as Client });
export class PublisherSetupError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
const publisherEmail = "admin@example.test";
export function sendPublisherLink() {}
export async function enrollPublisher(email: string, _password: string, code: string) {
  assert.ok(locked);
  if (email !== publisherEmail) throw new PublisherSetupError(403, "Wrong publisher");
  if (code !== "verified-email-link") throw new PublisherSetupError(401, "Invalid link");
  return "admin-id";
}

test("workspace setup claims the verified publisher once while holding the workspace lock", async (t) => {
  const origin = "http://localhost:3000";
  const previousOrigin = process.env.BETTER_AUTH_URL;
  process.env.BETTER_AUTH_URL = origin;
  t.after(() => {
    if (previousOrigin === undefined) delete process.env.BETTER_AUTH_URL;
    else process.env.BETTER_AUTH_URL = previousOrigin;
  });
  const route = new URL("../app/api/setup/route.ts", import.meta.url).href;
  const server = new URL("../server/", import.meta.url).href;
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (context.parentURL === route &&
          ["../../../server/publisher", "../../../server/db"].includes(specifier)) {
        return { url: import.meta.url, shortCircuit: true };
      }
      if ((context.parentURL === route || context.parentURL?.startsWith(server)) &&
          specifier.startsWith(".") && !extname(specifier)) {
        return nextResolve(`${specifier}.ts`, context);
      }
      return nextResolve(specifier, context);
    },
  });
  t.after(() => hooks.deregister());
  const { POST } = await import("../app/api/setup/route.ts");
  const setup = (overrides: Record<string, unknown> = {}) => POST(new Request(`${origin}/api/setup`, {
    method: "POST",
    headers: { origin, "content-type": "application/json" },
    body: JSON.stringify({
      workspaceName: "Test workspace", name: "Test Admin", email: publisherEmail,
      password: "A fictional workspace password", code: "verified-email-link", ...overrides,
    }),
  }));
  assert.equal((await setup({ action: "send-link", code: undefined })).status, 200);
  assert.equal((await setup({ code: undefined })).status, 401);
  assert.equal((await setup({ code: "invalid" })).status, 401);
  assert.equal((await setup({ email: "different@example.test" })).status, 403);
  assert.deepEqual([users, workspaces, memberships], [[], [], []]);
  assert.equal((await setup()).status, 201);
  assert.equal((await setup()).status, 409);
  assert.equal((await setup({ action: "send-link" })).status, 409);
  assert.deepEqual(users, ["admin-id"]);
  assert.deepEqual(workspaces, ["Test workspace"]);
  assert.deepEqual(memberships, [["workspace-id", "admin-id", "admin"]]);
});
