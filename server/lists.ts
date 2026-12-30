import { and, asc, count, desc, eq, gt, ilike, inArray, isNull, max, ne, or, sql } from "drizzle-orm";
import type { ActiveMember } from "./access";
import { getDb } from "./db";
import type { JobState } from "./list-address";
import { canManageJobs, type ApplicationStage } from "./policy";
import { getAccessibleApplicationJobIds, isUuid } from "./recruiting";
import { applications, candidates, interviews, jobAssignments, jobs, memberships, user } from "./schema";

export const listPageSize = 25;
const pattern = (search: string) => `%${search.replace(/[\\%_]/g, "\\$&")}%`;
const pageFor = (page: number, total: number) => Math.min(page, Math.max(1, Math.ceil(total / listPageSize)));

export async function listJobs(member: ActiveMember, filter: { search?: string; states?: JobState[] } = {}) {
  const db = getDb();
  const conditions = [eq(jobs.workspaceId, member.workspaceId)];
  if (filter.states?.length) conditions.push(inArray(jobs.state, filter.states));
  if (filter.search) conditions.push(or(ilike(jobs.title, pattern(filter.search)), ilike(jobs.department, pattern(filter.search)), ilike(jobs.location, pattern(filter.search)))!);
  const rows = await db.select({
    id: jobs.id, title: jobs.title, department: jobs.department, location: jobs.location, employmentType: jobs.employmentType, remote: jobs.remote,
    description: jobs.description, hiringManagerId: jobs.hiringManagerId, hiringManagerName: user.name, hiringManagerRole: memberships.role,
    hiringManagerActive: memberships.active, state: jobs.state, reopenState: jobs.reopenState, updatedAt: jobs.updatedAt, applicationCount: count(applications.id),
  }).from(jobs)
    .leftJoin(user, eq(jobs.hiringManagerId, user.id))
    .leftJoin(memberships, and(eq(jobs.workspaceId, memberships.workspaceId), eq(jobs.hiringManagerId, memberships.userId)))
    .leftJoin(applications, and(eq(applications.workspaceId, jobs.workspaceId), eq(applications.jobId, jobs.id)))
    .where(and(...conditions)).groupBy(jobs.id, user.name, memberships.role, memberships.active).orderBy(asc(jobs.title));
  const notManager = or(isNull(jobs.hiringManagerId), ne(jobAssignments.userId, jobs.hiringManagerId))!;
  const [assignments, interviewers, booked] = await Promise.all([
    db.select({ jobId: jobAssignments.jobId }).from(jobAssignments)
      .innerJoin(jobs, and(eq(jobAssignments.workspaceId, jobs.workspaceId), eq(jobAssignments.jobId, jobs.id)))
      .where(and(eq(jobAssignments.workspaceId, member.workspaceId), eq(jobAssignments.userId, member.userId), notManager)),
    db.select({ jobId: jobAssignments.jobId, userId: jobAssignments.userId }).from(jobAssignments)
      .innerJoin(memberships, and(eq(jobAssignments.workspaceId, memberships.workspaceId), eq(jobAssignments.userId, memberships.userId)))
      .innerJoin(jobs, and(eq(jobAssignments.workspaceId, jobs.workspaceId), eq(jobAssignments.jobId, jobs.id)))
      .where(and(eq(jobAssignments.workspaceId, member.workspaceId), eq(memberships.role, "interviewer"), eq(memberships.active, true), notManager)),
    canManageJobs(member.role) ? db.select({ jobId: applications.jobId, userId: interviews.interviewerId, total: sql<number>`count(*)::int` }).from(interviews)
      .innerJoin(applications, and(eq(applications.workspaceId, interviews.workspaceId), eq(applications.id, interviews.applicationId)))
      .where(and(eq(interviews.workspaceId, member.workspaceId), eq(interviews.status, "scheduled"), gt(interviews.scheduledAt, new Date())))
      .groupBy(applications.jobId, interviews.interviewerId) : [],
  ]);
  const assigned = new Set(assignments.map((row) => row.jobId));
  return rows.filter((row) => canManageJobs(member.role) || (row.hiringManagerId === member.userId && member.role === "hiring_manager") || assigned.has(row.id))
    .map(({ hiringManagerRole, hiringManagerActive, ...job }) => ({
      ...job,
      hiringManagerName: hiringManagerActive && hiringManagerRole === "hiring_manager" ? job.hiringManagerName : null,
      interviewerIds: interviewers.filter((row) => row.jobId === job.id).map((row) => row.userId),
      bookedInterviews: Object.fromEntries(booked.filter((row) => row.jobId === job.id).map((row) => [row.userId, row.total])) as Record<string, number>,
    }));
}

