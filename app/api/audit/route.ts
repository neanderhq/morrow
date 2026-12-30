import { getMember } from "../../../server/access";
import { listActivity } from "../../../server/activity";
import { auditPageSize, parseAuditFilters } from "../../../server/audit";
import { unauthorized } from "../../../server/http";

export async function GET(request: Request) {
  const member = await getMember(request.headers);
  if (!member) return unauthorized();
  if (member.role !== "admin") return Response.json({ error: "Only admins can see the activity." }, { status: 403 });
  const parsed = parseAuditFilters(new URL(request.url).searchParams);
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });
  const { events, users, page, total, totalPages } = await listActivity(member, parsed.filters);
  return Response.json({ events, users, pagination: { page, pageSize: auditPageSize, total, totalPages } }, { headers: { "Cache-Control": "private, no-store" } });
}
