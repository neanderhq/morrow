import { getMember } from "../../../../server/access";
import { unauthorized } from "../../../../server/http";
import { jobPeople } from "../../../../server/lists";
import { canManageJobs } from "../../../../server/policy";

export async function GET(request: Request) {
  const member = await getMember(request.headers);
  if (!member) return unauthorized();
  if (!canManageJobs(member.role)) return Response.json({ error: "Only admins and recruiters can manage jobs." }, { status: 403 });
  return Response.json(await jobPeople(member.workspaceId));
}
