// One small interface over two Postgres engines:
//  - DATABASE_URL set: a real Postgres server (use this for anything you host)
//  - otherwise: PGlite, Postgres compiled to run inside Node, stored in ./data
import { mkdirSync } from 'node:fs';
import { giveBasicRoles } from './access.js';

const SCHEMA = `
create table if not exists users (
  id text primary key, email text not null unique, name text not null,
  password text not null, is_admin boolean not null default false,
  created_at timestamptz not null default now());
create table if not exists sessions (
  token_hash text primary key, user_id text not null references users(id) on delete cascade,
  expires_at timestamptz not null);
create table if not exists shows (
  id text primary key, title text not null, rev integer not null default 0,
  created_at timestamptz not null default now());
create table if not exists members (
  show_id text not null references shows(id) on delete cascade,
  user_id text not null references users(id) on delete cascade,
  role text not null, primary key (show_id, user_id));
create table if not exists records (
  show_id text not null references shows(id) on delete cascade,
  id text not null, type text not null, data jsonb not null default '{}'::jsonb,
  deleted boolean not null default false, rev integer not null,
  primary key (show_id, id));
create index if not exists records_rev on records (show_id, rev);
create table if not exists sync_clients (
  show_id text not null references shows(id) on delete cascade,
  client_id text not null, last_seq double precision not null,
  primary key (show_id, client_id));
create table if not exists files (
  show_id text not null references shows(id) on delete cascade,
  id text not null, mime text not null, bytes bytea not null,
  primary key (show_id, id));
create table if not exists tokens (
  token_hash text primary key, kind text not null, show_id text references shows(id) on delete cascade,
  user_id text references users(id) on delete cascade, role text, expires_at timestamptz not null);
alter table shows add column if not exists share_token text unique;
alter table users add column if not exists profile jsonb not null default '{}'::jsonb;
alter table users add column if not exists avatar bytea;
alter table users add column if not exists suspended boolean not null default false;
alter table users add column if not exists last_seen timestamptz;
create table if not exists site_settings (key text primary key, value text not null);
create table if not exists admin_log (
  seq serial primary key, at timestamptz not null default now(), who text not null, what text not null);
create table if not exists messages (
  seq serial primary key, id text not null unique, channel text not null,
  user_id text references users(id) on delete set null,
  body text not null, deleted boolean not null default false,
  created_at timestamptz not null default now());
create index if not exists messages_channel on messages (channel, seq);
create table if not exists chat_reads (
  user_id text not null references users(id) on delete cascade,
  channel text not null, seq integer not null, primary key (user_id, channel));
create table if not exists show_roles (
  id text primary key, show_id text not null references shows(id) on delete cascade,
  name text not null, access text not null);
create table if not exists member_roles (
  show_id text not null, user_id text not null, role_id text not null references show_roles(id) on delete cascade,
  primary key (show_id, user_id, role_id),
  foreign key (show_id, user_id) references members(show_id, user_id) on delete cascade);
create table if not exists backups (
  id text primary key, show_id text not null references shows(id) on delete cascade,
  at timestamptz not null default now(), made_by text, cues integer not null, body text not null);
create index if not exists backups_show on backups (show_id, at);
create table if not exists site_example (
  only_one boolean primary key default true check (only_one),
  show_id text not null references shows(id) on delete cascade);
create table if not exists locks (
  show_id text not null references shows(id) on delete cascade,
  item_id text not null, password text not null, primary key (show_id, item_id));
create table if not exists unlocks (
  key_hash text not null, show_id text not null, item_id text not null, expires_at timestamptz not null,
  primary key (key_hash, show_id, item_id),
  foreign key (show_id, item_id) references locks(show_id, item_id) on delete cascade);
alter table files alter column bytes set storage external;
alter table users add column if not exists suspend_note text;
alter table users add column if not exists suspended_at timestamptz;
alter table messages add column if not exists appeal text;
alter table messages add column if not exists todo text;
create table if not exists reminded (
  show_id text not null references shows(id) on delete cascade,
  day_id text not null, what text not null, primary key (show_id, day_id, what));
alter table shows add column if not exists script_token text unique;
alter table shows add column if not exists details_token text unique;
alter table shows add column if not exists script_cues boolean not null default true;
create table if not exists role_templates (id text primary key, name text not null, access text not null);
alter table show_roles add column if not exists can jsonb;
alter table role_templates add column if not exists can jsonb;
alter table tokens add column if not exists role_id text;
create table if not exists push_subs (
  endpoint text primary key, user_id text not null references users(id) on delete cascade,
  session_hash text not null references sessions(token_hash) on delete cascade,
  p256dh text not null, auth text not null, shows boolean not null default true);
create index if not exists push_subs_user on push_subs (user_id);
alter table members add column if not exists pin text;
create unique index if not exists members_pin on members (show_id, pin);
insert into site_settings select 'owner', id from users where is_admin order by created_at limit 1 on conflict do nothing;
`;

export async function openDb({ url = process.env.DATABASE_URL, dir = process.env.DATA_DIR || './data/pg' } = {}) {
  let db;
  if (url) {
    const { default: pg } = await import('pg');
    const pool = new pg.Pool({ connectionString: url, max: 8 });
    pool.on('error', (e) => console.error('Idle database connection dropped:', e.message));
    db = {
      q: async (sql, params) => (await pool.query(sql, params)).rows,
      tx: async (fn) => {
        const c = await pool.connect();
        try {
          await c.query('begin');
          const out = await fn(async (sql, params) => (await c.query(sql, params)).rows);
          await c.query('commit');
          return out;
        } catch (e) {
          await c.query('rollback').catch(() => {});
          throw e;
        } finally { c.release(); }
      },
      exec: (sql) => pool.query(sql),
      close: () => pool.end(),
    };
  } else {
    const { PGlite } = await import('@electric-sql/pglite');
    if (dir !== 'memory://') mkdirSync(dir, { recursive: true });
    const lite = await PGlite.create(dir);
    db = {
      q: async (sql, params) => (await lite.query(sql, params)).rows,
      tx: (fn) => lite.transaction((t) => fn(async (sql, params) => (await t.query(sql, params)).rows)),
      exec: (sql) => lite.exec(sql),
      close: () => lite.close(),
    };
  }
  await db.exec(SCHEMA);
  await giveBasicRoles(db);
  return db;
}
