import { SESv2Client, SESv2ServiceException, SendEmailCommand } from "@aws-sdk/client-sesv2";
import { validEmail } from "./policy";

type EmailConfig = { region: string; configurationSet: string; from: string; endpoint?: string };

export function emailConfig(): EmailConfig | null {
  const from = process.env.NEANDER_EMAIL_FROM;
  const region = process.env.AWS_REGION;
  const configurationSet = process.env.AWS_SES_CONFIGURATION_SET;
  if (!from || !validEmail(from) || !region || !configurationSet) return null;
  const endpoint = process.env.MORROW_TEST_EMAIL_ENDPOINT;
  if (endpoint && (!/^http:\/\/127\.0\.0\.1:\d+$/.test(endpoint) ||
      configurationSet !== "morrow-fixture" || !from.endsWith(".test"))) return null;
  return { from, region, configurationSet, endpoint };
}

type DispatchResult =
  | { status: "accepted"; id: string; reason: null }
  | { status: "failed" | "unknown"; id: null; reason: string };

const definiteRefusal = new Set([
  "AccessDeniedException", "AccountSuspendedException", "BadRequestException", "LimitExceededException",
  "MailFromDomainNotVerifiedException", "MessageRejected", "NotFoundException",
  "SendingPausedException", "TooManyRequestsException",
]);

export async function sendRejectionEmail(config: EmailConfig, id: string, message: {
  recipient: string; sender: string; subject: string; body: string; htmlBody: string | null;
}): Promise<DispatchResult> {
  return sendManagedEmail(config, message, { Name: "MorrowRejectionId", Value: id });
}

export async function sendManagedEmail(config: EmailConfig, message: {
  recipient: string; sender: string; subject: string; body: string; htmlBody: string | null;
}, tag: { Name: string; Value: string }): Promise<DispatchResult> {
  // SES has no idempotency key. The database claim owns replay protection.
  const client = new SESv2Client({
    region: config.region, maxAttempts: 1,
    ...(config.endpoint ? { endpoint: config.endpoint, credentials: {
      accessKeyId: "morrow-fixture-key", secretAccessKey: "morrow-fixture-secret",
    } } : {}),
  });
  try {
    const result = await client.send(new SendEmailCommand({
      FromEmailAddress: message.sender,
      ConfigurationSetName: config.configurationSet,
      Destination: { ToAddresses: [message.recipient] },
      Content: { Simple: {
        Subject: { Data: message.subject, Charset: "UTF-8" },
        Body: {
          Text: { Data: message.body, Charset: "UTF-8" },
          ...(message.htmlBody === null ? {} : { Html: { Data: message.htmlBody, Charset: "UTF-8" } }),
        },
      } },
      EmailTags: [tag],
    }), { abortSignal: AbortSignal.timeout(8000) });
    if (result.MessageId && result.MessageId.length <= 255) {
      return { status: "accepted", id: result.MessageId, reason: null };
    }
  } catch (error) {
    if (error instanceof SESv2ServiceException && definiteRefusal.has(error.name)) {
      return { status: "failed", id: null, reason: "Managed email declined this request. Review the recipient and try again when the issue is resolved." };
    }
  } finally {
    client.destroy();
  }
  return { status: "unknown", id: null, reason: "The managed email outcome is uncertain. Confirm delivery before taking any further action." };
}
