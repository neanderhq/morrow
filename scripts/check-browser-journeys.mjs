import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { confirm, pick, rowAction, told } from './check-next-recruiting.mjs';
import { makePdf } from './fixtures/resume.mjs';

export async function checkBrowserJourneys(browser, admin, origin, jobId) {
  const fixture = randomUUID().slice(0, 8);
  const longName = 'Fictional ' + 'LongName'.repeat(10);
  const longEmail = 'fixture-' + 'manager'.repeat(6) + fixture + '@morrow.test';
  const longJob = 'Fixture-' + fixture + '-' + 'LongTitle'.repeat(12);
  const headers = { origin };
  const invited = await admin.request.post(origin + '/api/invitations', {
    headers, data: { email: longEmail, role: 'hiring_manager' },
  });
  assert.equal(invited.status(), 201);
  const { invitations } = await (await admin.request.get(origin + '/api/invitations')).json();
  const link = invitations.find(invitation => invitation.email === longEmail)?.inviteUrl;
  assert.ok(link);
  // Accepting signs the new person in, so it happens in a browser of its own.
  const newcomer = await browser.newContext();
  const accepted = await newcomer.request.post(origin + '/api/invitations/accept', {
    headers, data: { token: new URL(link).pathname.split('/').at(-1), name: longName, password: randomUUID() },
  });
  assert.equal(accepted.status(), 201);
  await newcomer.close();

  const viewport = { width: 375, height: 900 };
  const staff = await browser.newContext({ viewport, storageState: await admin.storageState(), reducedMotion: 'reduce' });
  const publicContext = await browser.newContext({ viewport });
  try {
    const page = await staff.newPage();
    await page.goto(origin + '/staff');
    await page.waitForURL('**/settings/people');
    await page.getByText(longEmail, { exact: true }).waitFor();
    await assertContained(page, 'staff roster');

    await page.goto(origin + '/jobs');
    await page.getByRole('button', { name: 'Open menu' }).click();
    const nav = page.getByRole('navigation', { name: 'Main navigation' });
    const current = nav.getByRole('link', { name: /^Jobs/ });
    assert.equal(await current.getAttribute('aria-current'), 'page');
    assert.equal(await nav.getByRole('link').count(), 4);
    assert.equal(await page.getByRole('navigation', { name: 'Manage' }).getByRole('link').count(), 1);
    assert.ok(await nav.evaluate(el => el.scrollWidth === el.clientWidth), 'All staff sections fit inside the navigation');

    await page.getByRole('button', { name: 'Close menu' }).click();
    await nav.waitFor({ state: 'hidden' });

    const create = page.getByRole('button', { name: 'New job', exact: true });
    const status = page.getByRole('button', { name: /^Status:/ });
    await status.press('Enter');
    await page.getByRole('menuitemcheckbox', { name: 'Published', exact: true }).press('Enter');
    await page.waitForURL('**/jobs?status=published');
    await page.keyboard.press('Escape');
    await create.press('Enter');
    const editor = page.getByRole('dialog', { name: 'New job' });
    await editor.waitFor();
    const title = editor.getByLabel('Job title');
    await page.waitForFunction(() => document.activeElement?.id === 'job-title');
    for (let index = 0; index < 16; index++) {
      await page.keyboard.press('Tab');
      assert.ok(await editor.evaluate(el => el.contains(document.activeElement)), 'Focus must stay in the editor');
    }
    await page.keyboard.press('Escape');
    await editor.waitFor({ state: 'hidden' });
    await page.waitForFunction(() => document.activeElement?.textContent?.trim() === 'New job');

    await create.press('Enter');
    await editor.waitFor();
    await editor.getByLabel('Job title').waitFor();
    await assertContained(page, 'open job editor');
    const submitJob = editor.getByRole('button', { name: 'Create draft' });
    await submitJob.scrollIntoViewIfNeeded();
    assert.ok(await editor.evaluate((el, width) => [...el.querySelectorAll('input, select, textarea, button')].every(field => {
      const { left, right } = field.getBoundingClientRect();
      return left >= 0 && right <= width;
    }), viewport.width), 'Editor controls fit horizontally');
    const submitBounds = await submitJob.boundingBox();
    assert.ok(submitBounds.y >= 0 && submitBounds.y + submitBounds.height <= viewport.height, 'The submit button can scroll into view');
    await title.fill(longJob);
    await editor.getByLabel('Location').fill('Remote');
    await pick(page, editor.locator('#job-manager'), new RegExp(longEmail), longEmail);
    await editor.getByLabel('Description').fill('A fictional opening for the verification workspace.');
    await submitJob.click();
    await told(page, 'Draft created.');
    await page.waitForURL('**/jobs?status=draft');
    const row = page.getByRole('row').filter({ hasText: longJob });
    await row.waitFor();
    assert.equal(await status.getAttribute('aria-label'), 'Status: Draft', 'A filter never hides the new draft');
    await assertContained(page, 'jobs with a long title');
    await rowAction(page, longJob, 'Edit');
    const edit = page.getByRole('dialog', { name: 'Edit job', exact: true });
    await edit.getByLabel('Job title').waitFor();
    assert.equal(await edit.getByLabel('Job title').inputValue(), longJob);
    await page.waitForFunction(() => document.activeElement?.id === 'job-title');
    await page.keyboard.press('Escape');
    await edit.waitFor({ state: 'hidden' });

    await rowAction(page, longJob, 'Publish');
    const [published] = await Promise.all([
      page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname.endsWith('/status')),
      confirm(page, 'Publish'),
    ]);
    assert.equal(published.status(), 200);
    const applicant = await publicContext.newPage();
    await applicant.goto(origin + '/careers');
    await applicant.getByRole('heading', { name: longJob, exact: true }).waitFor();
    await assertContained(applicant, 'public careers with a long title');

    await applicant.goto(origin + '/careers/' + jobId);
    await applicant.getByLabel('Full name', { exact: true }).fill('Fictional Browser Applicant');
    const email = 'browser-' + fixture + '@candidate.test';
    const emailField = applicant.getByLabel('Email address', { exact: true });
    await emailField.fill(email);
    const resume = applicant.getByLabel('Résumé', { exact: true });
    await resume.setInputFiles({ name: 'invalid.pdf', mimeType: 'application/pdf', buffer: Buffer.from('Not a PDF') });
    const submit = applicant.getByRole('button', { name: 'Submit application' });
    await submit.press('Enter');
    await applicant.getByRole('alert').filter({ hasText: /could not open this file/ }).waitFor();
    await applicant.waitForFunction(() => document.activeElement?.id === 'resume');
    assert.equal(await resume.getAttribute('aria-invalid'), 'true');
    const described = await resume.evaluate(el => el.getAttribute('aria-describedby')?.split(/\s+/)
      .some(id => document.getElementById(id)?.textContent?.includes('could not open this file')));
    assert.ok(described, 'Resume announces its validation error');
    assert.equal(await emailField.inputValue(), email);
    assert.equal(await applicant.getByLabel('Full name', { exact: true }).inputValue(), 'Fictional Browser Applicant');
    await resume.setInputFiles({ name: 'oversized.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(5 * 1024 * 1024 + 65 * 1024) });
    const oversized = applicant.waitForResponse(response => response.url().endsWith('/applications') && response.request().method() === 'POST');
    await submit.press('Enter');
    assert.equal((await oversized).status(), 413);
    await applicant.getByRole('alert').filter({ hasText: 'Your résumé must be 5 MB or smaller.' }).waitFor();
    await applicant.waitForFunction(() => document.activeElement?.id === 'resume');
    assert.match(await resume.getAttribute('aria-describedby') || '', /\bresume-error\b/);
    assert.equal(await emailField.inputValue(), email);
    await resume.setInputFiles({ name: 'sample.pdf', mimeType: 'application/pdf', buffer: makePdf() });
    await submit.press('Enter');
    await applicant.getByRole('heading', { name: 'Application received' }).waitFor();
    await applicant.reload();
    await applicant.getByRole('heading', { name: 'Application received' }).waitFor();
    const stored = await admin.request.get(origin + '/api/applications?search=' + encodeURIComponent(email));
    assert.equal(stored.status(), 200);
    const { applications } = await stored.json();
    assert.equal(applications.length, 1);
    assert.equal(applications[0].jobId, jobId);
    console.log('PASS: Morrow phone layouts, workspace navigation, keyboard job editor, draft save, and accessible resume correction.');
  } finally {
    await staff.close();
    await publicContext.close();
  }
}

async function assertContained(page, label) {
  const { width, contentWidth } = await page.evaluate(() => ({
    width: window.innerWidth,
    contentWidth: document.documentElement.scrollWidth,
  }));
  assert.equal(width, 375);
  assert.ok(contentWidth <= width, `${label} overflows ${width}px (measured ${contentWidth}px)`);
}
