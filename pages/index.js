// pages/index.js
//
// Dashboard principal: lista os projetos cadastrados, permite gerar
// um novo passaporte com um clique e mostra o histórico de versões
// de cada projeto (mais recente primeiro).

import { useEffect, useState } from "react";
import { createClient } from "@supabase/supabase-js";

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
);

export default function Dashboard() {
  const [projects, setProjects] = useState([]);
  const [passportsByProject, setPassportsByProject] = useState({});
  const [loadingProjectId, setLoadingProjectId] = useState(null);
  const [expandedProjectId, setExpandedProjectId] = useState(null);
  const [error, setError] = useState(null);

  const [showNewProject, setShowNewProject] = useState(false);
  const [newProjectName, setNewProjectName] = useState("");
  const [newProjectRepo, setNewProjectRepo] = useState("");
  const [savingProject, setSavingProject] = useState(false);

  const [noteProjectId, setNoteProjectId] = useState(null);
  const [noteMessage, setNoteMessage] = useState("");
  const [noteReasoning, setNoteReasoning] = useState("");
  const [noteAuthor, setNoteAuthor] = useState("");
  const [savingNote, setSavingNote] = useState(false);

  const [processingDiffsId, setProcessingDiffsId] = useState(null);
  const [justCreatedRepo, setJustCreatedRepo] = useState(null); // mostra o lembrete manual (só quando a criação automática falha)
  const [webhookAutoOk, setWebhookAutoOk] = useState(false); // mostra confirmação quando o webhook foi criado sozinho

  const [historyPage, setHistoryPage] = useState({}); // { [projectId]: paginaAtual }
  const PASSPORTS_PER_PAGE = 5;

  useEffect(() => {
    loadProjects();
  }, []);

  async function loadProjects() {
    const { data, error } = await supabase
      .from("projects")
      .select("*")
      .order("created_at", { ascending: false });
    if (error) {
      setError("Falha ao carregar projetos.");
      return;
    }
    setProjects(data || []);
  }

  async function loadPassports(projectId) {
    const { data, error } = await supabase
      .from("passports")
      .select("*")
      .eq("project_id", projectId)
      .order("version", { ascending: false });
    if (!error) {
      setPassportsByProject((prev) => ({ ...prev, [projectId]: data || [] }));
    }
  }

  async function toggleHistory(projectId) {
    if (expandedProjectId === projectId) {
      setExpandedProjectId(null);
      return;
    }
    setExpandedProjectId(projectId);
    if (!passportsByProject[projectId]) {
      await loadPassports(projectId);
    }
  }

  async function processarDiffsPendentes(projectId) {
    setProcessingDiffsId(projectId);
    setError(null);
    try {
      const res = await fetch("/api/eventos/processar-diffs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ project_id: projectId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Falha ao processar diffs");
    } catch (e) {
      setError(e.message);
      throw e; // deixa quem chamou decidir se interrompe o fluxo
    } finally {
      setProcessingDiffsId(null);
    }
  }

  async function gerarPassaporte(projectId) {
    setLoadingProjectId(projectId);
    setError(null);
    try {
      // garante que os commits pendentes já tenham diff_summary/reasoning
      // antes de montar o resumo final
      await processarDiffsPendentes(projectId);

      const res = await fetch("/api/resumo/gerar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ project_id: projectId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error([data.error || "Falha ao gerar passaporte", data.detalhe, data.status ? `(status ${data.status})` : null].filter(Boolean).join(" — "));
      if (data.message) {
        setError(data.message); // ex: "nenhum evento novo"
      } else {
        await loadPassports(projectId);
        setExpandedProjectId(projectId);
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setLoadingProjectId(null);
    }
  }

  function copiarResumo(text) {
    navigator.clipboard.writeText(text);
  }

  async function criarProjeto() {
    if (!newProjectName || !newProjectRepo) {
      setError("Preencha nome e repositório (usuario/repo).");
      return;
    }
    setSavingProject(true);
    setError(null);
    try {
      const res = await fetch("/api/projetos/criar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newProjectName, github_repo: newProjectRepo }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Falha ao criar projeto");
      if (data.webhook_criado) {
        setWebhookAutoOk(true);
        setTimeout(() => setWebhookAutoOk(false), 6000);
      } else {
        setJustCreatedRepo(newProjectRepo);
      }
      setNewProjectName("");
      setNewProjectRepo("");
      setShowNewProject(false);
      await loadProjects();
    } catch (e) {
      setError(e.message);
    } finally {
      setSavingProject(false);
    }
  }

  async function salvarNota(projectId) {
    if (!noteMessage) {
      setError("Descreva a decisão/nota.");
      return;
    }
    setSavingNote(true);
    setError(null);
    try {
      const res = await fetch("/api/eventos/nota-manual", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          project_id: projectId,
          message: noteMessage,
          reasoning: noteReasoning || null,
          author: noteAuthor || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Falha ao salvar nota");
      setNoteMessage("");
      setNoteReasoning("");
      setNoteAuthor("");
      setNoteProjectId(null);
    } catch (e) {
      setError(e.message);
    } finally {
      setSavingNote(false);
    }
  }

  return (
    <div style={styles.page}>
      <h1 style={styles.title}>Passaporte de Projeto</h1>
      <p style={styles.subtitle}>
        Gere um resumo neutro do progresso de cada projeto para colar na próxima plataforma de IA do seu pipeline.
      </p>

      {error && <div style={styles.error}>{error}</div>}

      {webhookAutoOk && (
        <div style={styles.success}>
          Projeto criado e webhook configurado automaticamente no GitHub. Já pode commitar que os eventos vão cair aqui.
        </div>
      )}

      {justCreatedRepo && (
        <div style={styles.reminder}>
          <strong>Projeto criado!</strong> Não consegui configurar o webhook automaticamente (faltou token/URL configurados, ou o GitHub recusou). Falta esse passo manual:
          <ol style={styles.reminderList}>
            <li>
              Abra <code>github.com/{justCreatedRepo}/settings/hooks/new</code>
            </li>
            <li>Payload URL: <code>https://SEU-DOMINIO/api/webhook/github</code></li>
            <li>Content type: <code>application/json</code></li>
            <li>Secret: o mesmo valor de <code>GITHUB_WEBHOOK_SECRET</code> nas variáveis de ambiente</li>
            <li>Events: "Just the push event"</li>
          </ol>
          <button style={styles.linkButton} onClick={() => setJustCreatedRepo(null)}>
            Entendi, fechar
          </button>
        </div>
      )}

      <div style={{ marginBottom: 20 }}>
        {!showNewProject ? (
          <button style={styles.linkButton} onClick={() => setShowNewProject(true)}>
            + Cadastrar novo projeto
          </button>
        ) : (
          <div style={styles.card}>
            <input
              style={styles.input}
              placeholder="Nome do projeto (ex: CEO IA Eventos)"
              value={newProjectName}
              onChange={(e) => setNewProjectName(e.target.value)}
            />
            <input
              style={styles.input}
              placeholder="Repositório (usuario/repo)"
              value={newProjectRepo}
              onChange={(e) => setNewProjectRepo(e.target.value)}
            />
            <div style={{ display: "flex", gap: 8 }}>
              <button style={styles.button} disabled={savingProject} onClick={criarProjeto}>
                {savingProject ? "Salvando..." : "Salvar projeto"}
              </button>
              <button style={styles.linkButton} onClick={() => setShowNewProject(false)}>
                Cancelar
              </button>
            </div>
          </div>
        )}
      </div>

      <div style={styles.list}>
        {projects.map((project) => {
          const passports = passportsByProject[project.id] || [];
          const latest = passports[0];
          const isExpanded = expandedProjectId === project.id;

          return (
            <div key={project.id} style={styles.card}>
              <div style={styles.cardHeader}>
                <div>
                  <div style={styles.projectName}>{project.name}</div>
                  <div style={styles.repo}>{project.github_repo}</div>
                </div>
                <button
                  style={styles.button}
                  disabled={loadingProjectId === project.id}
                  onClick={() => gerarPassaporte(project.id)}
                >
                  {loadingProjectId === project.id
                    ? (processingDiffsId === project.id ? "Analisando commits..." : "Gerando resumo...")
                    : "Gerar Passaporte"}
                </button>
              </div>

              <div style={{ display: "flex", gap: 16 }}>
                <button style={styles.linkButton} onClick={() => toggleHistory(project.id)}>
                  {isExpanded ? "Ocultar histórico" : "Ver histórico de versões"}
                </button>
                <button
                  style={styles.linkButton}
                  onClick={() => setNoteProjectId(noteProjectId === project.id ? null : project.id)}
                >
                  {noteProjectId === project.id ? "Cancelar nota" : "+ Registrar decisão manual"}
                </button>
              </div>

              {noteProjectId === project.id && (
                <div style={styles.noteBox}>
                  <input
                    style={styles.input}
                    placeholder="IA ou pessoa que decidiu (ex: Claude, Gemini, Jackson)"
                    value={noteAuthor}
                    onChange={(e) => setNoteAuthor(e.target.value)}
                  />
                  <textarea
                    style={styles.textarea}
                    placeholder="O que foi decidido? (ex: cliente pediu para trocar a paleta de cores)"
                    value={noteMessage}
                    onChange={(e) => setNoteMessage(e.target.value)}
                  />
                  <textarea
                    style={styles.textarea}
                    placeholder="Por quê? (opcional)"
                    value={noteReasoning}
                    onChange={(e) => setNoteReasoning(e.target.value)}
                  />
                  <button style={styles.button} disabled={savingNote} onClick={() => salvarNota(project.id)}>
                    {savingNote ? "Salvando..." : "Salvar nota"}
                  </button>
                </div>
              )}

              {isExpanded && (
                <div style={styles.history}>
                  {passports.length === 0 && (
                    <div style={styles.muted}>Nenhum passaporte gerado ainda.</div>
                  )}
                  {passports
                    .slice(
                      (historyPage[project.id] || 0) * PASSPORTS_PER_PAGE,
                      ((historyPage[project.id] || 0) + 1) * PASSPORTS_PER_PAGE
                    )
                    .map((p) => (
                    <div key={p.id} style={styles.passport}>
                      <div style={styles.passportHeader}>
                        <strong>v{p.version}</strong>
                        <span style={styles.muted}>
                          {new Date(p.created_at).toLocaleString("pt-BR")}
                        </span>
                      </div>
                      {p.current_stage && (
                        <div style={styles.stage}>Etapa: {p.current_stage}</div>
                      )}
                      <pre style={styles.summary}>{p.summary_text}</pre>
                      <button style={styles.copyButton} onClick={() => copiarResumo(p.summary_text)}>
                        Copiar resumo
                      </button>
                    </div>
                  ))}
                  {passports.length > PASSPORTS_PER_PAGE && (
                    <div style={styles.pagination}>
                      <button
                        style={styles.linkButton}
                        disabled={(historyPage[project.id] || 0) === 0}
                        onClick={() =>
                          setHistoryPage((prev) => ({ ...prev, [project.id]: (prev[project.id] || 0) - 1 }))
                        }
                      >
                        ← Mais recentes
                      </button>
                      <span style={styles.muted}>
                        página {(historyPage[project.id] || 0) + 1} de{" "}
                        {Math.ceil(passports.length / PASSPORTS_PER_PAGE)}
                      </span>
                      <button
                        style={styles.linkButton}
                        disabled={
                          (historyPage[project.id] || 0) + 1 >= Math.ceil(passports.length / PASSPORTS_PER_PAGE)
                        }
                        onClick={() =>
                          setHistoryPage((prev) => ({ ...prev, [project.id]: (prev[project.id] || 0) + 1 }))
                        }
                      >
                        Mais antigas →
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
        {projects.length === 0 && (
          <div style={styles.muted}>
            Nenhum projeto cadastrado ainda. Insira uma linha na tabela "projects" no Supabase para começar.
          </div>
        )}
      </div>
    </div>
  );
}

const styles = {
  page: { maxWidth: 760, margin: "0 auto", padding: "40px 20px", fontFamily: "system-ui, sans-serif" },
  title: { fontSize: 28, marginBottom: 4 },
  subtitle: { color: "#666", marginBottom: 24 },
  error: { background: "#fee", color: "#900", padding: 10, borderRadius: 6, marginBottom: 16 },
  list: { display: "flex", flexDirection: "column", gap: 16 },
  card: { border: "1px solid #ddd", borderRadius: 10, padding: 16 },
  cardHeader: { display: "flex", justifyContent: "space-between", alignItems: "center" },
  projectName: { fontSize: 18, fontWeight: 600 },
  repo: { fontSize: 13, color: "#777" },
  button: { background: "#111", color: "#fff", border: "none", borderRadius: 6, padding: "8px 14px", cursor: "pointer" },
  linkButton: { background: "none", border: "none", color: "#555", cursor: "pointer", padding: "8px 0", fontSize: 13, textDecoration: "underline" },
  history: { marginTop: 8, display: "flex", flexDirection: "column", gap: 12 },
  passport: { background: "#fafafa", border: "1px solid #eee", borderRadius: 8, padding: 12 },
  passportHeader: { display: "flex", justifyContent: "space-between", marginBottom: 6 },
  stage: { fontSize: 13, color: "#444", marginBottom: 6 },
  summary: { whiteSpace: "pre-wrap", fontFamily: "inherit", fontSize: 14, margin: 0 },
  copyButton: { marginTop: 8, fontSize: 13, background: "#eee", border: "none", borderRadius: 6, padding: "6px 10px", cursor: "pointer" },
  muted: { color: "#999", fontSize: 13 },
  input: { display: "block", width: "100%", boxSizing: "border-box", padding: 8, marginBottom: 8, border: "1px solid #ccc", borderRadius: 6 },
  noteBox: { marginTop: 10, padding: 12, background: "#fafafa", border: "1px solid #eee", borderRadius: 8 },
  textarea: { display: "block", width: "100%", boxSizing: "border-box", padding: 8, marginBottom: 8, border: "1px solid #ccc", borderRadius: 6, minHeight: 60, fontFamily: "inherit" },
  reminder: { background: "#fffbe6", border: "1px solid #f0e0a0", borderRadius: 8, padding: 14, marginBottom: 20, fontSize: 14 },
  reminderList: { marginTop: 8, marginBottom: 8, paddingLeft: 20, lineHeight: 1.7 },
  success: { background: "#eaf7ea", border: "1px solid #b7e0b7", color: "#245a24", borderRadius: 8, padding: 12, marginBottom: 20, fontSize: 14 },
  pagination: { display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: 4, padding: "4px 2px" },
};
