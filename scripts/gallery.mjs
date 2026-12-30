import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { json, signIn } from './check-next-recruiting.mjs';
import { openRejectionPreview } from './check-rejection-delivery.mjs';
import { withGalleryRuntime } from './fixtures/gallery-runtime.mjs';

const viewport = { width: 1500, height: 1000 };
const contextOptions = {
  viewport, deviceScaleFactor: 1, locale: 'en-US', timezoneId: 'UTC',
  colorScheme: 'light', reducedMotion: 'reduce', serviceWorkers: 'block',
};
const seniorApplication = '/applications/d1000000-0000-4000-8000-000000000001';
const designerApplication = '/applications/d1000000-0000-4000-8000-000000000003';
const interviewer = 'morrow-demo-interviewer';
const order = ['cover', 'interview-scorecards', 'manual-interviews', 'rejection-email', 'jobs', 'application', 'careers'];

async function galleryPage(context, origin) {
  await context.route('**/*', route => new URL(route.request().url()).origin === origin
    ? route.continue() : route.abort());
  const page = await context.newPage();
  await page.clock.setFixedTime(new Date('2026-12-09T09:00:00Z'));
  await page.addInitScript(() => {
    // Stabilize UI randomness. Session tokens and other opaque IDs use real randomness.
    let seed = 1;
    Math.random = () => {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      return seed / (2 ** 32);
    };
  });
  page.setDefaultTimeout(15_000);
  return page;
}

async function visit(page, origin, path, heading) {
  assert.ok((await page.goto(origin + path))?.ok(), 'Gallery navigation failed for ' + path);
  await page.getByRole('heading', { name: heading, exact: true }).waitFor();
}

async function applicationPage(page, origin, path, candidate, isAdmin) {
  await visit(page, origin, path, candidate);
  await page.getByText('Sample review note: discuss this fictional candidate at the next hiring sync.', { exact: true }).waitFor();
  await page.getByText('No interviews recorded for this application.', { exact: true }).waitFor();
  if (isAdmin) {
    await page.getByRole('button', { name: 'Save job rubric' }).waitFor();
    await page.getByRole('button', { name: 'Prepare rejection email' }).waitFor();
  }
}

async function scorecard(page, origin, admin) {
  const criteria = ['Explains a design tradeoff', 'Uses evidence to validate a change', 'Collaborates across functions'];
  const post = data => admin.request.post(origin + '/api' + seniorApplication + '/scorecards', { headers: { origin }, data });
  await json(await post({ action: 'rubric', version: 0, criteria }));
  await json(await post({ action: 'assign', interviewerIds: [interviewer] }));

  await applicationPage(page, origin, seniorApplication, 'Alex Rivera', false);
  await page.locator('summary').filter({ hasText: 'Scorecards' }).click();
  const section = page.locator('#interview-feedback');
  await section.getByLabel(criteria[0], { exact: true }).selectOption('4');
  await section.getByLabel(criteria[1], { exact: true }).selectOption('4');
  const evidence = 'Explained how a small experiment could answer the design question. Follow up on sharing the findings with the team.';
  const writtenEvidence = section.getByLabel('Written evidence', { exact: true });
  await writtenEvidence.fill(evidence);
  await section.getByLabel('Recommendation', { exact: true }).selectOption('debrief');
  await section.getByRole('button', { name: 'Save draft' }).press('Enter');
  await section.getByText('Scorecard draft saved.', { exact: true }).waitFor();
  await page.reload();
  await writtenEvidence.waitFor();
  assert.equal(await writtenEvidence.inputValue(), evidence);
  assert.equal(await section.getByLabel(criteria[0], { exact: true }).inputValue(), '4');
  assert.equal(await section.getByLabel(criteria[1], { exact: true }).inputValue(), '4');
  assert.equal(await section.getByLabel('Recommendation', { exact: true }).inputValue(), 'debrief');
  return section.getByRole('heading', { name: 'Interview feedback', exact: true });
}

async function manualInterview(page, origin) {
  await applicationPage(page, origin, seniorApplication, 'Alex Rivera', true);
  await page.locator('summary').filter({ hasText: 'Interviews' }).click();
  const section = page.locator('#manual-interviews');
  await section.getByRole('button', { name: 'Schedule interview' }).press('Enter');
  const form = section.getByRole('form', { name: 'New interview' });
  await form.getByLabel('Interviewer', { exact: true }).selectOption(interviewer);
  await form.getByLabel('Time zone').fill('Asia/Kolkata');
  await form.getByLabel('Start time').fill('2030-02-12T15:30');
  await form.getByLabel('End time').fill('2030-02-12T16:15');
  await form.getByLabel('Location or meeting link').fill('Demo meeting room');
  await form.getByRole('button', { name: 'Save interview' }).press('Enter');
  await section.getByText('Interview scheduled.', { exact: true }).waitFor();
  const booking = section.getByRole('region', { name: 'Interview with Casey Brooks' });
  await booking.getByText('Scheduled', { exact: true }).waitFor();
  // Saving closes the first editor and returns focus on the next animation frame.
  await form.waitFor({ state: 'detached' });
  await section.locator('button:focus').waitFor();
  await booking.getByRole('button', { name: 'Reschedule' }).click();
  const editor = section.getByRole('form', { name: 'Reschedule interview' });
  assert.equal(await editor.getByLabel('Location or meeting link').inputValue(), 'Demo meeting room');
  await editor.getByRole('button', { name: 'Save new time' }).waitFor();
  // Let the editor's focus effect finish before positioning the section.
  await editor.locator(':focus').waitFor();
  await editor.locator(':focus').blur();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  return section.getByRole('heading', { name: 'Interviews', exact: true });
}

