import pg from "pg";
import { config } from "./config.js";

export const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 15, options: "-c jit=off" });
pool.on("error", (e) => console.error("DB байланыс қатесі", e.message));

export type Db = pg.Pool | pg.PoolClient;

export async function q<T extends pg.QueryResultRow = any>(sql: string, params: unknown[] = [], db: Db = pool): Promise<T[]> {
  return (await db.query<T>(sql, params)).rows;
}
export async function one<T extends pg.QueryResultRow = any>(sql: string, params: unknown[] = [], db: Db = pool): Promise<T | undefined> {
  return (await q<T>(sql, params, db))[0];
}
export async function tx<T>(fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query("begin");
    const r = await fn(c);
    await c.query("commit");
    return r;
  } catch (e) {
    await c.query("rollback").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

// Әр элемент бір рет қана орындалады. Бар миграцияны өзгертпеңіз, соңына жаңасын қосыңыз.
const migrations: string[] = [
  `
  create table users (
    id bigint generated always as identity primary key,
    email text not null unique,
    name text not null,
    phone text not null,
    password_hash text not null,
    is_admin boolean not null default false,
    blocked boolean not null default false,
    trial_ends_at timestamptz not null,
    paid_until timestamptz,
    created_at timestamptz not null default now()
  );
  create table sessions (
    token_hash text primary key,
    user_id bigint not null references users on delete cascade,
    expires_at timestamptz not null
  );
  create table password_resets (
    token_hash text primary key,
    user_id bigint not null references users on delete cascade,
    expires_at timestamptz not null
  );
  create table payments (
    id bigint generated always as identity primary key,
    user_id bigint not null references users on delete cascade,
    months int not null check (months between 1 and 24),
    amount_kzt int not null,
    paid_until timestamptz not null,
    recorded_by bigint references users on delete set null,
    created_at timestamptz not null default now()
  );

  create table projects (
    id bigint generated always as identity primary key,
    user_id bigint not null references users on delete cascade,
    slug text not null unique,
    title text not null,
    blocked boolean not null default false,
    active_version_id bigint,
    created_at timestamptz not null default now()
  );
  create index on projects (user_id);
  create table blobs (
    hash text primary key,
    data bytea not null,
    size int not null
  );
  create table draft_files (
    project_id bigint not null references projects on delete cascade,
    path text not null,
    hash text not null references blobs,
    primary key (project_id, path)
  );
  create index on draft_files (hash);
  create table versions (
    id bigint generated always as identity primary key,
    project_id bigint not null references projects on delete cascade,
    number int not null,
    note text not null default '',
    created_at timestamptz not null default now(),
    unique (project_id, number)
  );
  create table version_files (
    version_id bigint not null references versions on delete cascade,
    path text not null,
    hash text not null references blobs,
    primary key (version_id, path)
  );
  create index on version_files (hash);
  alter table projects add foreign key (active_version_id) references versions on delete set null;
  create table domains (
    id bigint generated always as identity primary key,
    project_id bigint not null references projects on delete cascade,
    domain text not null,
    token text not null,
    verified_at timestamptz,
    unique (project_id, domain)
  );
  create unique index domains_verified on domains (domain) where verified_at is not null;

  create table oauth_clients (
    client_id text primary key,
    data jsonb not null,
    created_at timestamptz not null default now()
  );
  create table oauth_requests (
    id text primary key,
    client_id text not null references oauth_clients on delete cascade,
    params jsonb not null,
    expires_at timestamptz not null
  );
  create table oauth_codes (
    code_hash text primary key,
    client_id text not null references oauth_clients on delete cascade,
    user_id bigint not null references users on delete cascade,
    code_challenge text not null,
    redirect_uri text not null,
    expires_at timestamptz not null
  );
  create table oauth_tokens (
    token_hash text primary key,
    kind text not null check (kind in ('access','refresh')),
    family text not null,
    client_id text not null references oauth_clients on delete cascade,
    user_id bigint not null references users on delete cascade,
    expires_at timestamptz not null,
    used_at timestamptz,
    created_at timestamptz not null default now()
  );
  create index on oauth_tokens (family);
  create index on oauth_tokens (user_id);

  create table reports (
    id bigint generated always as identity primary key,
    site text not null,
    reason text not null,
    contact text not null default '',
    resolved boolean not null default false,
    created_at timestamptz not null default now()
  );
  create table audit (
    id bigint generated always as identity primary key,
    user_id bigint references users on delete set null,
    action text not null,
    detail text not null default '',
    created_at timestamptz not null default now()
  );
  create index on audit (created_at);
  `,
  `
  alter table users add compute_mb int not null default 0;
  create table services (
    id bigint generated always as identity primary key,
    project_id bigint not null references projects on delete cascade,
    name text not null,
    type text not null check (type in ('web','private','worker','cron','postgres','keyvalue')),
    runtime text check (runtime in ('node','python')),
    start_cmd text not null default '',
    schedule text not null default '',
    suspended boolean not null default false,
    config_rev int not null default 1,
    image text,
    container text,
    failed_key text,
    status text not null default 'new',
    detail text not null default '',
    db_bytes bigint not null default 0,
    created_at timestamptz not null default now(),
    unique (project_id, name)
  );
  create table service_env (
    service_id bigint not null references services on delete cascade,
    key text not null,
    value text not null,
    primary key (service_id, key)
  );
  create table builds (
    id bigint generated always as identity primary key,
    service_id bigint not null references services on delete cascade,
    number int not null,
    status text not null default 'queued' check (status in ('queued','building','starting','live','failed')),
    log text not null default '',
    image text,
    prev_image text,
    created_at timestamptz not null default now(),
    finished_at timestamptz,
    unique (service_id, number)
  );
  create table build_files (
    build_id bigint not null references builds on delete cascade,
    path text not null,
    hash text not null references blobs,
    primary key (build_id, path)
  );
  create index on build_files (hash);
  create table cron_runs (
    id bigint generated always as identity primary key,
    service_id bigint not null references services on delete cascade,
    scheduled_at timestamptz not null,
    status text not null default 'queued' check (status in ('queued','running','ok','failed','skipped')),
    log text not null default '',
    finished_at timestamptz,
    unique (service_id, scheduled_at)
  );
  -- Дерек томын runner тек осы жазба бойынша өшіреді: база уақытша бос көрінсе де, ештеңе жоғалмайды.
  create table tombstones (
    service_id bigint primary key,
    type text not null,
    project_id bigint not null,
    created_at timestamptz not null default now()
  );
  create function service_tombstone() returns trigger language plpgsql as $$
  begin
    insert into tombstones (service_id, type, project_id) values (old.id, old.type, old.project_id);
    return old;
  end $$;
  create trigger services_deleted after delete on services for each row execute function service_tombstone();
  `,
  // Кім жариялады: claude, panel. Ескі жазбаларда бос.
  `alter table versions add source text not null default '';
  create index on audit (user_id, id);`,
  `alter table projects add paused boolean not null default false, add paused_text text not null default '';
  create table visit_days (project_id bigint not null references projects on delete cascade, day date not null, people int not null, primary key (project_id, day));
  create table visit_pages (project_id bigint not null references projects on delete cascade, day date not null, path text not null, views int not null, primary key (project_id, day, path));
  create table visit_marks (project_id bigint not null references projects on delete cascade, day date not null, who text not null, primary key (project_id, day, who));`,
  `alter table users add plan text not null default 'trial' check (plan in ('trial','start','business','pro')),
    add wants_plan text, add wants_months int, add wants_at timestamptz;
  update users set plan = 'business' where paid_until is not null;
  alter table payments add plan text not null default '';`,
  `alter table users add extra_mem int not null default 0, add extra_db int not null default 0, add wants_extra text;
  alter table payments drop constraint if exists payments_months_check;
  alter table payments add constraint payments_months_check check (months between 0 and 24);
  alter table services add db_locked boolean not null default false;
  -- Жобаға емес, клиентке байланған: жобаны өшіріп қайта ашқанмен, шек жаңармайды.
  create table traffic (user_id bigint not null references users on delete cascade, month date not null, bytes bigint not null, primary key (user_id, month));`,
  `create table logs (id bigint generated always as identity primary key, project_id bigint not null references projects on delete cascade, at timestamptz not null default now(), kind text not null, text text not null);
  create index on logs (project_id, id);
  insert into logs (project_id, at, kind, text) select project_id, created_at, 'ok', 'Опубликована версия ' || number || case when note = '' then '' else ': ' || note end from versions order by created_at;`,
  // Айнымалылар енді бүкіл жобаға ортақ: бот пен серверге бір токенді екі рет жазудың қажеті жоқ.
  `create table project_env (project_id bigint not null references projects on delete cascade, key text not null, value text not null, updated_at timestamptz not null default now(), primary key (project_id, key));
  insert into project_env (project_id, key, value) select distinct on (s.project_id, e.key) s.project_id, e.key, e.value from service_env e join services s on s.id = e.service_id order by s.project_id, e.key, e.service_id;
  drop table service_env;`,
  // GitHub: қосымшаның кілттері шифрланып жатады. synced: екі жақ соңғы рет келіскен күй (жол → git таңбасы).
  `create table settings (key text primary key, value text not null);
  alter table blobs add git text;
  create table github_accounts (user_id bigint primary key references users on delete cascade, login text not null, repos jsonb not null default '[]', updated_at timestamptz not null default now());
  create table github_links (project_id bigint primary key references projects on delete cascade, repo_id bigint not null, repo text not null, installation_id bigint not null, branch text not null, dir text not null default '',
    auto_pull boolean not null default false, auto_push boolean not null default false, last_sha text not null default '', synced jsonb not null default '{}', synced_at timestamptz, checked_at timestamptz not null default now(), error text not null default '');
  create index on github_links (repo_id);`,
  // Live беттер: өзгеріс туралы хабарды базаның өзі таратады. Бір транзакциядағы бірдей хабар бір рет қана кетеді.
  `create function live_logs() returns trigger language plpgsql as $$ begin
    perform pg_notify('live', p.user_id || ':' || p.id || ':') from (select distinct project_id from fresh) f join projects p on p.id = f.project_id;
    return null;
  end $$;
  create trigger live_logs after insert on logs referencing new table as fresh for each statement execute function live_logs();
  create function live_project() returns trigger language plpgsql as $$ begin
    perform pg_notify('live', coalesce(new.user_id, old.user_id) || ':' || coalesce(new.id, old.id) || ':');
    return null;
  end $$;
  create trigger live_project after insert or update or delete on projects for each row execute function live_project();
  create function live_child() returns trigger language plpgsql as $$ begin
    perform pg_notify('live', p.user_id || ':' || p.id || ':') from projects p where p.id = coalesce(new.project_id, old.project_id);
    return null;
  end $$;
  create trigger live_services after insert or update of status, detail, suspended, image or delete on services for each row execute function live_child();
  create trigger live_domains after insert or update or delete on domains for each row execute function live_child();
  create function live_build() returns trigger language plpgsql as $$ begin
    perform pg_notify('live', p.user_id || ':' || p.id || ':') from services s join projects p on p.id = s.project_id where s.id = new.service_id;
    return null;
  end $$;
  create trigger live_builds after insert or update of status on builds for each row execute function live_build();
  create function live_user() returns trigger language plpgsql as $$ begin
    perform pg_notify('live', coalesce(new.user_id, old.user_id) || '::');
    return null;
  end $$;
  create trigger live_tokens after insert or delete on oauth_tokens for each row execute function live_user();`,
  // Жылдамдық: соңғы 24 сағаттың жүктемесі мен қателері бүкіл журналды қарамай табылады.
  `create index on logs (project_id, at);
  create index on logs (project_id, id) where kind = 'error';`,
  // Workflows: қадамдары сақталатын процестер. Sandboxes: бөтен кодты оқшау орындау. system: платформаның өзін-өзі тексеретін аккаунты.
  `alter table services drop constraint services_type_check;
  alter table services add constraint services_type_check check (type in ('web','private','worker','cron','postgres','keyvalue','workflow','sandbox'));
  alter table users add system boolean not null default false;
  alter table builds add steps jsonb;
  create table workflow_runs (
    id bigint generated always as identity primary key,
    service_id bigint not null references services on delete cascade,
    number int not null,
    status text not null default 'queued' check (status in ('queued','running','ok','failed','cancelled')),
    source text not null default '',
    image text not null,
    steps jsonb not null,
    input text not null default 'null',
    output text not null default 'null',
    scheduled_at timestamptz,
    created_at timestamptz not null default now(),
    started_at timestamptz,
    finished_at timestamptz,
    unique (service_id, number),
    unique (service_id, scheduled_at)
  );
  create index on workflow_runs (service_id) where status in ('queued','running');
  create table workflow_steps (
    run_id bigint not null references workflow_runs on delete cascade,
    idx int not null,
    name text not null,
    status text not null check (status in ('running','waiting','ok','failed')),
    attempt int not null default 0,
    log text not null default '',
    output text not null default 'null',
    started_at timestamptz not null default now(),
    finished_at timestamptz,
    primary key (run_id, idx)
  );
  create table sandbox_runs (
    id bigint generated always as identity primary key,
    service_id bigint not null references services on delete cascade,
    status text not null check (status in ('ok','failed','timeout')),
    source text not null default '',
    code text not null,
    output text not null default '',
    exit_code int not null,
    ms int not null,
    created_at timestamptz not null default now()
  );
  create index on sandbox_runs (service_id, id);
  create trigger live_workflows after insert or update of status on workflow_runs for each row execute function live_build();
  create trigger live_crons after insert or update of status on cron_runs for each row execute function live_build();`,
  // «Бизнес» тарифі алынды.
  `update users set plan = 'start' where plan = 'business'; update users set wants_plan = null, wants_months = null, wants_at = null where wants_plan = 'business';`,
  // Бұрын бот іздеген жоқ адрестер де қате деп жазылған. Енді олар – жай сұрау.
  `update logs set kind = 'req' where kind = 'error' and (text ~ '^[A-Z]+ \\S+ 4\\d\\d ' or (text ~ '^[A-Z]+ /' and length(text) >= 490));`,
  // Админ: клиент қайдан келді, қашан соңғы рет кірді, админнің өз белгісі; сервердің тарихы.
  `alter table users add last_seen_at timestamptz, add source text not null default '', add device text not null default '', add note text not null default '';
  update users u set last_seen_at = (select max(created_at) from audit where user_id = u.id);
  create table server_metrics (at timestamptz primary key default now(), cpu real not null, mem_used bigint not null, mem_total bigint not null, disk_used bigint not null, disk_total bigint not null);
  create index on audit (user_id, id);`,
  // Дайын үлгімен жасалған сайттың формасы.
  `alter table projects add tpl jsonb;`,
  // WhatsApp Business: жіберілген нұсқаулықтар, келген хабарлар, бас тартқандар.
  `create table wa_messages (id bigint generated always as identity primary key, user_id bigint not null references users on delete cascade, kind text not null, phone text not null, status text not null default 'queued',
     error text not null default '', wamid text unique, tries int not null default 0, send_at timestamptz not null default now(), created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique (phone, kind));
   create table wa_inbox (wamid text primary key, phone text not null, body text not null, answered boolean not null default false, at timestamptz not null default now());
   create index on wa_inbox (phone, at);
   create table wa_stops (phone text primary key, at timestamptz not null default now());`,
  // WhatsApp ережелері мен рассылка: кімнің келіскені, қай үлгі, қолмен жіберілгендер.
  `alter table users add wa_ok_at timestamptz;
   alter table wa_messages add template text not null default '', add info text not null default '';
   create index on wa_messages (created_at);
   create index on wa_messages (kind);
   create table wa_campaigns (id bigint generated always as identity primary key, template text not null, title text not null, target text not null, created_by bigint references users on delete set null, created_at timestamptz not null default now());`,
  // WhatsApp чаты: екі жақтың хабары бір жерде, файлдарымен.
  `create table wa_log (id bigint generated always as identity primary key, phone text not null, dir text not null check (dir in ('in', 'out')), kind text not null default 'text', body text not null default '', file text, mid text unique,
     quote bigint, status text not null default '', error text not null default '', by_id bigint references users on delete set null, at timestamptz not null default now());
   create index on wa_log (phone, id);
   create table wa_chats (phone text primary key, name text not null default '', last_in timestamptz, last_at timestamptz not null default now(), unread int not null default 0, auto_at timestamptz);
   create index on wa_chats (last_at);
   create table wa_files (id text primary key, name text not null, type text not null, data bytea not null, shared boolean not null, at timestamptz not null default now());
   insert into wa_log (phone, dir, body, mid, at) select phone, 'in', body, wamid, at from wa_inbox order by at;
   insert into wa_chats (phone, last_in, last_at, unread) select phone, max(at), max(at), count(*)::int from wa_inbox group by 1;
   drop table wa_inbox;`,
  // Нөмірді растау: бір расталған нөмір бір ғана аккаунтта болады.
  `alter table users add phone_ok_at timestamptz, add wa_code text, add wa_code_at timestamptz;
   create unique index users_phone_ok on users (phone) where phone_ok_at is not null;
   create unique index users_wa_code on users (wa_code) where wa_code is not null;
   create table wa_codes (id bigint generated always as identity primary key, user_id bigint not null references users on delete cascade, phone text not null, hash text not null, mid text unique, tries int not null default 0, error text not null default '', used_at timestamptz, at timestamptz not null default now());
   create index on wa_codes (user_id, id); create index on wa_codes (at);`,
  // Нөмірді растау алынды.
  `drop table wa_codes; drop index users_phone_ok, users_wa_code; alter table users drop phone_ok_at, drop wa_code, drop wa_code_at;`,
];

export async function migrate(): Promise<void> {
  await tx(async (c) => {
    await c.query("select pg_advisory_xact_lock(727274)");
    await c.query("create table if not exists schema_version (n int not null)");
    const cur = (await one<{ n: number }>("select n from schema_version", [], c))?.n ?? 0;
    for (const sql of migrations.slice(cur)) await c.query(sql);
    await c.query("delete from schema_version");
    await c.query("insert into schema_version values ($1)", [migrations.length]);
  });
}

export async function audit(userId: string | null, action: string, detail = "", db: Db = pool): Promise<void> {
  await q("insert into audit (user_id, action, detail) values ($1,$2,$3)", [userId, action, detail.slice(0, 500)], db);
}
