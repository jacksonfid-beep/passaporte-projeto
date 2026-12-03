// api/resumo/gerar.js
//
// Acionado pelo botão "Gerar Passaporte" na dashboard.
// Pega todos os eventos novos desde o último passaporte gerado,
// manda pra IA resumir em linguagem neutra, e salva como nova versão.

import { createClient } from "@supabase/supabase-js";
import Anthropic from "@anthropic-ai/sdk";

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);
const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

const SYSTEM_PROMPT = `Você gera um "passaporte de projeto": um resumo em português,
em linguagem natural, que qualquer assistente de IA (Claude, ChatGPT, V0, Lovable,
Manus etc.) consiga ler e entender imediatamente onde o projeto está e por quê.

Regras:
- Não use jargão específico de nenhuma plataforma de IA.
- Separe claramente: (1) o que foi feito, (2) por que foi feito assim,
  (3) decisões importantes já tomadas, (4) o que ainda está em aberto.
- Seja direto. Isso vai ser colado em outra IA para dar continuidade ao trabalho.
- Responda em JSON puro, sem markdown, no formato:
{
  "summary_text": "...",
  "current_stage": "...",
  "key_decisions": ["..."],
  "open_questions": ["..."],
  "tech_stack": ["..."]
}`;

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "method not allowed" });
  }

  const { project_id } = req.body;
  if (!project_id) {
    return res.status(400).json({ error: "project_id é obrigatório" });
  }

  try {
    // última versão de passaporte já gerada, pra saber a partir de onde pegar eventos novos
    const { data: lastPassport } = await supabase
      .from("passports")
      .select("version, covers_events_to")
      .eq("project_id", project_id)
      .order("version", { ascending: false })
      .limit(1)
      .single();

    const sinceTimestamp = lastPassport?.covers_events_to || "1970-01-01";
    const nextVersion = (lastPassport?.version || 0) + 1;

    const { data: events, error: eventsErr } = await supabase
      .from("project_events")
      .select("*")
      .eq("project_id", project_id)
      .gt("created_at", sinceTimestamp)
      .order("created_at", { ascending: true });

    if (eventsErr) {
      return res.status(500).json({ error: `falha ao buscar eventos: ${eventsErr.message}` });
    }

    if (!events || events.length === 0) {
      return res.status(200).json({ ok: true, message: "nenhum evento novo desde o último passaporte" });
    }

    const eventsText = events
      .map((e) => {
        if (e.source === "github_commit") {
          const base = `[commit ${e.commit_sha?.slice(0, 7)}] ${e.author}: ${e.message}\nArquivos: ${(e.files_changed || []).join(", ")}`;
          const extras = [
            e.diff_summary ? `Resumo do diff: ${e.diff_summary}` : null,
            e.reasoning ? `Porquê (inferido): ${e.reasoning}` : null,
          ].filter(Boolean);
          return extras.length ? `${base}\n${extras.join("\n")}` : base;
        }
        return `[nota manual] ${e.message}${e.reasoning ? `\nRaciocínio: ${e.reasoning}` : ""}`;
      })
      .join("\n\n");

    let response;
    try {
      response = await anthropic.messages.create({
        model: "claude-sonnet-4-5",
        max_tokens: 2000,
        system: SYSTEM_PROMPT,
        messages: [
          {
            role: "user",
            content: `Eventos do projeto desde o último passaporte:\n\n${eventsText}`,
          },
        ],
      });
    } catch (aiErr) {
      return res.status(502).json({
        error: "falha ao chamar a IA para gerar o resumo",
        detalhe: aiErr?.message || String(aiErr),
        status: aiErr?.status || null,
      });
    }

    const textBlock = response.content.find((b) => b.type === "text");
    if (!textBlock) {
      return res.status(502).json({ error: "IA não retornou texto", raw: JSON.stringify(response.content) });
    }

    let parsed;
    try {
      parsed = JSON.parse(textBlock.text.replace(/```json|```/g, "").trim());
    } catch (e) {
      return res.status(502).json({ error: "IA retornou formato inválido", raw: textBlock.text });
    }

    const { data: saved, error: saveErr } = await supabase
      .from("passports")
      .insert({
        project_id,
        version: nextVersion,
        summary_text: parsed.summary_text,
        current_stage: parsed.current_stage,
        key_decisions: parsed.key_decisions || [],
        open_questions: parsed.open_questions || [],
        tech_stack: parsed.tech_stack || [],
        covers_events_from: events[0].created_at,
        covers_events_to: events[events.length - 1].created_at,
      })
      .select()
      .single();

    if (saveErr) {
      return res.status(500).json({ error: `falha ao salvar passaporte: ${saveErr.message}` });
    }

    return res.status(200).json({ ok: true, passport: saved });
  } catch (err) {
    console.error("erro inesperado em /api/resumo/gerar:", err);
    return res.status(500).json({ error: "erro inesperado", detalhe: err?.message || String(err) });
  }
}
