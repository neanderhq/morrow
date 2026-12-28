import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { extname } from "node:path";
import test from "node:test";
import { drizzle } from "drizzle-orm/node-postgres";
import type { Client } from "pg";

const origin = "http://localhost:3000";
const workspaceId = "00000000-0000-4000-8000-000000000001";
const targetId = "00000000-0000-4000-8000-000000000002";
const actorId = "fixture-admin";
const targetUserId = "fixture-target";
const membershipsAtLock = {
  demoted: { role: "recruiter", active: true },
  inactive: { role: "admin", active: false },
  authorized: { role: "admin", active: true },
};

function membershipFixture(action: string, actorAtLock: (typeof membershipsAtLock)[keyof typeof membershipsAtLock]) {
  const writes: string[] = [];
  const actorReads: string[] = [];
  let phase: "initial" | "transaction" | "locked" | "committed" = "initial";
  const client = {
    async query({ text }: { text: string }, params: unknown[]) {
      if (text.startsWith('select ') && text.includes('inner join "workspace"')) {
        assert.equal(phase, "initial");
        assert.deepEqual(params, [actorId, true, 1]);
        actorReads.push(phase);
        return { rows: [[actorId, "Fixture Admin", "admin@example.test", "admin", workspaceId, "Fixture Workspace"]] };
      }
      if (text === "begin") {
        phase = "transaction";
        return { rows: [] };
      }
      if (text === "select pg_advisory_xact_lock(hashtext('recruiting_admin_membership_changes'))") {
        assert.equal(phase, "transaction");
        phase = "locked";
        return { rows: [] };
      }
      if (text === "commit") {
        assert.equal(phase, "locked");
        phase = "committed";
        return { rows: [] };
      }
      if (text === "rollback") return { rows: [] };
      assert.equal(phase, "locked");
      if (text.startsWith('select ') && text.includes('from "workspace_member"')) {
        if (text.startsWith('select count(*)::int ')) {
          assert.deepEqual(params, action === "role"
            ? [workspaceId, "admin", true, targetUserId]
            : [workspaceId, "admin", true]);
          return { rows: [[action === "role" ? 1 : 2]] };
        }
        if (text.includes('"workspace_member"."user_id" =')) {
          assert.match(text, /"workspace_member"\."workspace_id" = \$2/);
          assert.match(text, /"workspace_member"\."active" = \$3/);
          assert.deepEqual(params, [actorId, workspaceId, true, 1]);
          // The locked read sees the current membership, independently of the initial session lookup.
          actorReads.push(phase);
          return { rows: actorAtLock.active ? [[actorAtLock.role]] : [] };
        }
        assert.deepEqual(params, [targetId, workspaceId, 1]);
        const timestamp = "2026-01-01T00:00:00.000Z";
        return { rows: [[targetId, workspaceId, targetUserId, "admin", action !== "reactivate", timestamp, timestamp]] };
      }
      if (text.startsWith('update "workspace_member"')) {
        assert.equal(params[0], action === "role" ? "interviewer" : action === "reactivate");
        assert.equal(params.at(-1), targetId);
        writes.push("membership update");
      } else if (text.startsWith('delete from "session"')) {
        assert.deepEqual(params, [targetUserId]);
        writes.push("session deletion");
      } else if (text.startsWith('insert into "audit_event"')) {
        assert.deepEqual(params.slice(0, 2), [workspaceId, actorId]);
        assert.ok(params.includes(targetId));
        writes.push("audit insert");
      } else {
        assert.fail(`Unexpected fixture query: ${text}`);
      }
      return { rows: [] };
    },
  };
  return { client: client as unknown as Client, writes, actorReads };
}

let fixture: ReturnType<typeof membershipFixture>;
export const getDb = () => drizzle({ client: fixture.client });
export const getSessionUserId = async () => actorId;

test("staff membership routes require an active Admin after acquiring the transaction lock", async (t) => {
  const previousOrigin = process.env.BETTER_AUTH_URL;
  process.env.BETTER_AUTH_URL = origin;
  t.after(() => {
    if (previousOrigin === undefined) delete process.env.BETTER_AUTH_URL;
    else process.env.BETTER_AUTH_URL = previousOrigin;
  });
  const routes = new URL("../app/api/staff/", import.meta.url).href;
  const server = new URL("../server/", import.meta.url).href;
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if ((context.parentURL?.startsWith(routes) && specifier.endsWith("/server/db")) ||
          (context.parentURL === `${server}access.ts` && ["./db", "./auth"].includes(specifier))) {
        return { url: import.meta.url, shortCircuit: true };
      }
      if (context.parentURL === `${server}access.ts` && specifier === "next/headers") {
        return nextResolve("next/headers.js", context);
      }
      if ((context.parentURL?.startsWith(routes) || context.parentURL?.startsWith(server)) &&
          specifier.startsWith(".") && !extname(specifier)) {
        return nextResolve(`${specifier}.ts`, context);
      }
      return nextResolve(specifier, context);
    },
  });
  t.after(() => hooks.deregister());

  const handlers = {
    role: (await import("../app/api/staff/[id]/role/route.ts")).PATCH,
    deactivate: (await import("../app/api/staff/[id]/deactivate/route.ts")).POST,
    reactivate: (await import("../app/api/staff/[id]/reactivate/route.ts")).POST,
  };
  for (const [action, handler] of Object.entries(handlers)) {
    for (const [state, actorAtLock] of Object.entries(membershipsAtLock)) {
      await t.test(`${action} with ${state} actor at the lock`, async () => {
        fixture = membershipFixture(action, actorAtLock);
        const request = new Request(`${origin}/api/staff/${targetId}/${action}`, {
          method: action === "role" ? "PATCH" : "POST",
          headers: { origin, "content-type": "application/json" },
          body: action === "role" ? JSON.stringify({ role: "interviewer" }) : undefined,
        });
        const response = await handler(request, { params: Promise.resolve({ id: targetId }) });
        assert.deepEqual(fixture.actorReads, ["initial", "locked"]);
        if (state === "authorized") {
          assert.equal(response.status, 200);
          assert.deepEqual(fixture.writes, action === "role"
            ? ["membership update", "audit insert"]
            : ["membership update", "session deletion", "audit insert"]);
        } else {
          assert.equal(response.status, 403);
          assert.deepEqual(fixture.writes, []);
        }
      });
    }
  }
});
