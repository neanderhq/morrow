/** Sends a change to the app's own server. A failure throws an Error with words people can act on. */
export async function send<T = Record<string, unknown>>(url: string, method: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, body instanceof Blob ? { method, body, headers: { "content-type": body.type } }
      : { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new SendError("The app could not be reached. Check your connection and try again.", 0, {});
  }
  const result = await response.json().catch(() => ({}));
  if (response.ok) return result;
  if (response.status === 401) throw new SendError("You were signed out. Sign in again in another tab, then try once more.", 401, result);
  throw new SendError(result.error ?? "This could not be saved. Try again.", response.status, result);
}

export class SendError extends Error {
  readonly status: number;
  readonly details: Record<string, unknown>;
  constructor(message: string, status: number, details: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.details = details;
  }
}
