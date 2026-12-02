// api/eventos/processar-diffs.js
//
// Dispara o enriquecimento dos commits pendentes (sem diff_summary/reasoning ainda).
// Pode ser chamado manualmente, ou agendado via cron (ex: Vercel Cron a cada 10min)
// antes de gerar um novo passaporte, pra garantir que o resumo da IA tenha o "porquê"
// de cada commit, não só a mensagem crua.

import { processarEventosPendentes } from "../../../lib/summarize-diff";

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "method not allowed" });
  }

  const { project_id } = req.body || {};

  try {
    const resultados = await processarEventosPendentes(project_id || null);
    return res.status(200).json({
      ok: true,
      processados: resultados.length,
      detalhes: resultados,
    });
  } catch (err) {
    console.error("erro ao processar diffs pendentes:", err);
    return res.status(500).json({ error: "falha ao processar eventos pendentes" });
  }
};

