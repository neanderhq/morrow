import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { confirm, json, openTab, screen, signIn } from './check-next-recruiting.mjs';
import { fixtureSender } from './fixtures/email.mjs';

const APPLICATION = 'd1000000-0000-4000-8000-000000000001';
const CANCEL = 'd1000000-0000-4000-8000-000000000002';
const FAIL = 'd1000000-0000-4000-8000-000000000003';
const UNKNOWN = 'd1000000-0000-4000-8000-000000000004';
const SIBLING = 'd1000000-0000-4000-8000-000000000005';

const fixtureSubject = 'An update on your Morrow application';
const fixtureBody = [
  'Hi Alex,',
  '',
  'Thank you for applying for the Senior Product Engineer role and sharing your work with us.',
  'We’ve decided to close your application for this role. We appreciate the time you spent with our team.',
  '',
  'Thank you again,',
  '  Rémi & the Morrow recruiting team',
].join('\n');
const longBody = ('Références — 東京 😀 <a href="https://fictional.invalid">literal</a>\n\n'
  + '  <img src=x onerror="alert(1)"> & <script>alert(1)</script>\n' + 'unbroken'.repeat(630)).slice(0,5000);

async function checkEmailAlternatives(browser, payload, subject, body, capture) {
  const content = payload.Content.Simple;
  assert.deepEqual(content.Subject, { Data: subject, Charset: 'UTF-8' });
  assert.deepEqual(content.Body.Text, { Data: body, Charset: 'UTF-8' });
  assert.equal(content.Body.Html?.Charset, 'UTF-8');
  const html = content.Body.Html.Data;
  if (capture) await mkdir(capture, { recursive: true });
  for (const width of [640, 375]) {
    const context = await browser.newContext({ viewport: { width, height: 720 } });
    try {
      await context.route('**/*', route => route.abort());
      const page = await context.newPage();
      await page.setContent(html);
      assert.equal(await page.getByRole('heading', { level: 1 }).textContent(), subject);
      assert.equal(await page.locator('#message').innerText(), body);
      assert.equal(await page.locator('[aria-hidden=true]').textContent(), body.split('\n', 1)[0]);
      assert.equal(await page.getByRole('link').count(), 0);
      assert.equal(await page.locator('img, script, iframe, form, button, [tabindex], [onerror], [onclick]').count(), 0);
      await page.keyboard.press('Tab');
      assert.equal(await page.evaluate(() => document.activeElement.tagName), 'BODY');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
      assert.deepEqual(await page.locator('#message').evaluate(element => [element.scrollWidth, element.clientWidth])
        .then(([scrollWidth, clientWidth]) => [scrollWidth <= clientWidth, clientWidth > 0]), [true, true]);
      if (capture) await page.screenshot({ path: join(capture, `candidate-rejection-${width}.png`), fullPage: true });
    } finally { await context.close(); }
  }
  if (capture) {
    await writeFile(join(capture, 'candidate-rejection.html'), html);
    await writeFile(join(capture, 'candidate-rejection-payload.json'), JSON.stringify(payload, null, 2) + '\n');
  }
}

export async function openRejectionPreview(section) {
  await section.getByRole('button', { name: 'Write email' }).press('Enter');
  const preview = section.page().getByRole('dialog', { name: 'Write rejection email' });
  await preview.getByLabel('Subject', { exact: true }).waitFor();
  return preview;
}

