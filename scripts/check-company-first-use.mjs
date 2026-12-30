import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { makePdf } from './fixtures/resume.mjs';
import { json } from './check-next-recruiting.mjs';
import { readPublisherLink } from './fixtures/publisher.mjs';

const password = 'Fictional-Morrow-Setup-2026!';
const applicant = 'Rory Marsh';
const reviewer = 'Jules Hart';
const evidence = 'Compared two approaches and explained the tradeoffs clearly.';
const job = 'Research Engineer';

async function tabTo(page, target) {
  await target.waitFor();
  for (let attempt = 0; attempt < 75; attempt++) {
    if (await target.evaluate((node) => node === document.activeElement)) return;
    await page.keyboard.press('Tab');
  }
  assert.fail('Keyboard navigation did not reach ' + await target.innerText());
}

async function activate(page, target) {
  await tabTo(page, target);
  await page.keyboard.press('Enter');
}

async function signIn(page, email) {
  await page.getByLabel('Email address', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await activate(page, page.getByRole('button', { name: 'Sign in', exact: true }));
  await page.waitForURL('**/dashboard');
}

export async function checkCompanyFirstUse(browser, origin, capture, restart, adminEmail, mailbox) {
  const tag = randomUUID().slice(0, 8);
  const interviewerEmail = `reviewer-${tag}@morrow.test`;
  const unassignedEmail = `unassigned-${tag}@morrow.test`;
  const notes = [];
  if (capture) await mkdir(capture, { recursive: true });
  const contexts = [];
  async function context(actor, options = {}) {
    const result = await browser.newContext({
      viewport: { width: 375, height: 900 }, reducedMotion: 'reduce',
      extraHTTPHeaders: { 'x-forwarded-for': '2001:db8:' + randomUUID().slice(0, 4) + ':1100::1' },
      permissions: ['clipboard-read', 'clipboard-write'],
      ...(capture && actor ? { recordVideo: { dir: join(capture, 'raw'), size: { width: 375, height: 900 } } } : {}),
      ...options,
    });
    contexts.push(result);
    return result;
  }
  const admin = await context('admin');
  const page = await admin.newPage();
  const candidate = await context('candidate');
  const publicPage = await candidate.newPage();
  const interviewer = await context('interviewer');
  const reviewPage = await interviewer.newPage();
  const other = await context();
  const post = (client, path, data) => client.request.post(origin + path, { headers: { origin }, data });
  const opened = new Map([[page, performance.now()], [publicPage, performance.now()], [reviewPage, performance.now()]]);
  async function captureScreen(actorPage, name, width = 375) {
    const size = await actorPage.evaluate(() => ({ viewport: innerWidth, document: document.documentElement.scrollWidth }));
    assert.deepEqual(size, { viewport: width, document: width }, name);
    if (!capture) return;
    notes.push({ name, ms: Math.round(performance.now() - (opened.get(actorPage) ?? 0)) });
    await actorPage.screenshot({ path: join(capture, name + '.png'), fullPage: true });
    if (opened.has(actorPage)) await actorPage.waitForTimeout(750);
  }
  try {
    await page.goto(origin);
    await page.getByRole('heading', { name: 'Set up your workspace' }).waitFor();
    assert.equal(page.url(), origin + '/setup');
    await page.getByLabel('Work email').fill(adminEmail);
    await activate(page, page.getByRole('button', { name: 'Send sign-in link' }));
    await page.getByRole('status').getByText(/receive a sign-in link/).waitFor();
    assert.ok(await page.getByRole('status').evaluate((node) => node === document.activeElement));
    const link = await readPublisherLink(adminEmail);
    assert.ok(link?.oobCode);
    const claim = new URL('/setup', origin);
    claim.searchParams.set('oobCode', link.oobCode);
    await page.goto(claim.href);
    const company = page.getByLabel('Company or workspace name');
    await tabTo(page, company);
    assert.ok(await company.evaluate((node) => getComputedStyle(node).boxShadow !== 'none'));
    assert.equal(await company.getAttribute('data-slot'), 'input');
    assert.equal(await page.locator('[data-slot=card]').count(), 1);
    await captureScreen(page, '01-empty-setup-phone');
    await page.getByLabel('Your name').fill('Lena Sol');
    await page.getByLabel('Work email').fill(adminEmail);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await company.fill('   ');
    await activate(page, page.getByRole('button', { name: 'Create workspace' }));
    const rejection = page.getByRole('alert').filter({ hasText: /enter a workspace name/i });
    await rejection.waitFor();
    assert.ok(await rejection.evaluate((node) => node === document.activeElement));
    assert.equal(await page.getByLabel('Your name').inputValue(), 'Lena Sol');
    assert.equal(await page.getByLabel('Work email').inputValue(), adminEmail);
    await company.fill('Juniper Instruments');
    await activate(page, page.getByRole('button', { name: 'Create workspace' }));
    await page.waitForURL('**/login');
    await page.getByRole('status').getByText(/workspace created/i).waitFor();
    assert.ok(await page.getByLabel('Email address').evaluate((node) => node === document.activeElement));
    await signIn(page, adminEmail);
    await page.getByRole('heading', { name: 'Good to see you, Lena' }).waitFor();
    await captureScreen(page, '02-admin-first-actions-phone');
    assert.equal((await post(candidate, '/api/setup', {
      workspaceName: 'Another company', name: 'Other Staff', email: 'other@morrow.test', password,
      code: link.oobCode,
    })).status(), 409);

    await activate(page, page.getByRole('link', { name: /create your first job/i }));
    await activate(page, page.getByRole('button', { name: 'Create job', exact: true }));
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Job title').fill(job);
    await dialog.getByLabel('Location').fill('Pune');
    await dialog.getByLabel('Description', { exact: true }).fill('Study how people use fictional engineering tools.');
    assert.equal(await dialog.getByLabel('Hiring manager').inputValue(), '');
    await activate(page, dialog.getByRole('button', { name: 'Create draft' }));
    const row = page.locator('[id^=job-]').filter({ has: page.getByRole('heading', { name: job, exact: true }) });
    await row.getByRole('button', { name: 'Publish', exact: true }).waitFor();
    assert.equal(await row.getByRole('button', { name: 'Copy application link' }).count(), 0);
    const jobId = (await row.getAttribute('id')).replace(/^job-/, '');
    assert.equal((await candidate.request.get(origin + '/careers/' + jobId)).status(), 404);
    await activate(page, row.getByRole('button', { name: 'Publish', exact: true }));
    const invalidManager = await admin.request.patch(origin + '/api/jobs/' + jobId, {
      headers: { origin },
      data: { title: job, location: 'Pune', description: 'Study how people use fictional engineering tools.',
        employmentType: 'full_time', remote: false, hiringManagerId: 'fictional-unassigned-manager', interviewerIds: [] },
    });
    assert.equal(invalidManager.status(), 400);
    await activate(page, row.getByRole('button', { name: 'Copy application link' }));
    await page.getByRole('status').getByText('Application link copied.').waitFor();
    const publicLink = await page.evaluate(() => navigator.clipboard.readText());
    assert.equal(publicLink, origin + '/careers/' + jobId);
    await captureScreen(page, '03-published-job-phone');

    await publicPage.goto(publicLink);
    await publicPage.getByRole('heading', { name: job, exact: true }).waitFor();
    await publicPage.getByLabel('Full name').fill(applicant);
    const applicantEmail = `applicant-${tag}@candidate.test`;
    await publicPage.getByLabel('Email address').fill(applicantEmail);
    const resume = publicPage.getByLabel('Resume', { exact: true });
    await resume.setInputFiles({ name: 'resume.pdf', mimeType: 'application/pdf', buffer: Buffer.from('Invalid PDF') });
    await activate(publicPage, publicPage.getByRole('button', { name: 'Send verification code' }));
    await publicPage.locator('#resume-error').waitFor();
    assert.ok(await resume.evaluate((node) => node === document.activeElement));
    assert.match(await resume.getAttribute('aria-describedby'), /resume-error/);
    assert.equal(await publicPage.getByLabel('Full name').inputValue(), applicant);
    await captureScreen(publicPage, '04-candidate-validation-phone');
    await resume.setInputFiles({ name: 'resume.pdf', mimeType: 'application/pdf', buffer: makePdf() });
    await activate(publicPage, publicPage.getByRole('button', { name: 'Send verification code' }));
    const code = publicPage.getByLabel('Email verification code');
    await code.waitFor();
    await code.fill(await mailbox.code(applicantEmail));
    await activate(publicPage, publicPage.getByRole('button', { name: 'Submit application' }));
    await publicPage.getByRole('heading', { name: 'Application received' }).waitFor();
    await captureScreen(publicPage, '05-candidate-receipt-phone');

    await page.goto(origin + '/staff');
    await page.getByLabel('Work email').fill(interviewerEmail);
    await page.getByLabel('Role', { exact: true }).selectOption('interviewer');
    await activate(page, page.getByRole('button', { name: 'Create invite link' }));
    await page.getByLabel('Invitation link for ' + interviewerEmail).waitFor();
    const invite = await page.getByLabel('Invitation link for ' + interviewerEmail).inputValue();
    const inviteToken = new URL(invite).pathname.split('/').at(-1);
    await reviewPage.goto(invite);
    assert.equal(await reviewPage.getByLabel('Email address').inputValue(), interviewerEmail);
    await reviewPage.getByText(/your role will be interviewer/i).waitFor();
    await captureScreen(reviewPage, '06-interviewer-invite-phone');
    await reviewPage.getByLabel('Your name').fill(reviewer);
    await reviewPage.getByLabel('Create password').fill(password);
    await activate(reviewPage, reviewPage.getByRole('button', { name: 'Accept invitation' }));
    await reviewPage.waitForURL('**/login');
    assert.equal((await post(other, '/api/invitations/accept', { token: inviteToken, name: 'Replay User', password })).status(), 400);
    await signIn(reviewPage, interviewerEmail);
    assert.equal((await interviewer.request.get(origin + '/api/staff')).status(), 403);

    await json(await post(admin, '/api/invitations', { email: unassignedEmail, role: 'interviewer' }), 201);
    const invitationList = await json(await admin.request.get(origin + '/api/invitations'));
    const unrelated = invitationList.invitations.find((item) => item.email === unassignedEmail);
    assert.ok(unrelated?.inviteUrl);
    await json(await post(other, '/api/invitations/accept', {
      token: new URL(unrelated.inviteUrl).pathname.split('/').at(-1), name: 'Independent Reviewer', password,
    }), 201);
    await json(await post(other, '/api/auth/sign-in/email', { email: unassignedEmail, password }));

    await page.goto(origin + '/jobs');
    await activate(page, page.getByRole('button', { name: 'Edit ' + job, exact: true }));
    await page.getByRole('checkbox', { name: new RegExp(reviewer) }).waitFor();
    await tabTo(page, page.getByRole('checkbox', { name: new RegExp(reviewer) }));
    await page.keyboard.press('Space');
    await activate(page, page.getByRole('button', { name: 'Save changes' }));
    await page.getByRole('status').getByText('Job changes saved.').waitFor();
    await activate(page, page.getByRole('link', { name: '1 application', exact: true }));
    await activate(page, page.getByRole('link', { name: 'Review application', exact: true }));
    await page.waitForURL(/\/applications\/[0-9a-f-]+$/);
    const applicationPath = new URL(page.url()).pathname;
    const cardPath = '/api' + applicationPath + '/scorecards';
    assert.equal((await candidate.request.get(origin + cardPath)).status(), 401);
    assert.equal((await candidate.request.get(origin + '/api' + applicationPath + '/resume')).status(), 401);
    assert.equal((await other.request.get(origin + cardPath)).status(), 403);
    assert.equal((await other.request.get(origin + '/api' + applicationPath + '/resume')).status(), 403);
    await page.locator('summary').filter({ hasText: 'Scorecards' }).first().click();
    const scorecards = page.locator('#interview-feedback');
    await scorecards.getByLabel('Rubric criteria', { exact: true }).fill('Explains tradeoffs\nSupports findings with evidence');
    await activate(page, scorecards.getByRole('button', { name: 'Save job rubric' }));
    await scorecards.getByText('Job rubric saved.').waitFor();
    await tabTo(page, scorecards.getByRole('checkbox', { name: reviewer, exact: true }));
    await page.keyboard.press('Space');
    await activate(page, scorecards.getByRole('button', { name: 'Assign scorecards' }));
    await scorecards.getByText(/0 of 1 submitted/).waitFor();

    await activate(reviewPage, reviewPage.getByRole('link', { name: /review applications/i }));
    await activate(reviewPage, reviewPage.getByRole('link', { name: 'Review application', exact: true }));
    await reviewPage.waitForURL('**' + applicationPath);
    await reviewPage.getByRole('heading', { name: applicant, exact: true }).waitFor();
    assert.equal(new URL(reviewPage.url()).pathname, applicationPath);
    await reviewPage.locator('summary').filter({ hasText: 'Scorecards' }).first().click();
    const editor = reviewPage.locator('#interview-feedback');
    await activate(reviewPage, editor.getByRole('button', { name: 'Submit scorecard' }));
    await editor.getByRole('alert').getByText(/rate every criterion/i).waitFor();
    await editor.getByLabel('Explains tradeoffs', { exact: true }).selectOption('4');
    await editor.getByLabel('Written evidence', { exact: true }).fill(evidence);
    await activate(reviewPage, editor.getByRole('button', { name: 'Save draft' }));
    await editor.getByText('Scorecard draft saved.').waitFor();
    await reviewPage.reload();
    await reviewPage.locator('summary').filter({ hasText: 'Scorecards' }).click();
    assert.equal(await editor.getByLabel('Written evidence', { exact: true }).inputValue(), evidence);
    const pending = await json(await admin.request.get(origin + cardPath));
    assert.equal(pending.cards[0].notes, null);
    await captureScreen(reviewPage, '07-private-draft-reopened-phone');
    await editor.getByLabel('Supports findings with evidence', { exact: true }).selectOption('4');
    await editor.getByLabel('Recommendation', { exact: true }).selectOption('debrief');
    await activate(reviewPage, editor.getByRole('button', { name: 'Submit scorecard' }));
    await editor.getByText('Scorecard submitted.').waitFor();
    await captureScreen(reviewPage, '08-interviewer-submission-phone');
    await restart();
    await page.reload();
    await page.locator('summary').filter({ hasText: 'Scorecards' }).click();
    await scorecards.getByText(evidence, { exact: true }).waitFor();
    const persisted = await json(await admin.request.get(origin + cardPath));
    assert.equal(persisted.cards[0].notes, evidence);
    await captureScreen(page, '09-admin-reopened-review-phone');
    if (capture) {
      const desktop = await context(null, { viewport: { width: 1440, height: 1000 }, storageState: await admin.storageState() });
      const desktopPage = await desktop.newPage();
      await desktopPage.goto(origin + applicationPath + '#interview-feedback');
      await desktopPage.locator('#interview-feedback').getByText(evidence, { exact: true }).waitFor();
      await captureScreen(desktopPage, '10-admin-reopened-review-desktop', 1440);
    }
    console.log('PASS: empty first company, public clipboard and PDF, invite replay, correct job scorecard, draft privacy, review restart, roles and 375px keyboard.');
  } finally {
    await Promise.all(contexts.map((item) => item.close()));
    if (capture) await writeFile(join(capture, 'recording-index.json'), JSON.stringify({
      notes, adminVideo: await page.video().path(), candidateVideo: await publicPage.video().path(),
      interviewerVideo: await reviewPage.video().path(),
    }, null, 2));
  }
}
