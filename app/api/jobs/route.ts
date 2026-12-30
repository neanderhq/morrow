import { and, eq, inArray } from "drizzle-orm";
import { getMember } from "../../../server/access";
import { getDb } from "../../../server/db";
import { knownStates } from "../../../server/list-address";
import { listJobs } from "../../../server/lists";
import { canManageJobs } from "../../../server/policy";
import { parseJobInput } from "../../../server/recruiting";
import { auditEvents, jobAssignments, jobs, memberships } from "../../../server/schema";
import { sameOrigin, unauthorized } from "../../../server/http";

export async function GET(request: Request) {
  const member = await getMember(request.headers);
  if (!member) return unauthorized();
  const state = new URL(request.url).searchParams.get("status");
  return Response.json({ jobs: await listJobs(member, { states: knownStates(state ? [state] : []) }) });
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return Response.json({ error: "Request origin was not accepted." }, { status: 403 });
  const member = await getMember(request.headers);
  if (!member) return unauthorized();
  if (!canManageJobs(member.role)) return Response.json({ error: "Only Admins and Recruiters can manage jobs." }, { status: 403 });
  const body = await request.json().catch(() => null);
  const parsed = parseJobInput(body);
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });
  const db = getDb();
  const { hiringManagerId, interviewerIds } = parsed.data;
  const ids = hiringManagerId ? [hiringManagerId, ...interviewerIds] : interviewerIds;
  const staff = await db.select({ userId: memberships.userId, role: memberships.role }).from(memberships)
    .where(and(eq(memberships.workspaceId, member.workspaceId), eq(memberships.active, true), inArray(memberships.userId, ids)));
  if (hiringManagerId && !staff.some((row) => row.userId === hiringManagerId && row.role === "hiring_manager")) return Response.json({ error: "Choose an active Hiring Manager from this workspace." }, { status: 400 });
  if (parsed.data.interviewerIds.some((id) => !staff.some((row) => row.userId === id && row.role === "interviewer"))) {
    return Response.json({ error: "Choose only active Interviewers from this workspace." }, { status: 400 });
  }
  const result = await db.transaction(async (tx) => {
    const [job] = await tx.insert(jobs).values({
      workspaceId: member.workspaceId,
      title: parsed.data.title,
      department: parsed.data.department,
      location: parsed.data.location,
      employmentType: parsed.data.employmentType,
      remote: parsed.data.remote,
      description: parsed.data.description,
      hiringManagerId: parsed.data.hiringManagerId,
      createdBy: member.userId,
    }).returning({ id: jobs.id });
    if (ids.length) await tx.insert(jobAssignments).values(ids.map((userId) => ({
      workspaceId: member.workspaceId, jobId: job.id, userId, assignedBy: member.userId,
    })));
    await tx.insert(auditEvents).values({
      workspaceId: member.workspaceId, actorUserId: member.userId, action: "job.created", entityType: "job", entityId: job.id,
      details: { title: parsed.data.title },
    });
    return job;
  });
  return Response.json({ job: result }, { status: 201 });
}