export async function jobPeople(workspaceId: string) {
  const rows = await getDb().select({ id: memberships.userId, name: user.name, email: user.email, role: memberships.role })
    .from(memberships).innerJoin(user, eq(memberships.userId, user.id))
    .where(and(eq(memberships.workspaceId, workspaceId), eq(memberships.active, true), inArray(memberships.role, ["hiring_manager", "interviewer"]))).orderBy(asc(user.name));
  return { hiringManagers: rows.filter((row) => row.role === "hiring_manager"), interviewers: rows.filter((row) => row.role === "interviewer") };
}

/** Newest first. Without a page it returns every match, which the API does. */
export async function listApplications(member: ActiveMember, filter: { search?: string; jobIds?: string[]; stages?: ApplicationStage[]; page?: number }) {
  const db = getDb();
  const accessible = await getAccessibleApplicationJobIds(member);
  if (accessible !== null && !accessible.length) return { applications: [], jobs: [], total: 0, page: 1 };
  const mine = accessible === null ? undefined : accessible;
  const jobIds = filter.jobIds?.filter(isUuid);
  const where = and(
    eq(applications.workspaceId, member.workspaceId), mine && inArray(applications.jobId, mine),
    jobIds?.length ? inArray(applications.jobId, jobIds) : undefined, filter.stages?.length ? inArray(applications.stage, filter.stages) : undefined,
    filter.search ? or(...[applications.applicantName, applications.applicantEmail, candidates.name, candidates.email].map((column) => ilike(column, pattern(filter.search!)))) : undefined,
  );
  const [[{ total }], options] = await Promise.all([
    db.select({ total: count() }).from(applications).innerJoin(candidates, and(eq(applications.candidateId, candidates.id), eq(candidates.workspaceId, member.workspaceId))).where(where),
    db.select({ id: jobs.id, title: jobs.title }).from(jobs).where(and(eq(jobs.workspaceId, member.workspaceId), mine && inArray(jobs.id, mine))).orderBy(asc(jobs.title)),
  ]);
  const page = pageFor(filter.page ?? 1, total);
  const query = db.select({
    id: applications.id, candidateId: applications.candidateId, stage: applications.stage, createdAt: applications.createdAt, jobId: applications.jobId, jobTitle: jobs.title,
    applicantName: applications.applicantName, applicantEmail: applications.applicantEmail, candidateName: candidates.name, candidateEmail: candidates.email, resumeName: applications.resumeName,
  }).from(applications).innerJoin(jobs, and(eq(applications.jobId, jobs.id), eq(jobs.workspaceId, member.workspaceId)))
    .innerJoin(candidates, and(eq(applications.candidateId, candidates.id), eq(candidates.workspaceId, member.workspaceId)))
    .where(where).orderBy(desc(applications.createdAt), desc(applications.id)).$dynamic();
  const rows = await (filter.page ? query.limit(listPageSize).offset((page - 1) * listPageSize) : query);
  return { applications: rows.map((row) => ({ ...row, applicantName: row.applicantName || row.candidateName, applicantEmail: row.applicantEmail || row.candidateEmail })), jobs: options, total, page };
}

export async function listCandidates(member: ActiveMember, filter: { search?: string; page?: number }) {
  const db = getDb();
  const accessible = await getAccessibleApplicationJobIds(member);
  if (accessible !== null && !accessible.length) return { candidates: [], total: 0, page: 1 };
  const where = and(
    eq(applications.workspaceId, member.workspaceId), accessible === null ? undefined : inArray(applications.jobId, accessible),
    filter.search ? or(...[candidates.name, candidates.email, applications.applicantName, applications.applicantEmail].map((column) => ilike(column, pattern(filter.search!)))) : undefined,
  );
  const join = and(eq(applications.candidateId, candidates.id), eq(applications.workspaceId, candidates.workspaceId));
  const [{ total }] = await db.select({ total: sql<number>`count(distinct ${candidates.id})::int` }).from(applications).innerJoin(candidates, join).where(where);
  const page = pageFor(filter.page ?? 1, total);
  const query = db.select({ id: candidates.id, name: candidates.name, email: candidates.email, applicationCount: count(applications.id), latestApplicationAt: max(applications.createdAt) })
    .from(applications).innerJoin(candidates, join).where(where).groupBy(candidates.id).orderBy(asc(candidates.name), asc(candidates.id)).$dynamic();
  return { candidates: await (filter.page ? query.limit(listPageSize).offset((page - 1) * listPageSize) : query), total, page };
}