async function rejectionPreview(page, origin) {
  await applicationPage(page, origin, designerApplication, 'Jamie Chen', true);
  await page.locator('summary').filter({ hasText: 'Rejection email' }).click();
  const section = page.locator('#rejection-email');
  const form = await openRejectionPreview(section);
  await form.getByText('jamie@candidate.test').waitFor();
  await form.getByText('recruiting@morrow.test').waitFor();
  const message = form.getByLabel('Message', { exact: true });
  assert.match(await message.inputValue(), /Product Designer/);
  await message.focus();
  return section.getByRole('heading', { name: 'Rejection email', exact: true });
}

async function collect(origin, password, mailbox, signal) {
  const browser = await chromium.launch({ args: ['--lang=en-US'], handleSIGINT: false, handleSIGTERM: false });
  const images = new Map();
  async function shot(name, page, anchor) {
    signal.throwIfAborted();
    const fontsReady = await page.evaluate(async () => {
      const faces = await Promise.all([400, 500, 600, 700].map(weight => document.fonts.load(weight + ' 16px Inter', 'Morrow')));
      await document.fonts.ready;
      return faces.every(weight => weight.length > 0 && weight.every(face => face.status === 'loaded'));
    });
    assert.ok(fontsReady, name + ' must use bundled Inter fonts');
    await page.waitForFunction(() => !Array.from(document.querySelectorAll('main p')).some(
      element => /^Loading .+…$/.test(element.textContent.trim()) && element.getClientRects().length,
    ));
    const body = page.locator('body');
    assert.equal(await body.getByRole('main').getByRole('alert').filter({ hasText: /\S/ }).count(), 0, name + ' contains an error');
    assert.equal(await body.locator('input[type=password]').count(), 0, name + ' contains a sign-in form');
    const fields = await body.locator('input:visible, textarea:visible').evaluateAll(nodes => nodes.map(node => node.value));
    const visibleText = [await body.innerText(), ...fields].join('\n');
    assert.ok(!visibleText.includes(password), name + ' contains a fixture password');
    const emails = visibleText.match(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi) ?? [];
    assert.ok(emails.every(email => /@(?:morrow|candidate)\.test$/i.test(email)), name + ' contains a non-fixture email');
    if (anchor) {
      await anchor.evaluate(element => window.scrollBy({ top: element.getBoundingClientRect().top - 150, behavior: 'instant' }));
      const bounds = await anchor.boundingBox();
      assert.ok(bounds && bounds.y >= 0 && bounds.y < viewport.height, name + ' heading must be in view');
    }
    const png = await page.screenshot({ animations: 'disabled', caret: 'hide', scale: 'css' });
    assert.equal(png.readUInt32BE(16), viewport.width, name + ' width');
    assert.equal(png.readUInt32BE(20), viewport.height, name + ' height');
    images.set(name, png);
  }

  try {
    const admin = await signIn(browser, origin, 'admin@morrow.test', password, viewport, contextOptions);
    const adminPage = await galleryPage(admin, origin);
    // Capture the read-only views before the feature journeys change fixture data.
    await visit(adminPage, origin, '/', 'Good to see you, Avery');
    await adminPage.getByText('Workspace jobs', { exact: true }).waitFor();
    await shot('cover', adminPage);
    await visit(adminPage, origin, '/jobs', 'Jobs');
    for (const title of ['Customer Success Lead', 'Product Designer', 'Senior Product Engineer']) {
      await adminPage.getByRole('heading', { name: title, exact: true }).waitFor();
    }
    await adminPage.getByText(/application received.*morgan@candidate\.test/).waitFor();
    await shot('jobs', adminPage);
    await applicationPage(adminPage, origin, seniorApplication, 'Alex Rivera', true);
    await shot('application', adminPage);

    const publicPage = await galleryPage(await browser.newContext(contextOptions), origin);
    await visit(publicPage, origin, '/careers', 'Find your next role');
    await publicPage.getByRole('heading', { name: 'Product Designer', exact: true }).waitFor();
    await publicPage.getByRole('heading', { name: 'Senior Product Engineer', exact: true }).waitFor();
    assert.equal(await publicPage.getByRole('heading', { name: 'Customer Success Lead', exact: true }).count(), 0);
    await shot('careers', publicPage);

    const staff = await signIn(browser, origin, 'interviewer@morrow.test', password, viewport, contextOptions);
    const interviewerPage = await galleryPage(staff, origin);
    await shot('interview-scorecards', interviewerPage, await scorecard(interviewerPage, origin, admin));
    await shot('manual-interviews', adminPage, await manualInterview(adminPage, origin));
    await shot('rejection-email', adminPage, await rejectionPreview(adminPage, origin));
    assert.deepEqual(await mailbox.attempts(), [], 'Gallery captures must never send email');
    const distinct = new Set([...images.values()].map(png => createHash('sha256').update(png).digest('hex')));
    assert.equal(distinct.size, order.length, 'Gallery captures must include seven distinct views');
    return images;
  } finally {
    await browser.close();
  }
}

const cancellation = new AbortController();
for (const event of ['SIGINT', 'SIGTERM']) {
  process.once(event, () => cancellation.abort(new Error('Gallery interrupted by ' + event)));
}
const images = await withGalleryRuntime(cancellation.signal,
  (origin, password, mailbox) => collect(origin, password, mailbox, cancellation.signal));
cancellation.signal.throwIfAborted();
const output = process.env.MORROW_GALLERY_OUTPUT || '.neander/screenshots';
await mkdir(output, { recursive: true });
for (const name of order) {
  const file = name + '.png';
  await writeFile(join(output, file), images.get(name));
  console.log('Captured ' + file);
}
