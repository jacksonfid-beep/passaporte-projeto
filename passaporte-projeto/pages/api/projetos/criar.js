// api/projetos/criar.js
//
// Cadastra um novo projeto (nome + repo do GitHub), para não depender
// de inserir manualmente na tabela "projects" do Supabase.

import { createClient } from "@supabase/supabase-js";

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "method not allowed" });
  }

  const { name, github_repo } = req.body || {};

  if (!name || !github_repo) {
    return res.status(400).json({ error: "name e github_repo são obrigatórios" });
  }

  // formato esperado: "usuario/repositorio"
  if (!/^[\w.-]+\/[\w.-]+$/.test(github_repo)) {
    return res.status(400).json({ error: "github_repo deve estar no formato 'usuario/repositorio'" });
  }

  const { data, error } = await supabase
    .from("projects")
    .insert({ name, github_repo })
    .select()
    .single();

  if (error) {
    if (error.code === "23505") {
      return res.status(409).json({ error: "já existe um projeto cadastrado para esse repositório" });
    }
    console.error("erro ao criar projeto:", error);
    return res.status(500).json({ error: "falha ao criar projeto" });
  }

  // Tenta criar o webhook automaticamente via GitHub API. Se não der certo
  // (token sem permissão, domínio não configurado etc.), o projeto já foi
  // criado mesmo assim — a dashboard mostra o passo a passo manual como plano B.
  let webhookCriado = false;
  let webhookErro = null;

  if (process.env.GITHUB_API_TOKEN && process.env.APP_PUBLIC_URL && process.env.GITHUB_WEBHOOK_SECRET) {
    try {
      const resp = await fetch(`https://api.github.com/repos/${github_repo}/hooks`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env.GITHUB_API_TOKEN}`,
          Accept: "application/vnd.github+json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: "web",
          active: true,
          events: ["push"],
          config: {
            url: `${process.env.APP_PUBLIC_URL}/api/webhook/github`,
            content_type: "json",
            secret: process.env.GITHUB_WEBHOOK_SECRET,
          },
        }),
      });

      if (resp.ok) {
        webhookCriado = true;
      } else {
        const body = await resp.json().catch(() => ({}));
        webhookErro = body.message || `GitHub API respondeu ${resp.status}`;
      }
    } catch (e) {
      webhookErro = e.message;
    }
  } else {
    webhookErro = "GITHUB_API_TOKEN, APP_PUBLIC_URL ou GITHUB_WEBHOOK_SECRET não configurados";
  }

  return res.status(201).json({ ok: true, project: data, webhook_criado: webhookCriado, webhook_erro: webhookErro });
};

