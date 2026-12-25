// Verification exercises only a built image and an explicitly selected disposable database.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, writeFile, rm, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';
import pg from 'pg';
import { makePdf, makeDocx } from './fixtures/resume.mjs';
import { checkBrowserJourneys } from './check-browser-journeys.mjs';
import { checkNextRecruiting, signIn } from './check-next-recruiting.mjs';
import { checkRejectionDelivery } from './check-rejection-delivery.mjs';
import { fixturePort, fixtureSettings, openEmailFixture } from './fixtures/email.mjs';

import { startAuthEmulator } from "./test-native-auth.mjs";
import { checkCompanyFirstUse } from "./check-company-first-use.mjs";
import { startPublisherFixture } from "./fixtures/publisher.mjs";
import { TRUSTED_FIXTURE_HEADER, checkTrustedClientSource } from "./check-trusted-client-source.mjs";

const exec = promisify(execFile);
const JOB = 'b1000000-0000-4000-8000-000000000001';
const OTHER_JOB = 'b1000000-0000-4000-8000-000000000002';
const DRAFT = 'b1000000-0000-4000-8000-000000000003';
const APPLICATION = 'd1000000-0000-4000-8000-000000000001';
async function run(command, args, options = {}) {
  try { const r = await exec(command, args, { timeout: 240000, maxBuffer: 16 * 1024 * 1024, ...options }); process.stdout.write(r.stdout); process.stderr.write(r.stderr); }
  catch (error) { process.stdout.write(error.stdout || ''); process.stderr.write(error.stderr || ''); throw error; }
}
async function main() {
  const image = process.env.NEANDER_TEMPLATE_IMAGE, databaseUrl = process.env.NEANDER_TEMPLATE_TEST_DATABASE_URL;
  assert.ok(image && databaseUrl, 'Use a built image and explicitly disposable database');
  assert.equal(process.env.DATABASE_URL, databaseUrl);
  const origin = new URL(process.env.BETTER_AUTH_URL ?? process.env.NEANDER_TEMPLATE_TEST_ORIGIN);
  assert.ok(origin.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(origin.hostname));
  assert.ok(['127.0.0.1', 'localhost'].includes(new URL(databaseUrl).hostname));
  const password = process.env.DEMO_PASSWORD ?? randomBytes(24).toString('hex');
  const secret = process.env.BETTER_AUTH_SECRET ?? randomBytes(32).toString('hex');
  const seed = () => run('pnpm', ['db:seed'], { env: { ...process.env, DEMO_PASSWORD: password } });
  const directory = await mkdtemp(join(tmpdir(), 'morrow-check-')), name = `morrow-check-${randomUUID().slice(0, 12)}`;
  const db = new pg.Client({ connectionString: databaseUrl });
  let browser, emulator, connected = false;
  const names = [];
  async function ready(url) {
    for (let attempt = 0; attempt < 120; attempt++) {
      try { if ((await fetch(`${url}/api/health`)).ok) return; } catch {}
      await delay(500);
    }
    throw new Error('Morrow production image did not become ready');
  }
  async function start(containerName, url, connection, extraEnvironment = "", publisherAdapter) {
    const runtimeDb = new URL(connection);
    if (process.platform === 'darwin') runtimeDb.hostname = 'host.docker.internal';
    const file = join(directory, `${containerName}.env`);
    const authEnv = Object.entries(emulator.containerEnvironment).map(([key, value]) => `${key}=${value}`).join('\n');
    await writeFile(file, `DATABASE_URL=${runtimeDb.href}\nBETTER_AUTH_URL=${url}\nBETTER_AUTH_SECRET=${secret}\n${authEnv}\n${extraEnvironment}`, { mode: 0o644 });
    const port = new URL(url).port || 80;
    const network = process.platform === 'linux' ? ['--network', 'host', '--env', `PORT=${port}`] : ['--publish', `127.0.0.1:${port}:8080`];
    const mounts = ['--mount', `type=bind,src=${file},dst=/run/secrets/neander_environment,readonly`];
    if (publisherAdapter) mounts.push('--mount', `type=bind,src=${publisherAdapter},dst=/run/secrets/publisher.cjs,readonly`);
    await exec('docker', ['run', '--detach', '--name', containerName, ...mounts, ...network, image], { timeout: 60000 });
    names.push(containerName); await ready(url);
  }
  async function json(response, status = 200) { assert.equal(response.status(), status, await response.text()); return response.json(); }
  try {
    emulator = await startAuthEmulator();
    await db.connect(); connected = true;
    await seed();
    // Requests without the named header keep the fallback limits the other checks use.
    await start(name, origin.origin, databaseUrl, fixtureSettings(fixturePort) + `TRUSTED_CLIENT_IP_HEADER=${TRUSTED_FIXTURE_HEADER}\n`);
    const mailbox = await openEmailFixture({ container: name });
    const snapshot = (await db.query('SELECT id,title,state FROM job ORDER BY id')).rows;
    assert.equal(snapshot.length, 3);
    const hashes = (await db.query('SELECT id,password FROM account ORDER BY id')).rows;
    await seed();
    assert.deepEqual((await db.query('SELECT id,title,state FROM job ORDER BY id')).rows, snapshot);
    assert.deepEqual((await db.query('SELECT id,password FROM account ORDER BY id')).rows, hashes);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM application')).rows[0].n, 5);
    await run('pnpm', ['exec', 'playwright', 'install', ...(process.platform === 'linux' ? ['--with-deps'] : []), 'chromium']);
    browser = await chromium.launch();
    const context = await browser.newContext({ viewport: { width: 1500, height: 1000 } }), page = await context.newPage();
    page.setDefaultTimeout(20000);
    const otherPassword = 'Fictional-OtherTenant-Password!';
    await emulator.otherAuth.createUser({ uid: 'morrow-demo-admin', email: 'admin@morrow.test', password: otherPassword });
    await emulator.auth.createUser({ uid: 'morrow-fixture-without-member', email: 'no-membership@morrow.test', password });
    for (const [email, deniedPassword] of [['admin@morrow.test', otherPassword], ['no-membership@morrow.test', password]]) {
      assert.equal((await context.request.post(origin.href + 'api/auth/sign-in/email', {
        headers: { origin: origin.origin, 'x-forwarded-for': '2001:db8:' + randomUUID().slice(0, 4) + ':1234::1' },
        data: { email, password: deniedPassword },
      })).status(), 401);
    }
    await page.goto(origin.origin); assert.match(await page.title(), /Recruiting/);
    await page.getByLabel('Email address', { exact: true }).fill('admin@morrow.test');
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.getByRole('heading', { name: 'Good to see you, Avery', exact: true }).waitFor();
    assert.equal((await emulator.auth.getUser('morrow-demo-admin')).email, 'admin@morrow.test');
    assert.equal((await db.query("SELECT password FROM account WHERE user_id='morrow-demo-admin'")).rows[0].password, null);
    const cookie = (await context.cookies()).find((item) => item.name === 'morrow_session');
    const stored = (await db.query("SELECT token FROM session WHERE user_id='morrow-demo-admin'")).rows[0];
    assert.equal(stored.token, createHash('sha256').update(cookie.value).digest('hex'));
    await emulator.auth.updateUser('morrow-demo-admin', { disabled: true });
    assert.equal((await context.request.get(origin.origin + '/api/profile')).status(), 401);
    await emulator.auth.updateUser('morrow-demo-admin', { disabled: false });
    const legacyEmail = 'recruiter@morrow.test';
    const legacyAccount = 'morrow-demo-recruiter';
    const legacyTokens = [randomBytes(12).toString('hex'), randomBytes(12).toString('hex')];
    for (const [index, token] of legacyTokens.entries()) {
      await db.query("INSERT INTO verification (id, identifier, value, expires_at) VALUES ($1, $2, $3, $4)",
        [randomUUID(), 'reset-password:' + token, legacyAccount, new Date(Date.now() + (index === 0 ? -60_000 : 60_000)).toISOString()]);
    }
    const resetPayload = { newPassword: 'FictionalManagedReset-2177!!' };
    const attemptReset = (token) => context.request.post(origin.origin + '/api/auth/reset-password', {
      headers: { origin: origin.origin }, data: { ...resetPayload, token },
    });
    assert.equal((await attemptReset(legacyTokens[0])).status(), 400);
    const link = new URL('/api/auth/reset-password/' + legacyTokens[1], origin);
    link.searchParams.set('callbackURL', origin.origin + '/reset-password');
    const redirected = await context.request.get(link.href, { maxRedirects: 0 });
    assert.equal(redirected.status(), 303);
    assert.equal(new URL(redirected.headers().location).searchParams.get('token'), legacyTokens[1]);
    const legacyResets = await Promise.all([attemptReset(legacyTokens[1]), attemptReset(legacyTokens[1])]);
    assert.deepEqual(legacyResets.map((response) => response.status()).sort(), [200, 400]);
    assert.equal((await emulator.auth.getUser(legacyAccount)).email, legacyEmail);
    const loginAfterReset = async (secret) => context.request.post(origin.origin + '/api/auth/sign-in/email', {
      headers: { origin: origin.origin, 'x-forwarded-for': '2001:db8:' + randomUUID().slice(0, 4) + ':1777::1' },
      data: { email: legacyEmail, password: secret },
    });
    assert.equal((await loginAfterReset(password)).status(), 401);
    const resetContext = await browser.newContext();
    await json(await resetContext.request.post(origin.origin + '/api/auth/sign-in/email', {
      headers: { origin: origin.origin, 'x-forwarded-for': '2001:db8:' + randomUUID().slice(0, 4) + ':1788::1' },
      data: { email: legacyEmail, password: resetPayload.newPassword },
    }));
    await resetContext.close();
    // Put the fixture password back for the remaining seeded role regressions.
    await emulator.auth.updateUser(legacyAccount, { password });
    console.log('PASS: Unexpired legacy reset token, expiry, one-time claim and native password update.');
    const capture = process.env.MORROW_CAPTURE_DIRECTORY;
    if (capture) { await mkdir(join(capture, 'screenshots'), { recursive: true }); await page.screenshot({ path: join(capture, 'thumbnail.png') }); }
    await page.goto(`${origin.origin}/jobs`);
    await page.getByRole('heading', { name: 'Jobs', exact: true }).waitFor();
    await page.getByText('Senior Product Engineer', { exact: true }).first().waitFor();
    if (capture) await page.screenshot({ path: join(capture, 'screenshots/jobs.png') });
    await page.goto(`${origin.origin}/applications/${APPLICATION}`);
    await page.getByRole('heading', { name: 'Alex Rivera', exact: true }).waitFor();
    await page.getByText('Sample review note: discuss this fictional candidate at the next hiring sync.', { exact: true }).waitFor();
    if (capture) await page.screenshot({ path: join(capture, 'screenshots/application.png') });
    const anonymous = await browser.newContext(), publicPage = await anonymous.newPage();
    await publicPage.goto(`${origin.origin}/careers`);
    await publicPage.getByText('Senior Product Engineer', { exact: true }).first().waitFor();
    await publicPage.getByText('Product Designer', { exact: true }).first().waitFor();
    assert.equal(await publicPage.getByText('Customer Success Lead', { exact: true }).count(), 0);
    if (capture) await publicPage.screenshot({ path: join(capture, 'screenshots/careers.png') });
    assert.equal((await anonymous.request.get(`${origin.origin}/api/applications`)).status(), 401);
    assert.equal((await anonymous.request.get(`${origin.origin}/api/applications/${APPLICATION}/resume`)).status(), 401);
    assert.equal((await anonymous.request.get(`${origin.origin}/careers/${DRAFT}`)).status(), 404);
    const resume = await context.request.get(`${origin.origin}/api/applications/${APPLICATION}/resume`);
    assert.equal(resume.status(), 200); assert.deepEqual(await resume.body(), makePdf());
    assert.equal(resume.headers()['content-type'], 'application/pdf');
    assert.equal(resume.headers()['x-content-type-options'], 'nosniff');
    assert.match(resume.headers()['content-disposition'], /^attachment;/);
    const detail = await json(await context.request.get(`${origin.origin}/api/jobs`));
    const editedTitle = `Template edit ${randomUUID().slice(0, 8)}`;
    const job = detail.jobs.find(item => item.id === JOB);
    await json(await context.request.patch(`${origin.origin}/api/jobs/${JOB}`, {
      headers: { origin: origin.origin },
      data: { ...job, title: editedTitle, interviewerIds: ['morrow-demo-interviewer'] },
    }));
    await checkApplicationVerification(browser, origin.origin, db, mailbox);
    const uploadClient = await browser.newContext();
    const upload = (multipart) => uploadClient.request.post(`${origin.origin}/api/careers/${JOB}/applications`, {
      headers: { origin: origin.origin }, multipart,
    });
    await json(await uploadClient.request.post(`${origin.origin}/api/application-client`, { headers: { origin: origin.origin } }));
    const uploaded = [];
    try {
      for (const [extension, bytes, mimeType] of [['pdf', makePdf(), 'application/pdf'], ['docx', makeDocx(), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document']]) {
        const email = `smoke-${randomUUID()}@candidate.test`;
        const fields = { fullName: 'Fictional Upload Candidate', email, resume: { name: `sample.${extension}`, mimeType, buffer: bytes } };
        assert.equal((await upload(fields)).status(), 202);
        fields.verificationCode = await mailbox.code(email);
        const applied = await json(await upload(fields), 201);
        uploaded.push(applied.applicationId);
        assert.equal((await upload(fields)).status(), 409);
        const saved = await context.request.get(`${origin.origin}/api/applications/${applied.applicationId}/resume`);
        assert.equal(saved.status(), 200); assert.deepEqual(await saved.body(), bytes);
      }
      // Four verified submissions above (two duplicates count). The fifth saves and the sixth is throttled.
      const fields = applicationFields(`fifth-${randomUUID()}@candidate.test`);
      assert.equal((await upload(fields)).status(), 202);
      fields.verificationCode = await mailbox.code(fields.email);
      uploaded.push((await json(await upload(fields), 201)).applicationId);
      assert.equal((await upload(fields)).status(), 429);
    } finally {
      await uploadClient.close();
    }
    await seed(); await exec('docker', ['restart', name], { timeout: 60000 }); await ready(origin.origin);
    await openEmailFixture({ container: name });
    assert.equal((await json(await context.request.get(`${origin.origin}/api/jobs`))).jobs.find(item => item.id === JOB).title, editedTitle);
    for (const id of uploaded) assert.equal((await context.request.get(`${origin.origin}/api/applications/${id}`)).status(), 200);
    // Prove authentication throttling still applies to one client. Independent
    // role fixtures below use separate synthetic /64s rather than one shared IP.
    const loginClient = `2001:db8:${randomUUID().replaceAll('-', '').slice(0,4)}:abcd::1`;
    for (let attempt = 0; attempt < 4; attempt++) {
      const limited = await anonymous.request.post(`${origin.origin}/api/auth/sign-in/email`, {
        headers: { origin: origin.origin, 'x-forwarded-for': loginClient },
        data: { email: 'unknown@morrow.test', password: 'Fictional-wrong-password!' },
      });
      assert.equal(limited.status(), attempt < 3 ? 401 : 429);
    }
    await checkTrustedClientSource(origin.origin, JOB, mailbox);
    await checkBrowserJourneys(browser, context, origin.origin, JOB, mailbox);
    await anonymous.close();
    const integrationEnv = { ...process.env, MORROW_PHASE_MAIL_CONTAINER: name, PHASE2_ADMIN_EMAIL: 'admin@morrow.test', PHASE2_ADMIN_PASSWORD: password, PHASE3_ADMIN_EMAIL: 'admin@morrow.test', PHASE3_ADMIN_PASSWORD: password };
    await run('pnpm', ['test:phase2', origin.origin], { env: integrationEnv });
    await run('pnpm', ['test:phase3', origin.origin], { env: integrationEnv });
    await context.close();

    const unconfiguredOrigin = new URL(origin);
    unconfiguredOrigin.port = String(Number(origin.port || 80) + 3);
    const unconfiguredName = name + '-unconfigured';
    await start(unconfiguredName, unconfiguredOrigin.origin, databaseUrl);
    const unconfiguredAdmin = await signIn(browser, unconfiguredOrigin.origin, 'admin@morrow.test', password, { width: 1500, height: 1000 });
    const featureCaptures = capture ? join(capture, 'next-recruiting') : null;
    await checkNextRecruiting(browser, unconfiguredAdmin, unconfiguredOrigin.origin, password, featureCaptures, db, async () => {
      await exec('docker', ['restart', unconfiguredName], { timeout: 60000 });
      await ready(unconfiguredOrigin.origin);
    });
    await unconfiguredAdmin.close();

    const emailOrigin = new URL(origin);
    emailOrigin.port = String(Number(origin.port || 80) + 2);
    const emailName = name + '-email';
    const rejectionPort = fixturePort + 1;
    await start(emailName, emailOrigin.origin, databaseUrl, fixtureSettings(rejectionPort));
    const { attempts: providerAttempts } = await openEmailFixture({ container: emailName, port: rejectionPort });
    await checkRejectionDelivery(browser, emailOrigin.origin, password, featureCaptures, providerAttempts, async () => {
      await exec('docker', ['restart', emailName], { timeout: 60000 });
      await ready(emailOrigin.origin);
    });
    // Exercise first-workspace bootstrap in a separate disposable database, retaining all phase1 assertions.
    const bootstrapName = `morrow_phase1_${randomUUID().replaceAll('-', '')}`;
    const bootstrapUrl = new URL(databaseUrl); bootstrapUrl.pathname = `/${bootstrapName}`;
    const bootstrapOrigin = new URL(origin); bootstrapOrigin.port = String(Number(origin.port || 80) + 1);
    const publisher = await startPublisherFixture();
    try {
      await db.query(`CREATE DATABASE "${bootstrapName}"`);
      const env = { ...process.env, ...emulator.environment, DATABASE_URL: bootstrapUrl.href, NEANDER_TEMPLATE_TEST_DATABASE_URL: bootstrapUrl.href };
      await run(process.execPath, ['.neander/migrate.mjs'], { env });
      const bootstrapContainer = `${name}-bootstrap`;
      const bootstrapPort = fixturePort + 2;
      const adapter = join(directory, 'publisher.cjs');
      await writeFile(adapter, `exports.requestFirstPublisher = () => fetch(process.env.MORROW_TEST_PUBLISHER_URL, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
      });\n`, { mode: 0o644 });
      const runtimeOrigin = 'https://runtime.example.test';
      await start(bootstrapContainer, bootstrapOrigin.origin, bootstrapUrl.href,
        `NEANDER_PUBLISHED_RUNTIME_URL=${runtimeOrigin}\nNEANDER_AUTH_FIRST_PUBLISHER_URL=${runtimeOrigin}/cloud/auth/first-publisher\n` +
        `NEANDER_AUTH_CREDENTIAL_MODE=app-pass\nMORROW_TEST_PUBLISHER_URL=${publisher.containerUrl}\n` +
        fixtureSettings(bootstrapPort), adapter);
      const bootstrapMailbox = await openEmailFixture({ container: bootstrapContainer, port: bootstrapPort });
      const httpEmail = `phase-admin-${randomUUID()}@example.invalid`;
      publisher.setEmail(httpEmail);
      await run(process.execPath, ['scripts/check-phase1.mjs', bootstrapOrigin.origin], { env: { ...env, MORROW_TEST_PUBLISHER_EMAIL: httpEmail } });
      const browserEmail = `company-${randomUUID()}@morrow.test`;
      publisher.setEmail(browserEmail);
      Object.assign(process.env, emulator.environment);
      await checkCompanyFirstUse(browser, bootstrapOrigin.origin, null, async () => {
        await exec('docker', ['restart', `${name}-bootstrap`], { timeout: 60000 });
        await ready(bootstrapOrigin.origin);
      }, browserEmail, bootstrapMailbox);
    } finally {
      await publisher.close();
      await exec('docker', ['rm', '--force', `${name}-bootstrap`], { timeout: 30000 }).catch(() => {});
      await db.query(`DROP DATABASE IF EXISTS "${bootstrapName}" WITH (FORCE)`);
    }
    console.log('PASS: Morrow built-image/browser, fictional data, repeat seed preservation, real PDF/DOCX uploads/private resumes, duplicate and submission limit, persistent edits; retained four-role bootstrap and phase2/3 recruiting/API suites.');
  } finally {
    await browser?.close();
    if (connected) await db.end();
    for (const container of names) await exec('docker', ['rm', '--force', container], { timeout: 30000 }).catch(() => {});
    await emulator?.close();
    await rm(directory, { recursive: true, force: true });
  }
}
function applicationFields(email) {
  return { fullName: 'Fictional Upload Candidate', email, resume: { name: 'sample.pdf', mimeType: 'application/pdf', buffer: makePdf() } };
}

async function checkApplicationVerification(browser, origin, db, mailbox) {
  const unverified = await browser.newContext();
  const anotherBrowser = await browser.newContext();
  const owner = await browser.newContext();
  const headers = { origin };
  const path = (jobId) => `${origin}/api/careers/${jobId}/applications`;
  const post = (client, multipart, jobId = JOB) => client.request.post(path(jobId), { headers, multipart });
  const existing = 'alex@candidate.test';
  const fresh = `independent-${randomUUID()}@candidate.test`;
  const rows = async () => ({
    candidates: (await db.query('SELECT id, name, email FROM candidate WHERE email = ANY($1) ORDER BY id', [[existing, fresh]])).rows,
    applications: (await db.query('SELECT id, job_id, candidate_id, applicant_name, applicant_email FROM application WHERE applicant_email = ANY($1) ORDER BY id', [[existing, fresh]])).rows,
  });
  try {
    for (const client of [unverified, anotherBrowser, owner]) {
      assert.equal((await client.request.post(origin + '/api/application-client', { headers })).status(), 200);
    }
    const before = await rows();
    assert.ok(before.applications.some(row => row.id === APPLICATION && row.applicant_email === existing));
    const challenges = await Promise.all([existing, fresh].map(email => post(unverified, applicationFields(email))));
    for (const challenge of challenges) assert.equal(challenge.status(), 202);
    assert.deepEqual(await challenges[0].json(), await challenges[1].json());
    assert.deepEqual(await rows(), before, 'A challenge creates no candidate or application and does not alter existing rows');

    const fields = applicationFields(fresh);
    // The first browser has sent two messages, one to each recipient.
    for (let i = 0; i < 3; i++) {
      assert.equal((await post(unverified, fields)).status(), 202);
    }
    assert.equal((await post(unverified, applicationFields(`limit-${randomUUID()}@candidate.test`))).status(), 429,
      'The browser budget applies across recipients');
    assert.equal((await post(anotherBrowser, fields)).status(), 202);
    const deliveredCode = await mailbox.code(fresh);
    assert.equal((await post(owner, fields, OTHER_JOB)).status(), 429,
      'The recipient budget applies across browsers and openings');
    const wrongRecipientCode = await mailbox.code(existing);
    assert.equal((await post(owner, { ...fields, verificationCode: wrongRecipientCode }, OTHER_JOB)).status(), 400);
    assert.deepEqual(await rows(), before, 'Mail requests and a different recipient’s proof leave recruiting rows unchanged');

    const page = await owner.newPage();
    await page.goto(`${origin}/careers/${OTHER_JOB}`);
    await page.getByLabel('Full name', { exact: true }).fill(fields.fullName);
    await page.getByLabel('Email address', { exact: true }).fill(fresh);
    await page.getByLabel('Resume', { exact: true }).setInputFiles(fields.resume);
    await page.getByRole('button', { name: 'Use an existing code' }).click();
    await page.getByLabel('Email verification code').fill(deliveredCode);
    const [applied] = await Promise.all([
      page.waitForResponse(response => response.url() === path(OTHER_JOB) && response.request().method() === 'POST'),
      page.getByRole('button', { name: 'Submit application' }).click(),
    ]);
    assert.equal(applied.status(), 201, 'The mailbox owner can use a delivered code while mail is throttled');
    await page.getByRole('heading', { name: 'Application received' }).waitFor();
    const after = await rows();
    const candidate = after.candidates.find(row => row.email === fresh);
    assert.ok(candidate);
    const created = after.applications.filter(row => row.applicant_email === fresh);
    assert.deepEqual(created.map(row => [row.job_id, row.candidate_id]), [[OTHER_JOB, candidate.id]]);
  } finally {
    await Promise.all([unverified, anotherBrowser, owner].map(client => client.close()));
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
