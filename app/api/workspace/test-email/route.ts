import { getMember } from "../../../../server/access";
import { consumeRecruitingRequest } from "../../../../server/application-rate-limit";
import { forbidden, sameOrigin, unauthorized } from "../../../../server/http";
import { canManageStaff } from "../../../../server/policy";
import { hashActionToken } from "../../../../server/security";
import { sendWorkspaceEmail } from "../../../../server/workspace-email";

/** Goes only to the admin who asks for it. */
export async function POST(request: Request) {
  if (!sameOrigin(request)) return Response.json({ error: "Request origin was not accepted." }, { status: 403 });
  const member = await getMember(request.headers);
  if (!member) return unauthorized();
  if (!canManageStaff(member.role)) return forbidden();
  const limit = await consumeRecruitingRequest(hashActionToken(`test-email:${member.userId}`), 3, 10 * 60_000);
  if (!limit.accepted) return Response.json({ error: "You sent several test emails. Wait a few minutes." }, { status: 429 });
  const result = await sendWorkspaceEmail(member.workspaceId, member.email, {
    subject: `Test email from ${member.workspaceName}`,
    body: `Hello ${member.name},\n\nThis is the test email you asked for. Email works for ${member.workspaceName}.`,
  });
  if (result === "sent") return Response.json({ success: true });
  return Response.json({ error: result === "off" ? "Email is off for this workspace." : "The mail service did not accept the email. Check the sending address in Neander." }, { status: 409 });
}
