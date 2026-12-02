# Passaporte de Projeto

Esqueleto técnico inicial: webhook do GitHub → histórico estruturado no Supabase → geração de resumo neutro via IA, pronto para colar na próxima plataforma do pipeline.

## Estrutura

```
sql/schema.sql               -> tabelas do Supabase (projects, project_events, passports)
lib/summarize-diff.js        -> busca o diff real de cada commit e resume via IA
pages/index.js                -> dashboard (Next.js)
pages/api/webhook/github.js   -> recebe push do GitHub e grava eventos
pages/api/resumo/gerar.js     -> botão "Gerar Passaporte": resume eventos novos via IA
pages/api/eventos/processar-diffs.js -> enriquece commits pendentes com diff real
pages/api/eventos/nota-manual.js     -> registra decisão manual (fora de commit)
pages/api/projetos/criar.js          -> cadastra projeto e tenta criar o webhook sozinho
```

Importante: as rotas ficam em `pages/api/`, não em `api/` solto — é assim que o Next.js as expõe como `/api/...`.

## Passo a passo para colocar no ar

1. **Supabase**: criar projeto, rodar `sql/schema.sql` no SQL Editor.
2. **Variáveis de ambiente** (Vercel/Netlify) — copiar `.env.example` e preencher:
   - `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`
   - `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` (a dashboard usa essas no navegador)
   - `GITHUB_WEBHOOK_SECRET` (você escolhe, texto livre)
   - `GITHUB_API_TOKEN` (permissões: leitura de conteúdo + `admin:repo_hook`)
   - `APP_PUBLIC_URL` (a URL do deploy, ex: `https://seu-app.vercel.app`)
   - `ANTHROPIC_API_KEY`
3. Fazer o deploy (Vercel é o caminho mais direto para projeto Next.js).
4. Na dashboard, clicar em **"+ Cadastrar novo projeto"** e informar nome + `usuario/repo`. Com as variáveis acima preenchidas, o webhook é criado sozinho no GitHub; se faltar alguma, a dashboard mostra o passo a passo manual.
5. Fazer um commit de teste no repo e clicar em **"Gerar Passaporte"** — isso processa os diffs pendentes e gera o resumo numa tacada só.

## Dashboard

`pages/index.js` (Next.js) lista os projetos cadastrados no Supabase, mostra o botão **"Gerar Passaporte"** por projeto e, ao expandir, o histórico de versões com o texto do resumo e um botão "Copiar resumo" (pronto para colar na próxima IA do pipeline).

Para rodar localmente:

```bash
npm install
cp .env.example .env.local   # preencher as chaves
npm run dev
```

(Se usar Vercel: as mesmas variáveis vão em Project Settings → Environment Variables.)

## Enriquecimento de commits (diff real)

`lib/summarize-diff.js` busca o diff de cada commit pendente via GitHub API e usa a IA para preencher `diff_summary` (o que mudou) e `reasoning` (hipótese do porquê). Disparado via:

```
POST /api/eventos/processar-diffs
Body (opcional): { "project_id": "..." }
```

Rode isso antes de "Gerar Passaporte" (ou agende como cron a cada 10-15min) para que o resumo final já venha com o "porquê" de cada mudança, não só a mensagem crua do commit. Exige a variável `GITHUB_API_TOKEN` (token com leitura nos repos).

Agora também dá pra, direto na dashboard:
- **Cadastrar novo projeto** (nome + repo do GitHub) sem precisar mexer no Supabase.
- **Registrar decisão manual** por projeto (mensagem + "por quê" opcional), que entra no histórico igual um commit e é considerada na próxima geração do passaporte.

Ao clicar em **"Gerar Passaporte"**, a dashboard primeiro chama `processar-diffs` (analisa commits pendentes) e só então gera o resumo — um único clique cobre o fluxo inteiro.

Ao cadastrar um projeto novo, a dashboard tenta criar o webhook sozinha via GitHub API (precisa de `GITHUB_API_TOKEN` com permissão `admin:repo_hook`, mais `APP_PUBLIC_URL` e `GITHUB_WEBHOOK_SECRET` configurados). Se der certo, confirma e pronto. Se faltar alguma variável ou o GitHub recusar (token sem permissão, por exemplo), cai automaticamente no plano B: mostra o passo a passo manual exato para aquele repositório.

O histórico de versões agora pagina de 5 em 5 (mais recente primeiro), em vez de listar tudo de uma vez.

## Estado atual: funcional de ponta a ponta

Commit no GitHub → webhook → evento salvo → "Gerar Passaporte" processa o diff e gera o resumo → aparece na dashboard, pronto para copiar e colar na próxima plataforma do pipeline.

## Em aberto (melhorias futuras, não bloqueiam o uso)

- Suporte a múltiplos branches (hoje todo push vira evento, independente do branch)
- Editar/apagar uma nota manual depois de salva
- Autenticação na dashboard (hoje qualquer pessoa com a URL e a anon key consegue ler/gerar passaportes)
