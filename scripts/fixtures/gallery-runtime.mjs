import { execFile, spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { parseEnv, promisify } from 'node:util';
import pg from 'pg';
import { fixtureSettings, openEmailFixture } from './email.mjs';
import { startAuthEmulator, unusedPort } from '../test-native-auth.mjs';

const exec = promisify(execFile);

async function waitFor(check, service, signal) {
  for (let attempt = 0; attempt < 120; attempt++) {
    signal.throwIfAborted();
    if (await check()) return;
    await delay(250, undefined, { signal });
  }
  throw new Error(service + ' did not become ready');
}

async function seed(env, signal) {
  await exec(process.execPath, ['.neander/migrate.mjs'], { env, signal, timeout: 60_000 });
  const db = new pg.Client({ connectionString: env.DATABASE_URL });
  await db.connect();
  try {
    // Override visible timestamps in the disposable database. The sequence
    // preserves stage history and audit ordering within the seed transaction.
    await db.query(`
      CREATE SEQUENCE gallery_clock;
      CREATE FUNCTION gallery_timestamp() RETURNS timestamptz LANGUAGE SQL VOLATILE AS
        $$ SELECT timestamptz '2026-12-09 08:00:00+00' + nextval('gallery_clock') * interval '1 minute' $$;
      ALTER TABLE application ALTER COLUMN created_at SET DEFAULT gallery_timestamp();
      ALTER TABLE application_note ALTER COLUMN created_at SET DEFAULT gallery_timestamp();
      ALTER TABLE application_stage_history ALTER COLUMN created_at SET DEFAULT gallery_timestamp();
      ALTER TABLE audit_event ALTER COLUMN created_at SET DEFAULT gallery_timestamp();
    `);
  } finally {
    await db.end();
  }
  await exec(process.execPath, ['--experimental-strip-types', 'scripts/seed-template.ts'],
    { env, signal, timeout: 60_000 });
}

async function stopApp(app) {
  if (!app?.pid || app.exitCode !== null || app.signalCode !== null) return;
  const exited = once(app, 'exit');
  const timeout = setTimeout(() => app.kill('SIGKILL'), 3000);
  try {
    app.kill('SIGTERM');
    await exited;
  } finally {
    clearTimeout(timeout);
  }
}

export async function withGalleryRuntime(signal, capture) {
  const name = 'morrow-gallery-' + randomUUID();
  const password = randomBytes(24).toString('hex');
  const databasePassword = randomBytes(24).toString('hex');
  const env = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    TMPDIR: process.env.TMPDIR,
    CI: 'true',
    TZ: 'UTC',
    LANG: 'C.UTF-8',
    NEXT_TELEMETRY_DISABLED: '1',
    DEMO_PASSWORD: password,
    BETTER_AUTH_SECRET: randomBytes(32).toString('hex'),
  };
  let app, emulator, mailbox, failure;

  try {
    await exec('docker', ['run', '--rm', '--detach', '--name', name, '--publish', '127.0.0.1::5432',
      '--tmpfs', '/var/lib/postgresql/data', '--env', 'POSTGRES_DB=morrow_gallery',
      '--env', 'POSTGRES_PASSWORD', 'postgres:16-alpine'],
    { env: { ...process.env, POSTGRES_PASSWORD: databasePassword }, signal, timeout: 120_000 });
    const { stdout } = await exec('docker', ['port', name, '5432/tcp'], { signal, timeout: 10_000 });
    const mapping = /^127\.0\.0\.1:(\d+)$/.exec(stdout.trim());
    if (!mapping) throw new Error('Expected a loopback PostgreSQL fixture');
    env.DATABASE_URL = 'postgresql://postgres:' + databasePassword + '@127.0.0.1:' + mapping[1] + '/morrow_gallery';
    await waitFor(async () => {
      const db = new pg.Client({ connectionString: env.DATABASE_URL, connectionTimeoutMillis: 1000 });
      try {
        await db.connect();
        return true;
      } catch {
        return false;
      } finally {
        await db.end();
      }
    }, 'Gallery PostgreSQL', signal);

    emulator = await startAuthEmulator(env);
    mailbox = await openEmailFixture({ port: 0 });
    Object.assign(env, emulator.environment, parseEnv(fixtureSettings(mailbox.port)));
    await seed(env, signal);
    const build = await exec('pnpm', ['run', 'build'], { env, signal, timeout: 240_000, maxBuffer: 4 * 1024 * 1024 });
    process.stdout.write(build.stdout);
    process.stderr.write(build.stderr);

    const port = await unusedPort();
    const origin = 'http://127.0.0.1:' + port;
    app = spawn(process.execPath, ['.next/standalone/server.js'], {
      env: { ...env, BETTER_AUTH_URL: origin, HOSTNAME: '127.0.0.1', PORT: String(port) },
      stdio: ['ignore', 'inherit', 'inherit'],
    });
    await once(app, 'spawn');
    await waitFor(async () => {
      if (app.exitCode !== null || app.signalCode !== null) throw new Error('Gallery app exited during startup');
      try {
        return (await fetch(origin + '/api/health', { signal: AbortSignal.timeout(1000) })).ok;
      } catch {
        return false;
      }
    }, 'Gallery app', signal);
    return await capture(origin, password, mailbox);
  } catch (error) {
    failure = error;
    throw error;
  } finally {
    try {
      await stopApp(app);
    } finally {
      const results = await Promise.allSettled([
        emulator?.close(), mailbox?.close(), exec('docker', ['rm', '--force', name], { timeout: 30_000 }),
      ]);
      const errors = results.filter(result => result.status === 'rejected').map(result => result.reason);
      if (errors.length && !failure) throw new AggregateError(errors, 'Gallery fixture cleanup failed');
    }
  }
}
