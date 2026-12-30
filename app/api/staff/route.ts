import { getMember } from "../../../server/access";
import { forbidden, unauthorized } from "../../../server/http";
import { listPeople } from "../../../server/people";
import { canManageStaff } from "../../../server/policy";

export async function GET(request: Request) {
  const member = await getMember(request.headers);
  if (!member) return unauthorized();
  if (!canManageStaff(member.role)) return forbidden();
  return Response.json({ staff: await listPeople(member.workspaceId) });
}
