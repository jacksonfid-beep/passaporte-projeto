// api/webhook/github.js
//
// Recebe o webhook de "push" do GitHub, extrai o que importa
// (sem guardar o diff bruto inteiro) e grava um project_event.
//
// Configuração necessária no repo do GitHub:
//   Settings > Webhooks > Add webhook
//   Payload URL: https://<seu-dominio>/api/webhook/github
//   Content type: application/json
//   Secret: mesmo valor de GITHUB_WEBHOOK_SECRET abaixo
//   Events: "Just the push event"

import crypto from "crypto";
import { createClient } from "@supabase/supabase-js";

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

// Desliga o bodyParser padrão do Next.js: precisamos do corpo bruto (string),
// exatamente como o GitHub o assinou, para validar a assinatura corretamente.
// Parsear primeiro e re-serializar com JSON.stringify quase sempre gera uma
// string diferente da original e faz a verificação falhar.
export const config = {
  api: {
    bodyParser: false,
  },
};

function readRawBody(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (chunk) => (data += chunk));
    req.on("end", () => resolve(data));
    req.on("error", reject);
  });
}

function verifySignature(payloadRaw, signatureHeader, secret) {
  if (!signatureHeader) return false;
  const hmac = crypto.createHmac("sha256", secret);
  const digest = "sha256=" + hmac.update(payloadRaw).digest("hex");
  const a = Buffer.from(digest);
  const b = Buffer.from(signatureHeader);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "method not allowed" });
  }

  const rawBody = await readRawBody(req);
  const signature = req.headers["x-hub-signature-256"];

  if (!verifySignature(rawBody, signature, process.env.GITHUB_WEBHOOK_SECRET)) {
    return res.status(401).json({ error: "invalid signature" });
  }

  const payload = JSON.parse(rawBody);
  const repoFullName = payload.repository?.full_name;

  if (!repoFullName) {
    return res.status(400).json({ error: "missing repository info" });
  }

  // encontra o projeto cadastrado para esse repo
  const { data: project, error: projectErr } = await supabase
    .from("projects")
    .select("id")
    .eq("github_repo", repoFullName)
    .single();

  if (projectErr || !project) {
    // repo não está mapeado para nenhum projeto ainda — ignora silenciosamente
    return res.status(200).json({ ok: true, skipped: "repo not registered" });
  }

  const commits = payload.commits || [];

  const events = commits.map((commit) => ({
    project_id: project.id,
    source: "github_commit",
    commit_sha: commit.id,
    author: commit.author?.name || commit.author?.username,
    message: commit.message,
    files_changed: [
      ...(commit.added || []),
      ...(commit.modified || []),
      ...(commit.removed || []),
    ],
    // diff_summary e reasoning ficam nulos aqui — são preenchidos depois
    // por um job separado que chama a IA para resumir o diff real (ver lib/summarize-diff.js)
  }));

  if (events.length > 0) {
    const { error: insertErr } = await supabase.from("project_events").insert(events);
    if (insertErr) {
      console.error("erro ao inserir eventos:", insertErr);
      return res.status(500).json({ error: "failed to store events" });
    }
  }

  return res.status(200).json({ ok: true, events_stored: events.length });
}

