// lib/summarize-diff.js
//
// Roda depois que um project_event (source = github_commit) já foi salvo
// sem diff_summary/reasoning. Busca o diff real na API do GitHub, manda
// pra IA resumir (o quê + por quê) e atualiza a linha no Supabase.
//
// Pode ser chamado:
//  - por um cron/job separado, varrendo eventos com diff_summary = null
//  - ou direto no final de api/webhook/github.js, de forma assíncrona (fire-and-forget)

import { createClient } from "@supabase/supabase-js";
import Anthropic from "@anthropic-ai/sdk";

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);
const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

const MAX_DIFF_CHARS = 12000; // protege contra diffs gigantes (ex: lockfiles, assets)

async function fetchCommitDiff(repoFullName, commitSha) {
  const res = await fetch(
    `https://api.github.com/repos/${repoFullName}/commits/${commitSha}`,
    {
      headers: {
        Authorization: `Bearer ${process.env.GITHUB_API_TOKEN}`,
        Accept: "application/vnd.github.v3.diff",
      },
    }
  );
  if (!res.ok) {
    throw new Error(`GitHub API respondeu ${res.status} para commit ${commitSha}`);
  }
  return res.text();
}

async function summarizeWithAI(commitMessage, diffText) {
  const truncated = diffText.length > MAX_DIFF_CHARS
    ? diffText.slice(0, MAX_DIFF_CHARS) + "\n...[diff truncado]"
    : diffText;

  const response = await anthropic.messages.create({
    model: "claude-sonnet-4-6",
    max_tokens: 500,
    system: `Você resume um diff de commit em português, para alimentar um histórico
de projeto lido depois por outras IAs. Responda em JSON puro:
{
  "diff_summary": "resumo objetivo do que mudou, 2-4 frases",
  "reasoning": "hipótese do porquê da mudança, com base na mensagem do commit e no diff (ou null se não for possível inferir)"
}`,
    messages: [
      {
        role: "user",
        content: `Mensagem do commit: "${commitMessage}"\n\nDiff:\n${truncated}`,
      },
    ],
  });

  const textBlock = response.content.find((b) => b.type === "text");
  return JSON.parse(textBlock.text.replace(/```json|```/g, "").trim());
}

/**
 * Processa todos os eventos pendentes (diff_summary IS NULL) de um projeto,
 * ou de todos os projetos se nenhum project_id for passado.
 */
export async function processarEventosPendentes(projectId = null) {
  let query = supabase
    .from("project_events")
    .select("id, project_id, commit_sha, message, projects(github_repo)")
    .eq("source", "github_commit")
    .is("diff_summary", null)
    .not("commit_sha", "is", null)
    .limit(20); // processa em lotes pequenos

  if (projectId) query = query.eq("project_id", projectId);

  const { data: pendentes, error } = await query;
  if (error) throw error;

  const resultados = [];

  for (const evento of pendentes || []) {
    const repo = evento.projects?.github_repo;
    if (!repo) continue;

    try {
      const diffText = await fetchCommitDiff(repo, evento.commit_sha);
      const { diff_summary, reasoning } = await summarizeWithAI(evento.message, diffText);

      await supabase
        .from("project_events")
        .update({ diff_summary, reasoning })
        .eq("id", evento.id);

      resultados.push({ event_id: evento.id, ok: true });
    } catch (err) {
      console.error(`Falha ao processar evento ${evento.id}:`, err.message);
      resultados.push({ event_id: evento.id, ok: false, erro: err.message });
    }
  }

  return resultados;
}

