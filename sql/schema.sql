-- ============================================================
-- Passaporte de Projeto — Schema Supabase (Postgres)
-- ============================================================

create table if not exists projects (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  github_repo text not null unique,
  created_at timestamptz not null default now()
);

create table if not exists project_events (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  source text not null check (source in ('github_commit', 'manual_note', 'ai_summary')),
  commit_sha text,
  author text,
  message text,
  diff_summary text,
  files_changed text[],
  reasoning text,
  created_at timestamptz not null default now()
);

create table if not exists passports (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  version int not null,
  summary_text text not null,
  current_stage text,
  key_decisions text[],
  open_questions text[],
  tech_stack text[],
  covers_events_from timestamptz,
  covers_events_to timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_events_project on project_events(project_id, created_at desc);
create index if not exists idx_passports_project on passports(project_id, version desc);

alter table projects enable row level security;
alter table project_events enable row level security;
alter table passports enable row level security;

create policy "leitura publica projects" on projects for select using (true);
create policy "leitura publica project_events" on project_events for select using (true);
create policy "leitura publica passports" on passports for select using (true);
