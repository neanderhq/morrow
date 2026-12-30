import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { json, openTab, pick, pickDay, rowAction, signIn, told } from './check-next-recruiting.mjs';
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
  // Every tab is on the page from the start; the closed ones are only hidden.
  await page.getByText('Sample review note: discuss this fictional candidate at the next hiring sync.', { exact: true }).waitFor({ state: 'attached' });
  await page.locator('#manual-interviews').getByText('No interviews yet.', { exact: true }).waitFor({ state: 'attached' });
  if (isAdmin) {
    await page.locator('#job-scorecard-criteria').waitFor({ state: 'attached' });
    await page.locator('#rejection-email button').first().waitFor({ state: 'attached' });
  }
}

async function scorecard(page, origin, admin) {
  const criteria = ['Explains a design tradeoff', 'Uses evidence to validate a change', 'Collaborates across functions'];
  const post = data => admin.request.post(origin + '/api' + seniorApplication + '/scorecards', { headers: { origin }, data });
  await json(await post({ action: 'rubric', version: 0, criteria }));
  await json(await post({ action: 'assign', interviewerIds: [interviewer] }));

  await applicationPage(page, origin, seniorApplication, 'Alex Rivera', false);
  await openTab(page, 'Scorecards');
  const section = page.locator('#interview-feedback');
  await pick(page, section.getByLabel(criteria[0], { exact: true }), /^4/);
  await pick(page, section.getByLabel(criteria[1], { exact: true }), /^4/);
  const evidence = 'Explained how a small experiment could answer the design question. Follow up on sharing the findings with the team.';
  const writtenEvidence = section.getByLabel('What you saw and heard', { exact: true });
  await writtenEvidence.fill(evidence);
  await pick(page, section.getByLabel('Recommendation', { exact: true }), 'Discuss at debrief');
  await section.getByRole('button', { name: 'Save draft' }).press('Enter');
  await told(page, 'Draft saved. Only you see it.');
  await page.reload();
  await writtenEvidence.waitFor();
  assert.equal(await writtenEvidence.inputValue(), evidence);
  for (const [field, choice] of [[criteria[0], '4 · Above'], [criteria[1], '4 · Above'], ['Recommendation', 'Discuss at debrief']])
    assert.equal((await section.getByLabel(field, { exact: true }).textContent()).trim(), choice);
  return section.getByRole('heading', { name: 'Your scorecard', exact: true });
}

async function manualInterview(page, origin) {
  await applicationPage(page, origin, seniorApplication, 'Alex Rivera', true);
  await openTab(page, 'Interviews');
  const section = page.locator('#manual-interviews');
  await section.getByRole('button', { name: 'Book interview' }).press('Enter');
  const form = page.getByRole('dialog', { name: 'Book interview' });
  await pick(page, form.locator('#booking-interviewer'), 'Casey Brooks');
  await pickDay(page, form.locator('#booking-day'), '2027-01-12');
  await pick(page, form.locator('#booking-start'), /15:30/, '15:30');
  await pick(page, form.locator('#booking-length'), '45 minutes');
  await pick(page, form.locator('#booking-zone'), /Kolkata/, 'Kolkata');
  await form.getByLabel('Place or meeting link').fill('Demo meeting room');
  await form.getByRole('button', { name: 'Book interview' }).press('Enter');
  await told(page, 'Interview booked.');
  await form.waitFor({ state: 'hidden' });
  await section.getByText('Booked', { exact: true }).waitFor();
  await page.locator('[data-toast]').waitFor({ state: 'detached' });
  await rowAction(page, 'the interview with Casey Brooks', 'Move');
  const editor = page.getByRole('dialog', { name: 'Move interview' });
  assert.equal(await editor.getByLabel('Place or meeting link').inputValue(), 'Demo meeting room');
  await editor.getByRole('button', { name: 'Save new time' }).waitFor();
  // The drawer takes the focus when it opens. The picture shows it at rest.
  await editor.locator(':focus').or(page.locator('[role=dialog]:focus')).first().waitFor();
  await page.evaluate(() => document.activeElement.blur());
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  return editor.getByRole('heading', { name: 'Move interview', exact: true });
}

async function rejectionPreview(page, origin) {
  await applicationPage(page, origin, designerApplication, 'Jamie Chen', true);
  await openTab(page, 'Rejection email');
  const section = page.locator('#rejection-email');
  const form = await openRejectionPreview(section);
  await form.getByText('jamie@candidate.test').waitFor();
  await form.getByText('recruiting@morrow.test').waitFor();
  const message = form.getByLabel('Message', { exact: true });
  assert.match(await message.inputValue(), /Product Designer/);
  await message.focus();
  return form.getByRole('heading', { name: 'Write rejection email', exact: true });
}

async function collect(origin, password, mailbox, signal) {
  // Repainting only a part of the page can leave an edge one shade off, depending on timing.
  const browser = await chromium.launch({ args: ['--lang=en-US', '--disable-partial-raster'], handleSIGINT: false, handleSIGTERM: false });
  const images = new Map();
  async function shot(name, page, anchor) {
    signal.throwIfAborted();
    const fontsReady = await page.evaluate(async () => {
      const faces = await Promise.all([400, 500, 600, 700].map(weight => document.fonts.load(weight + ' 16px Inter', 'Morrow')));
      await document.fonts.ready;
      return faces.every(weight => weight.length > 0 && weight.every(face => face.status === 'loaded'));
    });
    assert.ok(fontsReady, name + ' must use bundled Inter fonts');
    await page.waitForFunction(() => !Array.from(document.querySelectorAll('main [role=status]')).some(
      element => element.querySelector('[data-heart]') && element.getClientRects().length,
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
      await anchor.evaluate(element => { if (!element.closest('[role=dialog]')) window.scrollBy({ top: element.getBoundingClientRect().top - 150, behavior: 'instant' }); });
      const bounds = await anchor.boundingBox();
      assert.ok(bounds && bounds.y >= 0 && bounds.y < viewport.height, name + ' heading must be in view');
    }
    // Let every movement finish and the page be drawn once more, so an edge never keeps a half-way shade.
    await page.evaluate(async () => {
      await Promise.allSettled(document.getAnimations().filter(one => one.effect?.getComputedTiming().endTime !== Infinity).map(one => one.finished));
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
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
    await adminPage.getByRole('heading', { name: 'New applications', exact: true }).waitFor();
    await shot('cover', adminPage);
    await visit(adminPage, origin, '/jobs', 'Jobs');
    for (const title of ['Customer Success Lead', 'Product Designer', 'Senior Product Engineer']) {
      await adminPage.getByRole('link', { name: title, exact: true }).waitFor();
    }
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