export async function checkRejectionDelivery(browser, origin, password, capture, providerAttempts, restart) {
  const admin = await signIn(browser, origin, 'admin@morrow.test', password);
  const recruiter = await signIn(browser, origin, 'recruiter@morrow.test', password);
  const restricted = await signIn(browser, origin, 'interviewer@morrow.test', password);
  const desktop = await signIn(browser, origin, 'admin@morrow.test', password, { width: 1440, height: 1000 });
  const path = (id) => origin + '/api/applications/' + id + '/rejection-email';
  const read = async (id) => json(await admin.request.get(path(id)));
  const post = (id, data, ctx = admin) => ctx.request.post(path(id), { headers: {origin}, data });
  const stage = (id, value) => admin.request.patch(origin + '/api/applications/' + id + '/stage', {
    headers:{origin},data:{stage:value},
  });
  const draft = async (id, subject) => ({action:'prepare',id:randomUUID(),stageEventId:(await read(id)).stageEventId,
    subject,body:'Fictional candidate update with a job-specific outcome.',recipient:'wrong@example.test'});
  try {
    const page = await admin.newPage();
    await page.goto(origin + '/applications/' + APPLICATION);
    await openTab(page, 'Rejection email');
    const email = page.locator('#rejection-email');
    const preview = await openRejectionPreview(email);
    const subjectField = preview.getByLabel('Subject',{exact:true});
    assert.ok(await preview.evaluate((node)=>node.contains(document.activeElement)));
    await page.keyboard.press('Escape');
    await page.waitForFunction(()=>document.activeElement?.textContent?.trim()==='Write email');
    await openRejectionPreview(email);
    await preview.getByText('alex@candidate.test',{exact:false}).waitFor();
    await subjectField.fill(fixtureSubject);
    const message = preview.getByLabel('Message',{exact:true});
    await message.fill(fixtureBody);
    await screen(page,preview,'rejection-preview-phone',capture);
    await message.focus();
    await page.keyboard.press('Tab');
    assert.ok(await preview.getByRole('button',{name:'Reject and save email'}).evaluate((node)=>node===document.activeElement));
    await page.keyboard.press('Enter');
    await email.getByText('Not sent yet',{exact:true}).waitFor();
    const queued = (await read(APPLICATION)).messages[0];
    assert.equal(queued.status,'queued');
    assert.equal(queued.recipient,'alex@candidate.test');
    assert.equal((await providerAttempts()).length,0);
    assert.equal((await read(SIBLING)).stage,'applied');
    assert.equal((await read(SIBLING)).messages.length,0);
    assert.equal((await post(APPLICATION,{action:'send',id:queued.id},restricted)).status(),403);
    await page.reload();
    await email.getByRole('button',{name:'Send email',exact:true}).press('Enter');
    await confirm(page,'Send');
    await email.getByText('Sent',{exact:true}).waitFor();
    assert.equal((await json(await post(APPLICATION,{action:'send',id:queued.id},recruiter))).messages[0].status,'accepted');
    let attempts = await providerAttempts();
    assert.equal(attempts.length,1);
    await checkEmailAlternatives(browser, attempts[0].body, fixtureSubject, fixtureBody, process.env.MORROW_EMAIL_CAPTURE_DIRECTORY);
    assert.deepEqual(attempts[0].body.Destination.ToAddresses,['alex@candidate.test']);
    assert.equal(attempts[0].body.FromEmailAddress,fixtureSender);
    await screen(page,email,'rejection-accepted-phone',capture);
    const desktopPage = await desktop.newPage();
    await desktopPage.goto(origin + '/applications/' + APPLICATION);
    await openTab(desktopPage, 'Rejection email');
    await desktopPage.locator('#rejection-email').getByText('Sent',{exact:true}).waitFor();
    await screen(desktopPage,desktopPage.locator('#rejection-email'),'rejection-accepted-desktop',capture);

    const toCancel = await draft(CANCEL,'Fixture revoke before dispatch');
    const [first, second] = await Promise.all([post(CANCEL,toCancel),post(CANCEL,toCancel)]);
    for (const response of [first,second]) assert.equal((await json(response)).messages[0].id,toCancel.id);
    assert.equal((await read(CANCEL)).messages.length,1);
    await json(await stage(CANCEL,'interview'));
    assert.equal((await read(CANCEL)).messages[0].status,'cancelled');
    assert.equal((await post(CANCEL,{action:'send',id:toCancel.id})).status(),409);
    assert.equal((await providerAttempts()).length,1);

    const failDraft = await draft(FAIL,'Fixture definite failure');
    failDraft.body = longBody;
    assert.equal((await post(FAIL,{...failDraft,subject:' '})).status(),400);
    await json(await post(FAIL,failDraft));
    const failure = await json(await post(FAIL,{action:'send',id:failDraft.id}));
    assert.equal(failure.messages[0].status,'failed');
    assert.equal((await post(FAIL,{action:'send',id:failDraft.id})).status(),409);
    const retries = await Promise.all([post(FAIL,{action:'retry',id:failDraft.id}), post(FAIL,{action:'retry',id:failDraft.id},recruiter)]);
    const retryStates = await Promise.all(retries.map(async response => (await json(response)).messages[0].status));
    assert.ok(retryStates.includes('accepted') && retryStates.every(status => ['sending','accepted'].includes(status)));
    attempts = await providerAttempts();
    assert.equal(attempts.length,3);
    assert.equal(attempts[1].key,attempts[2].key);
    assert.deepEqual(attempts[1].body,attempts[2].body);
    const stressCapture = process.env.MORROW_EMAIL_CAPTURE_DIRECTORY;
    await checkEmailAlternatives(browser, attempts[2].body, failDraft.subject, longBody, stressCapture ? join(stressCapture, 'long-content') : null);

    const unknown = await draft(UNKNOWN,'Fixture uncertain outcome');
    await json(await post(UNKNOWN,unknown));
    assert.equal((await json(await post(UNKNOWN,{action:'send',id:unknown.id}))).messages[0].status,'unknown');
    assert.equal((await post(UNKNOWN,{action:'send',id:unknown.id})).status(),409);
    assert.equal((await json(await post(UNKNOWN,{action:'retry',id:unknown.id}))).messages[0].status,'unknown');
    attempts = await providerAttempts();
    assert.equal(attempts.length,5);
    assert.equal(attempts[3].key,attempts[4].key);
    await restart();
    assert.equal((await read(APPLICATION)).messages[0].status,'accepted');
    assert.equal((await read(CANCEL)).messages[0].status,'cancelled');
    assert.equal((await read(UNKNOWN)).messages[0].status,'unknown');
    assert.equal((await post(UNKNOWN,{action:'send',id:unknown.id})).status(),409);
    assert.equal((await post(UNKNOWN,{action:'confirm',id:unknown.id},restricted)).status(),403);
    assert.equal((await json(await post(UNKNOWN,{action:'confirm',id:unknown.id}))).messages[0].status,'accepted');
    await json(await stage(SIBLING,'rejected'));
    assert.equal((await read(SIBLING)).messages.length,0);
    await json(await stage(SIBLING,'applied'));
    console.log('PASS: Built rejection email with controlled receiver, fixed recipient, provider acceptance, definite failure and retry, uncertain outcome sent again or confirmed by hand, replay, restore-before-dispatch, restart and phone keyboard.');
  } finally {
    await Promise.all([admin,recruiter,restricted,desktop].map((context)=>context.close()));
  }
}
