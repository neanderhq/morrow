import "server-only";
import { and, asc, eq, inArray, ne, or, sql } from "drizzle-orm";
import type { ActiveMember } from "./access";
import { getDb } from "./db";
import { getAccessibleApplicationJobIds } from "./recruiting";
import { applications, candidates } from "./schema";

/** Other candidates with this address, as far as this person may see them. Nobody proved the address, so staff decide. */
export async function maybeSamePerson(member: ActiveMember, candidateId: string, email: string | null) {
  if (!email) return [];
  const jobIds = await getAccessibleApplicationJobIds(member), address = email.toLowerCase();
  if (jobIds !== null && !jobIds.length) return [];
  return getDb().selectDistinct({ id: candidates.id, name: candidates.name, createdAt: candidates.createdAt }).from(candidates)
    .innerJoin(applications, and(eq(applications.candidateId, candidates.id), eq(applications.workspaceId, candidates.workspaceId)))
    .where(and(eq(candidates.workspaceId, member.workspaceId), ne(candidates.id, candidateId), jobIds === null ? undefined : inArray(applications.jobId, jobIds),
      or(sql`lower(${candidates.email}) = ${address}`, sql`lower(${applications.applicantEmail}) = ${address}`)))
    .orderBy(asc(candidates.createdAt)).limit(10);
}
