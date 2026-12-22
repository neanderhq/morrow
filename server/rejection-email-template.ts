function escapeHtml(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

export function renderRejectionEmail(subject: string, body: string): string {
  const title = escapeHtml(subject);
  const message = escapeHtml(body);
  const preview = escapeHtml(Array.from(body.split(/\r\n?|\n/, 1)[0]).slice(0, 140).join(""));
  const font = "font-family:Arial,Helvetica,sans-serif";
  const wrap = "overflow-wrap:anywhere;word-wrap:break-word;word-break:break-word";
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title}</title>
</head>
<body style="margin:0;background:#f5f7fb;color:#182338;${font}">
  <div style="display:none;max-height:0;max-width:0;overflow:hidden;mso-hide:all" aria-hidden="true">${preview}</div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f5f7fb;table-layout:fixed">
    <tr><td align="center" style="padding:24px 16px">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;table-layout:fixed;background:#fff;border:1px solid #dce4f0">
        <tr><td style="padding:20px 24px;background:#edf3ff;border-top:4px solid #2563eb;color:#1e40af;${font};font-size:18px;line-height:24px;font-weight:bold">Neander Recruiting</td></tr>
        <tr><td style="padding:24px;color:#182338;${font};${wrap}">
          <h1 style="margin:0 0 18px;font-size:24px;line-height:32px">${title}</h1>
          <div id="message" style="font-size:16px;line-height:25px;white-space:pre-wrap">${message}</div>
        </td></tr>
        <tr><td style="padding:14px 24px;border-top:1px solid #dce4f0;color:#4b5c75;${font};font-size:13px;line-height:20px">Neander Recruiting Neander Recruiting</td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}
