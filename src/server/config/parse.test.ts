// The configuration schema — defaults, invalid values, production requirements, secrets kept out of messages (copied from
// Keystone, R-007, and adapted: PostgreSQL only, Vector's variables).
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CONFIG_VARIABLES, formatIssues, parseConfig, redactUrl } from './parse';

const cwd = '/srv/vector';
const DB = 'postgres://vector_app:s3cret-pw@db:5432/atrium';
const parse = (env: Record<string, string | undefined>) => parseConfig({ DATABASE_URL: DB, ...env }, { cwd });
const vars = (issues: { variable: string }[]) => issues.map((i) => i.variable);

describe('parseConfig', () => {
  it('defaults: development, demo seed, info logs, pretty format, real clock', () => {
    const r = parse({});
    expect(r.errors).toEqual([]);
    expect(r.warnings).toEqual([]);
    expect(r.config).toMatchObject({
      env: 'development', production: false, dataDir: path.join(cwd, '.data'), database: { url: DB, poolMax: 10 },
      seed: 'demo', seedExplicit: false, clock: null, log: { level: 'info', format: 'pretty' },
    });
    // The database password is a secret the logger masks.
    expect(r.config.secrets).toEqual(['s3cret-pw']);
  });

  it('PostgreSQL only: DATABASE_URL is required, in every environment', () => {
    const r = parseConfig({}, { cwd });
    expect(vars(r.errors)).toEqual(['DATABASE_URL']);
    expect(r.config.database).toBeNull();
    expect(vars(parseConfig({ DATABASE_URL: 'mysql://db/vector' }, { cwd }).errors)).toEqual(['DATABASE_URL']);
    expect(parse({ DATABASE_POOL_MAX: '25' }).config.database).toEqual({ url: DB, poolMax: 25 });
    expect(vars(parse({ DATABASE_POOL_MAX: '0' }).errors)).toEqual(['DATABASE_POOL_MAX']);
  });

  it('blank values count as unset', () => {
    const r = parse({ VECTOR_SEED: ' ', LOG_LEVEL: '', VECTOR_CLOCK: '' });
    expect(r.errors).toEqual([]);
    expect(r.config.seedExplicit).toBe(false);
    expect(r.config.clock).toBeNull();
  });

  it('invalid values are errors naming the variable, never its value; defaults are kept', () => {
    const r = parse({ VECTOR_SEED: 'sample', LOG_LEVEL: 'chatty', VECTOR_CLOCK: 'tomorrow', NEXT_PUBLIC_CODEX_URL: 'ftp://codex', VECTOR_SESSION_SECRET: 'short-secret' });
    expect(vars(r.errors).sort()).toEqual(['LOG_LEVEL', 'NEXT_PUBLIC_CODEX_URL', 'VECTOR_CLOCK', 'VECTOR_SEED', 'VECTOR_SESSION_SECRET']);
    expect(formatIssues(r.errors).join(' ')).not.toContain('short-secret');
    expect(r.config.seed).toBe('demo');
    expect(r.config.log.level).toBe('info');
  });

  it('a pinned clock, URLs without trailing slash', () => {
    expect(parse({ VECTOR_CLOCK: '2026-10-22' }).config.clock).toEqual({ kind: 'fixed', iso: '2026-10-22' });
    expect(parse({ VECTOR_CLOCK: 'real' }).config.clock).toEqual({ kind: 'real' });
    expect(parse({ NEXT_PUBLIC_KEYSTONE_URL: 'https://keystone.example/' }).errors).toEqual([]);
  });

  it('production: JSON logs, warnings for the sibling links and the implicit demo mode; a pinned clock is a warning', () => {
    const r = parse({ NODE_ENV: 'production', VECTOR_CLOCK: '2026-10-22' });
    expect(r.errors).toEqual([]);
    expect(r.config.log.format).toBe('json');
    expect(vars(r.warnings)).toEqual(['NEXT_PUBLIC_KEYSTONE_URL', 'NEXT_PUBLIC_CODEX_URL', 'NEXT_PUBLIC_VIGIE_URL', 'VECTOR_AUTH', 'VECTOR_CLOCK', 'VECTOR_PUBLIC_URL']);
  });

  it('the public address of the published tasks: VECTOR_PUBLIC_URL, else the origin of the sign-in redirect, else localhost', () => {
    expect(parse({}).config.publicUrl).toBe('http://localhost:3900');
    expect(parse({ VECTOR_PUBLIC_URL: 'https://vector.example/' }).config.publicUrl).toBe('https://vector.example');
    expect(parse({ ENTRA_REDIRECT_URI: 'https://vector.example/api/auth/callback' }).config.publicUrl).toBe('https://vector.example');
    expect(vars(parse({ VECTOR_PUBLIC_URL: 'ftp://x' }).errors)).toEqual(['VECTOR_PUBLIC_URL']);
  });

  it('production with the production data set refuses the demo mode', () => {
    expect(vars(parse({ NODE_ENV: 'production', VECTOR_SEED: 'production' }).errors)).toEqual(['VECTOR_AUTH']);
    expect(vars(parse({ NODE_ENV: 'production', VECTOR_SEED: 'production', VECTOR_AUTH: 'demo' }).errors)).toEqual(['VECTOR_AUTH']);
  });

  it('sign-in through Clavis needs its secret, the client and the rights read in Clavis', () => {
    expect(vars(parse({ VECTOR_AUTH: 'entra' }).errors)).toEqual([
      'VECTOR_SESSION_SECRET', 'ENTRA_CLIENT_ID', 'ENTRA_CLIENT_SECRET', 'ENTRA_REDIRECT_URI', 'ENTRA_ISSUER', 'VECTOR_ACCESS_FROM_CLAVIS',
    ]);
    const ok = parse({
      VECTOR_AUTH: 'entra', VECTOR_SESSION_SECRET: 'x'.repeat(40), ENTRA_ISSUER: 'https://clavis.example', ENTRA_CLIENT_ID: 'vector',
      ENTRA_CLIENT_SECRET: 'secret-value', ENTRA_REDIRECT_URI: 'https://vector.example/api/auth/callback', VECTOR_ACCESS_FROM_CLAVIS: 'on',
    });
    expect(ok.errors).toEqual([]);
    expect(ok.config.secrets).toEqual(expect.arrayContaining(['x'.repeat(40), 'secret-value']));
  });

  it('e-mails: none by default, file needs its folder (Graph or SMTP not offered yet)', () => {
    expect(parse({}).config.mail).toEqual({ transport: 'none', dir: null, from: 'vector@groupe.example' });
    expect(vars(parse({ VECTOR_MAIL_TRANSPORT: 'file' }).errors)).toEqual(['VECTOR_MAIL_DIR']);
    expect(parse({ VECTOR_MAIL_TRANSPORT: 'file' }).config.mail.transport).toBe('none');
    expect(vars(parse({ VECTOR_MAIL_TRANSPORT: 'smtp' }).errors)).toEqual(['VECTOR_MAIL_TRANSPORT']);
    expect(vars(parse({ VECTOR_MAIL_FROM: 'nope' }).errors)).toEqual(['VECTOR_MAIL_FROM']);
    const file = parse({ VECTOR_MAIL_TRANSPORT: 'File', VECTOR_MAIL_DIR: 'mail', VECTOR_MAIL_FROM: 'it@demo.example' });
    expect(file.errors).toEqual([]);
    expect(file.config.mail).toEqual({ transport: 'file', dir: path.join(cwd, 'mail'), from: 'it@demo.example' });
    expect(vars(parse({ NODE_ENV: 'production', VECTOR_AUTH: 'demo', VECTOR_MAIL_TRANSPORT: 'file', VECTOR_MAIL_DIR: 'm' }).warnings)).toContain('VECTOR_MAIL_TRANSPORT');
  });

  it('API of Vector (DV-1): closed by default; keys per tool, masked, never quoted in a message', () => {
    expect(parse({}).config.api).toEqual({ clients: [], sparePartsSite: null });
    const key = 'modulus-key-0123456789';
    const r = parse({ VECTOR_API_TOKENS: `modulus=${key}`, VECTOR_API_SECRETS: 'modulus=secret-0123456789abcdef', VECTOR_SPARE_PARTS_SITE: 'magasin-pieces' });
    expect(r.errors).toEqual([]);
    expect(r.config.api).toEqual({ clients: [{ tool: 'modulus', token: key, secret: 'secret-0123456789abcdef' }], sparePartsSite: 'magasin-pieces' });
    expect(r.config.secrets).toEqual(expect.arrayContaining([key, 'secret-0123456789abcdef']));
    const bad = parse({ VECTOR_API_TOKENS: 'modulus=short', VECTOR_SPARE_PARTS_SITE: 'Magasin Pièces' });
    expect(vars(bad.errors)).toEqual(['VECTOR_API_TOKENS', 'VECTOR_SPARE_PARTS_SITE']);
    expect(formatIssues(bad.errors).join(' ')).not.toContain('short');
    expect(bad.config.api.clients).toEqual([]);
  });

  it('Keystone chrono check (DK-3): off by default, simulation or views, anything else refused', () => {
    expect(parse({}).config.keystone).toEqual({ chrono: 'off' });
    expect(parse({ VECTOR_KEYSTONE_CHRONO: 'Views' }).config.keystone).toEqual({ chrono: 'views' });
    expect(parse({ VECTOR_KEYSTONE_CHRONO: 'simulation' }).config.keystone).toEqual({ chrono: 'simulation' });
    expect(vars(parse({ VECTOR_KEYSTONE_CHRONO: 'api' }).errors)).toEqual(['VECTOR_KEYSTONE_CHRONO']);
    expect(vars(parse({ NODE_ENV: 'production', VECTOR_AUTH: 'demo', VECTOR_KEYSTONE_CHRONO: 'simulation' }).warnings)).toContain('VECTOR_KEYSTONE_CHRONO');
  });

  it('VECTOR_SUITE_TASKS: simulation on a demo database, off otherwise; simulation refused with the production seed', () => {
    expect(parse({}).config.suiteTasks).toBe('simulation');
    expect(parse({ VECTOR_SEED: 'production', VECTOR_AUTH: 'entra' }).config.suiteTasks).toBe('off');
    expect(parse({ VECTOR_SUITE_TASKS: 'Views' }).config.suiteTasks).toBe('views');
    expect(vars(parse({ VECTOR_SUITE_TASKS: 'live' }).errors)).toEqual(['VECTOR_SUITE_TASKS']);
    const refused = parse({ VECTOR_SEED: 'production', VECTOR_SUITE_TASKS: 'simulation' });
    expect(vars(refused.errors)).toContain('VECTOR_SUITE_TASKS');
    expect(refused.config.suiteTasks).toBe('off');
  });

  it('redactUrl hides the password; every variable is known', () => {
    expect(redactUrl(DB)).toBe('postgres://vector_app:***@db:5432/atrium');
    expect(redactUrl('nope')).toBe('[invalid URL]');
    expect(CONFIG_VARIABLES).toContain('DATABASE_URL');
    expect(CONFIG_VARIABLES.some((v) => v.startsWith('KEYSTONE_'))).toBe(false);
  });
});
