import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { extname } from "node:path";
import test from "node:test";
import { drizzle } from "drizzle-orm/pg-proxy";
import type { ActiveMember } from "../server/access.ts";

const applicationId = "62d84b34-49d6-44a4-be90-17e4aa248020";
const jobId = "4b9c243e-8107-4e5b-9ccb-561133d571df";
const member: ActiveMember = {
  userId: "interviewer",
  name: "Interviewer",
  email: "interviewer@example.com",
  role: "interviewer",
  workspaceId: "dcdf2341-595e-43cb-83bb-cb9be545af17",
  workspaceName: "Test Workspace",
};
const resumeBytes = Buffer.from("test resume");
let byteQueryCount = 0;
let assigned = false;

const db = drizzle(async (sql) => {
  if (sql.includes('"resume_data"')) {
    byteQueryCount += 1;
    return { rows: [[resumeBytes, "sample.pdf", "pdf"]] };
  }
  if (sql.includes('from "application"')) return { rows: [[jobId]] };
  if (sql.includes('from "job"')) return { rows: [[jobId, null]] };
  if (sql.includes('from "job_assignment"')) return { rows: assigned ? [["assignment"]] : [] };
  assert.fail(`Unexpected query: ${sql}`);
});

export async function getMember() {
  return member;
}

export function getDb() {
  return db;
}

test("resume downloads check job access before selecting bytes and keep private attachment headers", async () => {
  const serverUrl = new URL("../server/", import.meta.url);
  const routeUrl = new URL("../app/api/applications/[id]/resume/route.ts", import.meta.url);
  const stubs = [new URL("access.ts", serverUrl).href, new URL("db.ts", serverUrl).href];
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      const parent = context.parentURL;
      if (parent && (parent === routeUrl.href || parent.startsWith(serverUrl.href)) && /^\.\.?\//.test(specifier)) {
        const moduleUrl = new URL(extname(specifier) ? specifier : `${specifier}.ts`, parent).href;
        return nextResolve(stubs.includes(moduleUrl) ? import.meta.url : moduleUrl, context);
      }
      return nextResolve(specifier, context);
    },
  });
  try {
    const { GET } = await import("../app/api/applications/[id]/resume/route.ts");
    const request = new Request("https://recruiting.example");
    const context = { params: Promise.resolve({ id: applicationId }) };

    assert.equal((await GET(request, context)).status, 403);
    assert.equal(byteQueryCount, 0);

    assigned = true;
    const response = await GET(request, context);
    assert.equal(response.status, 200);
    assert.equal(byteQueryCount, 1);
    assert.equal(response.headers.get("content-disposition"), `attachment; filename="sample.pdf"; filename*=UTF-8''sample.pdf`);
    assert.equal(response.headers.get("cache-control"), "private, no-store, max-age=0");
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), resumeBytes);
  } finally {
    hooks.deregister();
  }
});
