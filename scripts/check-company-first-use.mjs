import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { makePdf } from './fixtures/resume.mjs';
import { confirm, json, openTab, pick, rowAction, told } from './check-next-recruiting.mjs';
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
    await page.getByRole('status').getByText(/a link is on its way/).waitFor();
    assert.ok(await page.getByRole('status').evaluate((node) => node === document.activeElement));
    const link = await readPublisherLink(adminEmail);
    assert.ok(link?.oobCode);
    const claim = new URL('/setup', origin);
    claim.searchParams.set('oobCode', link.oobCode);
    await page.goto(claim.href);
    const company = page.getByLabel('Company or workspace name');
    await company.waitFor();
    const edge = () => company.evaluate((node) => getComputedStyle(node).borderColor);
    await page.getByLabel('Your name').focus();
    const resting = await edge();
    await company.focus();
    await page.waitForFunction((before) => getComputedStyle(document.activeElement).borderColor !== before, resting);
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
    await page.waitForURL('**/dashboard');
    await page.getByRole('heading', { name: 'Good to see you, Lena' }).waitFor();
    await activate(page, page.getByRole('button', { name: 'Open menu' }));
    await page.locator('[data-side-drawer] [data-ui="user-menu"]').press('Enter');
    await page.getByRole('menuitem', { name: 'Sign out' }).press('Enter');
    await page.waitForURL('**/login');
    await signIn(page, adminEmail);
    await page.getByRole('heading', { name: 'Good to see you, Lena' }).waitFor();
    await captureScreen(page, '02-admin-first-actions-phone');
    assert.equal((await post(candidate, '/api/setup', {
      workspaceName: 'Another company', name: 'Other Staff', email: 'other@morrow.test', password,
      code: link.oobCode,
    })).status(), 409);

    await activate(page, page.getByRole('link', { name: /create your first job/i }));
    await activate(page, page.getByRole('button', { name: 'New job', exact: true }));
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Job title').fill(job);
    await dialog.getByLabel('Location').fill('Pune');
    await dialog.getByLabel('Description', { exact: true }).fill('Study how people use fictional engineering tools.');
    assert.equal((await dialog.locator('#job-manager').textContent()).trim(), 'Nobody yet');
    await activate(page, dialog.getByRole('button', { name: 'Create draft' }));
    const row = page.locator('tr[id^=job-]').filter({ hasText: job });
    await row.getByText('Draft', { exact: true }).waitFor();
    await tabTo(page, row.getByRole('button', { name: 'More actions for ' + job }));
    await page.keyboard.press('Enter');
    await page.getByRole('menuitem', { name: 'Publish', exact: true }).waitFor();
    assert.equal(await page.getByRole('menuitem', { name: 'Copy public link' }).count(), 0);
    const jobId = (await row.getAttribute('id')).replace(/^job-/, '');
    assert.equal((await candidate.request.get(origin + '/careers/' + jobId)).status(), 404);
    await page.getByRole('menuitem', { name: 'Publish', exact: true }).press('Enter');
    await confirm(page, 'Publish');
    await row.getByText('Published', { exact: true }).waitFor();
    const invalidManager = await admin.request.patch(origin + '/api/jobs/' + jobId, {
      headers: { origin },
      data: { title: job, location: 'Pune', description: 'Study how people use fictional engineering tools.',
        employmentType: 'full_time', remote: false, hiringManagerId: 'fictional-unassigned-manager', interviewerIds: [] },
    });
    assert.equal(invalidManager.status(), 400);
    await rowAction(page, job, 'Copy public link');
    await told(page, 'Link copied.');
    const publicLink = await page.evaluate(() => navigator.clipboard.readText());
    assert.equal(publicLink, origin + '/careers/' + jobId);
    await captureScreen(page, '03-published-job-phone');

    await publicPage.goto(publicLink);
    await publicPage.getByRole('heading', { name: job, exact: true }).waitFor();
    await publicPage.getByLabel('Full name').fill(applicant);
    const applicantEmail = `applicant-${tag}@candidate.test`;
    await publicPage.getByLabel('Email address').fill(applicantEmail);
    const resume = publicPage.getByLabel('Résumé', { exact: true });
    await resume.setInputFiles({ name: 'resume.pdf', mimeType: 'application/pdf', buffer: Buffer.from('Invalid PDF') });
    await activate(publicPage, publicPage.getByRole('button', { name: 'Submit application' }));
    await publicPage.locator('#resume-error').waitFor();
    assert.ok(await resume.evaluate((node) => node === document.activeElement));
    assert.match(await resume.getAttribute('aria-describedby'), /resume-error/);
    assert.equal(await publicPage.getByLabel('Full name').inputValue(), applicant);
    await captureScreen(publicPage, '04-candidate-validation-phone');
    await resume.setInputFiles({ name: 'resume.pdf', mimeType: 'application/pdf', buffer: makePdf() });
    await activate(publicPage, publicPage.getByRole('button', { name: 'Submit application' }));
    await publicPage.getByRole('heading', { name: 'Application received' }).waitFor();
    await captureScreen(publicPage, '05-candidate-receipt-phone');

    await page.goto(origin + '/staff');
    await activate(page, page.getByRole('button', { name: 'Invite teammate' }));
    const inviting = page.getByRole('dialog', { name: 'Invite a teammate' });
    await inviting.getByLabel('Email address').fill(interviewerEmail);
    await pick(page, inviting.getByLabel('Role', { exact: true }), 'Interviewer');
    await activate(page, inviting.getByRole('button', { name: 'Send invitation' }));
    await told(page, 'Invitation sent to ' + interviewerEmail);
    await rowAction(page, interviewerEmail, 'Copy link');
    const invite = await page.getByRole('dialog').getByLabel('Link', { exact: true }).inputValue();
    const sent = (await mailbox.attempts()).map(item => item.body).filter(body => body.Destination.ToAddresses.includes(interviewerEmail));
    assert.equal(sent.length, 1);
    assert.ok(sent[0].Content.Simple.Body.Text.Data.includes(invite), 'The email carries the same link');
    await page.keyboard.press('Escape');
    const inviteToken = new URL(invite).pathname.split('/').at(-1);
    await reviewPage.goto(invite);
    assert.equal(await reviewPage.getByLabel('Email address').inputValue(), interviewerEmail);
    await reviewPage.getByText(/your role is interviewer/i).waitFor();
    await captureScreen(reviewPage, '06-interviewer-invite-phone');
    await reviewPage.getByLabel('Your name').fill(reviewer);
    await reviewPage.getByLabel('Password').fill(password);
    await activate(reviewPage, reviewPage.getByRole('button', { name: 'Join' }));
    await reviewPage.waitForURL('**/dashboard');
    assert.equal((await post(other, '/api/invitations/accept', { token: inviteToken, name: 'Replay User', password })).status(), 400);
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
    await rowAction(page, job, 'Edit');
    await pick(page, page.locator('#job-interviewers'), new RegExp(reviewer), reviewer);
    await page.keyboard.press('Escape');
    await activate(page, page.getByRole('button', { name: 'Save changes' }));
    await told(page, 'Job saved');
    assert.equal(await row.getByRole('cell').nth(3).textContent(), '1');
    await activate(page, row.getByRole('link', { name: job, exact: true }));
    await activate(page, page.getByRole('link', { name: applicant, exact: true }));
    await page.waitForURL(/\/applications\/[0-9a-f-]+$/);
    const applicationPath = new URL(page.url()).pathname;
    const cardPath = '/api' + applicationPath + '/scorecards';
    assert.equal((await candidate.request.get(origin + cardPath)).status(), 401);
    assert.equal((await candidate.request.get(origin + '/api' + applicationPath + '/resume')).status(), 401);
    assert.equal((await other.request.get(origin + cardPath)).status(), 403);
    assert.equal((await other.request.get(origin + '/api' + applicationPath + '/resume')).status(), 403);
    await openTab(page, 'Scorecards');
    const scorecards = page.locator('#interview-feedback');
    await scorecards.getByLabel('What interviewers rate for this job', { exact: true }).fill('Explains tradeoffs\nSupports findings with evidence');
    await activate(page, scorecards.getByRole('button', { name: 'Save points' }));
    await told(page, 'Points saved for this job');
    await pick(page, scorecards.locator('#scorecard-people'), reviewer);
    await page.keyboard.press('Escape');
    await activate(page, scorecards.getByRole('button', { name: 'Ask for scorecards' }));
    await scorecards.getByText(/0 of 1 submitted/).waitFor();

    await reviewPage.reload();
    await activate(reviewPage, reviewPage.getByRole('link', { name: new RegExp(applicant) }));
    await reviewPage.waitForURL('**' + applicationPath);
    await reviewPage.getByRole('heading', { name: applicant, exact: true }).waitFor();
    assert.equal(new URL(reviewPage.url()).pathname, applicationPath);
    await openTab(reviewPage, 'Scorecards');
    const editor = reviewPage.locator('#interview-feedback');
    await activate(reviewPage, editor.getByRole('button', { name: 'Submit scorecard' }));
    await editor.getByRole('alert').getByText(/rate every point/i).waitFor();
    await pick(reviewPage, editor.getByLabel('Explains tradeoffs', { exact: true }), /^4/);
    await editor.getByLabel('What you saw and heard', { exact: true }).fill(evidence);
    await activate(reviewPage, editor.getByRole('button', { name: 'Save draft' }));
    await told(reviewPage, 'Draft saved. Only you see it.');
    await reviewPage.reload();
    await editor.getByRole('heading', { name: 'Your scorecard' }).waitFor();
    assert.equal(await editor.getByLabel('What you saw and heard', { exact: true }).inputValue(), evidence);
    const pending = await json(await admin.request.get(origin + cardPath));
    assert.equal(pending.cards[0].notes, null);
    await captureScreen(reviewPage, '07-private-draft-reopened-phone');
    await pick(reviewPage, editor.getByLabel('Supports findings with evidence', { exact: true }), /^4/);
    await pick(reviewPage, editor.getByLabel('Recommendation', { exact: true }), 'Discuss at debrief');
    await activate(reviewPage, editor.getByRole('button', { name: 'Submit scorecard' }));
    await confirm(reviewPage, 'Submit');
    await told(reviewPage, 'Scorecard submitted');
    await captureScreen(reviewPage, '08-interviewer-submission-phone');
    await restart();
    await page.reload();
    await scorecards.getByText(evidence, { exact: true }).waitFor();
    const persisted = await json(await admin.request.get(origin + cardPath));
    assert.equal(persisted.cards[0].notes, evidence);
    await captureScreen(page, '09-admin-reopened-review-phone');
    if (capture) {
      const desktop = await context(null, { viewport: { width: 1440, height: 1000 }, storageState: await admin.storageState() });
      const desktopPage = await desktop.newPage();
      await desktopPage.goto(origin + applicationPath + '?tab=scorecards');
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
