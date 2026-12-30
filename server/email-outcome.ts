/** Nobody knows whether this email arrived: the service gave no answer, or sending stopped halfway. */
export const outcomeUnknown = (email: { status: string; updatedAt: Date }, now = Date.now()) =>
  email.status === "unknown" || email.status === "sending" && now - +email.updatedAt > 30_000;
