const escapeHtml = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
  .replaceAll('"', "&quot;").replaceAll("'", "&#39;");

/** One look for every email. It carries the company's name, so the reader knows who writes. */
export function renderEmail({ company, logoUrl, subject, body, action }: {
  company: string; logoUrl?: string | null; subject: string; body: string; action?: { label: string; href: string };
}): string {
  const title = escapeHtml(subject);
  const name = escapeHtml(company);
  const preview = escapeHtml(Array.from(body.split(/\r\n?|\n/, 1)[0]).slice(0, 140).join(""));
  const font = "font-family:Arial,Helvetica,sans-serif";
  const wrap = "overflow-wrap:anywhere;word-wrap:break-word;word-break:break-word";
  const button = action ? `
          <p style="margin:24px 0 0"><a href="${escapeHtml(action.href)}" style="display:inline-block;padding:12px 20px;border-radius:8px;background:#2563eb;color:#fff;font-size:15px;line-height:20px;font-weight:bold;text-decoration:none">${escapeHtml(action.label)}</a></p>
          <p style="margin:16px 0 0;color:#6b6b6b;font-size:13px;line-height:20px">If the button does not work, open this address:<br>${escapeHtml(action.href)}</p>` : "";
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title}</title>
</head>
<body style="margin:0;background:#f5f5f5;color:#171717;${font}">
  <div style="display:none;max-height:0;max-width:0;overflow:hidden;mso-hide:all" aria-hidden="true">${preview}</div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f5f5f5;table-layout:fixed">
    <tr><td align="center" style="padding:32px 16px">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;table-layout:fixed;background:#fff;border:1px solid #e5e5e5;border-radius:12px">
        <tr><td style="padding:20px 24px;border-bottom:1px solid #e5e5e5;color:#171717;${font};font-size:16px;line-height:24px;font-weight:bold;${wrap}">${logoUrl ? `<img src="${escapeHtml(logoUrl)}" alt="" height="28" style="height:28px;width:auto;max-width:120px;margin-right:10px;padding:2px;border-radius:6px;background:#fff;vertical-align:middle">` : ""}${name}</td></tr>
        <tr><td style="padding:24px;color:#171717;${font};${wrap}">
          <h1 style="margin:0 0 16px;font-size:22px;line-height:30px">${title}</h1>
          <div id="message" style="font-size:15px;line-height:24px;white-space:pre-wrap">${escapeHtml(body)}</div>${button}
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

/** The same message for programs that show plain text only. */
export function plainEmail({ body, action }: { body: string; action?: { label: string; href: string } }) {
  return action ? `${body}\n\n${action.label}: ${action.href}` : body;
}
