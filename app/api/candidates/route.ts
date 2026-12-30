import { getMember } from "../../../server/access";
import { unauthorized } from "../../../server/http";
import { listCandidates } from "../../../server/lists";
import { parseCandidateSearch } from "../../../server/recruiting";

export async function GET(request: Request) {
  const member = await getMember(request.headers);
  if (!member) return unauthorized();
  const parsed = parseCandidateSearch(new URL(request.url).searchParams.get("search"));
  if (!parsed.ok) return Response.json({ error: "Search must be 120 characters or fewer." }, { status: 400 });
  return Response.json({ candidates: (await listCandidates(member, { search: parsed.search })).candidates });
}
