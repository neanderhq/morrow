import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { extname } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { drizzle } from "drizzle-orm/node-postgres";
import { Client } from "pg";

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

let routeClient: Client;
export const getDb = () => drizzle({ client: routeClient });
export const getSessionUserId = async () => actorId;

async function checkPostgresCommitBoundary(deactivate: (request: Request, context: { params: Promise<{ id: string }> }) => Promise<Response>) {
  const otherAdminId = "staff-fixture-other-admin";
  const connectionString = process.env.NEANDER_TEMPLATE_TEST_DATABASE_URL;
  assert.ok(connectionString, "Select a disposable test database");
  assert.equal(connectionString, process.env.DATABASE_URL);
  assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(new URL(connectionString).hostname));
  const options = { connectionString, connectionTimeoutMillis: 5000, statement_timeout: 15000 };
  const fixtureDb = new Client(options);
  const requestDb = new Client(options);
  let seeded = false;
  let response: Promise<Response> | undefined;

  const snapshot = async () => ({
    target: (await fixtureDb.query("SELECT * FROM workspace_member WHERE id = $1", [targetId])).rows,
    sessions: (await fixtureDb.query('SELECT * FROM "session" WHERE user_id IN ($1, $2) ORDER BY id', [actorId, targetUserId])).rows,
    audit: (await fixtureDb.query("SELECT * FROM audit_event WHERE workspace_id = $1 ORDER BY id", [workspaceId])).rows,
  });

  try {
    await fixtureDb.connect();
    await requestDb.connect();
    routeClient = requestDb;
    await fixtureDb.query("BEGIN");
    assert.equal((await fixtureDb.query("SELECT id FROM workspace LIMIT 1")).rowCount, 0, "Use a clean disposable database");
    await fixtureDb.query("INSERT INTO workspace (id, name) VALUES ($1, 'Staff regression fixture')", [workspaceId]);
    await fixtureDb.query(`INSERT INTO "user" (id, name, email) VALUES
      ($1, 'Fixture Actor', 'fixture-actor@example.test'), ($2, 'Fixture Target', 'fixture-target@example.test'),
      ($3, 'Fixture Admin', 'fixture-other-admin@example.test')`, [actorId, targetUserId, otherAdminId]);
    await fixtureDb.query(`INSERT INTO workspace_member (workspace_id, user_id, role, id) VALUES
      ($1, $2, 'admin', gen_random_uuid()), ($1, $3, 'interviewer', $4), ($1, $5, 'admin', gen_random_uuid())`,
    [workspaceId, actorId, targetUserId, targetId, otherAdminId]);
    await fixtureDb.query(`INSERT INTO "session" (id, token, user_id, expires_at, updated_at) VALUES
      ('staff-fixture-actor', 'fixture-actor-token', $1, now() + interval '1 hour', now()),
      ('staff-fixture-target', 'fixture-target-token', $2, now() + interval '1 hour', now())`, [actorId, targetUserId]);
    await fixtureDb.query("COMMIT");
    seeded = true;
    const before = await snapshot();
    const { rows: [{ pid }] } = await requestDb.query<{ pid: number }>("SELECT pg_backend_pid() AS pid");

    await fixtureDb.query("BEGIN");
    await fixtureDb.query("SELECT pg_advisory_xact_lock(hashtext('recruiting_admin_membership_changes'))");
    response = deactivate(new Request(`${origin}/api/staff/${targetId}/deactivate`, {
      method: "POST", headers: { origin },
    }), { params: Promise.resolve({ id: targetId }) });
    void response.catch(() => {});
    // Observe a real lock wait before committing the fixture's role change.
    const deadline = performance.now() + 10000;
    for (;;) {
      const { rows: [{ waiting }] } = await fixtureDb.query<{ waiting: boolean }>(
        "SELECT pg_backend_pid() = ANY(pg_blocking_pids($1)) AS waiting", [pid],
      );
      if (waiting) break;
      assert.ok(performance.now() < deadline, "Expected the route transaction to wait on the fixture lock");
      await delay(25);
    }
    assert.equal((await fixtureDb.query("UPDATE workspace_member SET role = 'recruiter' WHERE workspace_id = $1 AND user_id = $2", [workspaceId, actorId])).rowCount, 1);
    await fixtureDb.query("COMMIT");

    assert.equal((await response).status, 403);
    assert.deepEqual(await snapshot(), before);
    assert.deepEqual((await fixtureDb.query("SELECT role, active FROM workspace_member WHERE workspace_id = $1 AND user_id = $2", [workspaceId, actorId])).rows,
      [{ role: "recruiter", active: true }]);
  } finally {
    try {
      await fixtureDb.query("ROLLBACK").catch(() => {});
      await response?.catch(() => {});
      if (seeded) {
        await fixtureDb.query("DELETE FROM workspace WHERE id = $1", [workspaceId]);
        await fixtureDb.query('DELETE FROM "user" WHERE id IN ($1, $2, $3)', [actorId, targetUserId, otherAdminId]);
      }
    } finally {
      await Promise.all([fixtureDb.end(), requestDb.end()]);
    }
  }
}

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
        const fixture = membershipFixture(action, actorAtLock);
        routeClient = fixture.client;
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
  if (process.env.MORROW_TEST_STAFF_POSTGRES === "1") {
    await t.test("PostgreSQL rejects staff deactivation after a committed Admin revocation", async () => {
      await checkPostgresCommitBoundary(handlers.deactivate);
    });
  }
});
