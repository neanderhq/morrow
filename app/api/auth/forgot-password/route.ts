import { createHash, createHmac, randomUUID } from "node:crypto";
import { isIP } from "node:net";
import { and, eq } from "drizzle-orm";
import { after } from "next/server";
import { consumeRecruitingRequest } from "../../../../server/application-rate-limit";
import { trustedClientSource } from "../../../../server/client-source";
import { getDb } from "../../../../server/db";
import { plainEmail, renderEmail } from "../../../../server/email-template";
import { sameOrigin } from "../../../../server/http";
import { createResetLink } from "../../../../server/password-reset";
import { validEmail } from "../../../../server/policy";
import { emailConfig, sendManagedEmail } from "../../../../server/rejection-provider";
import { auditEvents, memberships, user, workspaces } from "../../../../server/schema";

const minute = 60_000;

export async function POST(request: Request) {
  if (!sameOrigin(request)) return Response.json({ message: "Request origin was not accepted." }, { status: 403 });
  const config = emailConfig();
  if (!config) return Response.json({ message: "This workspace cannot send email. Ask your admin for a reset link." }, { status: 409 });
  const secret = process.env.BETTER_AUTH_SECRET;
  const origin = process.env.BETTER_AUTH_URL;
  if (!secret || !origin) return Response.json({ message: "Password help is not available right now. Try again shortly." }, { status: 503 });
  const body = await request.json().catch(() => null);
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!validEmail(email) || email.length > 320) return Response.json({ message: "Enter your email address." }, { status: 400 });

  // Both limits count every address alike, so being stopped says nothing about an account either.
  const forwarded = request.headers.get("x-forwarded-for")?.split(",", 1)[0]?.trim() ?? "";
  const source = trustedClientSource(request.headers) ?? (isIP(forwarded) ? forwarded : "unknown");
  const sourceLimit = await consumeRecruitingRequest(createHash("sha256").update("morrow:forgot-password:").update(source).digest("hex"), 10, 10 * minute);
  const addressLimit = sourceLimit.accepted
    ? await consumeRecruitingRequest(createHmac("sha256", secret).update(`forgot-password:v1:${email}`).digest("hex"), 3, 15 * minute) : sourceLimit;
  if (!addressLimit.accepted) return Response.json({ message: "Too many requests. Wait a few minutes and try again." }, {
    status: 429, headers: { "Retry-After": String(addressLimit.retryAfterSeconds) },
  });

  // Look the person up after answering, so neither the words nor the time tell whether the address has an account.
  after(async () => {
    try {
      const [person] = await getDb().select({
        id: user.id, name: user.name, email: user.email, membershipId: memberships.id, workspaceId: workspaces.id, company: workspaces.name,
      }).from(user).innerJoin(memberships, eq(memberships.userId, user.id)).innerJoin(workspaces, eq(workspaces.id, memberships.workspaceId))
        .where(and(eq(user.email, email), eq(memberships.active, true))).limit(1);
      if (!person) return;
      const { resetUrl } = await getDb().transaction(async (tx) => {
        await tx.insert(auditEvents).values({ workspaceId: person.workspaceId, actorUserId: null, action: "staff.password_reset_requested",
          entityType: "workspace_member", entityId: person.membershipId, details: { email: person.email } });
        return createResetLink(tx, person.id, origin);
      });
      const message = {
        subject: "Choose a new password",
        body: `Hello ${person.name},\n\nSomeone asked for a new password for your account at ${person.company}. The link works once and for one hour.\n\nIf that was not you, ignore this email. Your password stays as it is.`,
        action: { label: "Choose a new password", href: resetUrl },
      };
      const sent = await sendManagedEmail(config, {
        sender: config.from, recipient: person.email, subject: message.subject, body: plainEmail(message), htmlBody: renderEmail({ company: person.company, ...message }),
      }, { Name: "MorrowPasswordReset", Value: randomUUID() });
      if (sent.status !== "accepted") console.error("A password reset email was not confirmed as sent:", sent.status);
    } catch (error) {
      console.error("Unable to send a password reset email", error);
    }
  });
  return Response.json({ success: true }, { headers: { "Cache-Control": "no-store" } });
}
