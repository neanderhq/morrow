import { getMember } from "../../../server/access";
import { unauthorized } from "../../../server/http";
import { listApplications } from "../../../server/lists";
import { isApplicationStage } from "../../../server/policy";
import { isUuid } from "../../../server/recruiting";

export async function GET(request: Request) {
  const member = await getMember(request.headers);
  if (!member) return unauthorized();
  const query = new URL(request.url).searchParams;
  const jobId = query.get("job"), stage = query.get("stage"), search = query.get("search")?.trim() ?? "";
  if (jobId && !isUuid(jobId)) return Response.json({ error: "Job not found." }, { status: 404 });
  if (stage && !isApplicationStage(stage)) return Response.json({ error: "Choose a valid application stage." }, { status: 400 });
  if (search.length > 120) return Response.json({ error: "Search must be 120 characters or fewer." }, { status: 400 });
  const { applications, jobs } = await listApplications(member, { search, jobIds: jobId ? [jobId] : [], stages: stage && isApplicationStage(stage) ? [stage] : [] });
  return Response.json({ applications, jobs });
}
