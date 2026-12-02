// api/eventos/nota-manual.js
//
// Registra um project_event com source = "manual_note" — para decisões
// tomadas fora de um commit (ex: conversa com cliente, escolha de arquitetura
// decidida numa reunião, ajuste de direção do projeto).

import { createClient } from "@supabase/supabase-js";

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "method not allowed" });
  }

  const { project_id, message, reasoning, author } = req.body || {};

  if (!project_id || !message) {
    return res.status(400).json({ error: "project_id e message são obrigatórios" });
  }

  const { data, error } = await supabase
    .from("project_events")
    .insert({
      project_id,
      source: "manual_note",
      message,
      reasoning: reasoning || null,
      author: author || null,
    })
    .select()
    .single();

  if (error) {
    console.error("erro ao criar nota manual:", error);
    return res.status(500).json({ error: "falha ao registrar nota" });
  }

  return res.status(201).json({ ok: true, event: data });
};

