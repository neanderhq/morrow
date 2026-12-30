import assert from "node:assert/strict";
import test from "node:test";
import { plainEmail, renderEmail } from "../server/email-template.ts";

test("an email names the company, escapes every text and shows its link twice", () => {
  const action = { label: "Choose a new password", href: "https://jobs.example/reset?a=1&b=2" };
  const html = renderEmail({ company: "Smith & <b>Sons</b>", subject: "Hello <i>", body: "Line one\n<script>x</script>", action });
  assert.match(html, /Smith &amp; &lt;b&gt;Sons&lt;\/b&gt;/);
  for (const absent of ["<script", "<i>", "neander recruiting"]) assert.ok(!html.toLowerCase().includes(absent), absent);
  assert.ok(html.includes("&lt;script&gt;x&lt;/script&gt;"));
  assert.equal(html.match(/https:\/\/jobs\.example\/reset\?a=1&amp;b=2/g)?.length, 2);
  assert.equal(plainEmail({ body: "Hello", action }), "Hello\n\nChoose a new password: https://jobs.example/reset?a=1&b=2");
  assert.doesNotMatch(renderEmail({ company: "Smith", subject: "News", body: "Hello" }), /<a /);
});
