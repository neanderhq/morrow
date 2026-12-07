import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { registerHooks } from "node:module";
import { extname } from "node:path";
import test from "node:test";
import { drizzle } from "drizzle-orm/node-postgres";
import type { Client } from "pg";

const code = randomBytes(32).toString("base64url");
const codeHash = createHash("sha256").update(code).digest("hex");
const users: unknown[] = [];
const workspaces: unknown[] = [];
const memberships: unknown[] = [];
const enrollments: unknown[] = [];
let provisioned = false;
let locked = false;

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
    assert.ok(locked);
    if (text.startsWith('select ') && text.includes('from "workspace"')) {
      return { rows: workspaces.map(() => ["workspace-id"]) };
    }
    if (text.startsWith('delete from "verification"')) {
      assert.equal(params[1], "morrow:workspace-setup");
      assert.match(text, /"expires_at" > \$\d+/);
      assert.match(text, /"expires_at" <= .*"created_at" \+ interval '15 minutes'/);
      if (!provisioned || params[0] !== codeHash) return { rows: [] };
      provisioned = false;
      return { rows: [[codeHash]] };
    }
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
export const enrollmentId = () => "admin-id";
export async function enrollPassword(identity: unknown) {
  assert.ok(locked);
  assert.equal(provisioned, false);
  enrollments.push(identity);
}

test("workspace setup claims deployment authorization before enrollment or writes", async (t) => {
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
          ["../../../server/auth", "../../../server/db"].includes(specifier)) {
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
  const setup = (setupCode?: string) => POST(new Request(`${origin}/api/setup`, {
    method: "POST",
    headers: { origin, "content-type": "application/json" },
    body: JSON.stringify({
      workspaceName: "Test workspace", name: "Test Admin", email: "admin@example.test",
      password: randomBytes(16).toString("hex"), setupCode,
    }),
  }));

  assert.equal((await setup(code)).status, 403);
  provisioned = true;
  assert.equal((await setup()).status, 403);
  assert.equal((await setup(randomBytes(32).toString("base64url"))).status, 403);
  assert.deepEqual([enrollments, users, workspaces, memberships], [[], [], [], []]);

  assert.equal((await setup(code)).status, 201);
  assert.equal((await setup(code)).status, 400);
  assert.equal(enrollments.length, 1);
  assert.deepEqual(users, ["admin-id"]);
  assert.deepEqual(workspaces, ["Test workspace"]);
  assert.deepEqual(memberships, [["workspace-id", "admin-id", "admin"]]);
});
