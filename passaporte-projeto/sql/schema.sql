-- ============================================================
-- Passaporte de Projeto — Schema Supabase (Postgres)
-- ============================================================

create table if not exists projects (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  github_repo text not null unique,       -- ex: "usuario/ceo-ia-eventos"
  created_at timestamptz not null default now()
);

-- Cada entrada é um "evento" de mudança no projeto: um commit, mas também
-- pode ser uma decisão registrada manualmente (texto livre) entre commits.
create table if not exists project_events (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  source text not null check (source in ('github_commit', 'manual_note', 'ai_summary')),

  -- dados brutos do evento
  commit_sha text,                         -- preenchido quando source = github_commit
  author text,
  message text,                            -- mensagem do commit ou nota manual
  diff_summary text,                       -- diff resumido (não o diff bruto inteiro)
  files_changed text[],                    -- lista de arquivos tocados

  -- a parte que realmente importa: o "porquê"
  reasoning text,                          -- raciocínio/decisão por trás da mudança, quando capturável

  created_at timestamptz not null default now()
);

-- O "passaporte" em si: resumo neutro gerado para handoff entre plataformas.
-- Cada vez que o usuário clica em "gerar resumo" na dashboard, nasce uma
-- nova versão — assim dá pra comparar a evolução do contexto ao longo do pipeline.
create table if not exists passports (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  version int not null,                    -- 1, 2, 3... por projeto

  -- o resumo em si, em linguagem natural, neutro de plataforma
  summary_text text not null,

  -- metadados estruturados extraídos pela IA (facilita renderizar a dashboard)
  current_stage text,                      -- ex: "V0 → Manus"
  key_decisions text[],                    -- lista curta de decisões importantes
  open_questions text[],                   -- pontos ainda em aberto
  tech_stack text[],                       -- stack detectada/declarada

  covers_events_from timestamptz,          -- a partir de qual evento esse resumo cobre
  covers_events_to timestamptz,

  created_at timestamptz not null default now()
);

create index if not exists idx_events_project on project_events(project_id, created_at desc);
create index if not exists idx_passports_project on passports(project_id, version desc);
