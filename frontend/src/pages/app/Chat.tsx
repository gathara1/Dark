import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  ArrowUp, Square, Paperclip, Mic, Hammer, Copy, RefreshCw, ThumbsUp, ThumbsDown, Volume2, VolumeX, Pencil, X, FileText,
  FileArchive, Image as ImageIcon, FileCode2, Loader2, Code2, Bug, Layers, Sparkles, AlertTriangle, FolderOpen, ShieldCheck
} from "lucide-react";
import { api, ApiError, formatNumber, streamPost } from "../../lib/api";
import { useI18n } from "../../lib/i18n";
import { useSession } from "../../lib/session";
import { useConversations } from "../../lib/conversations";
import { useToast } from "../../components/Toast";
import { Markdown } from "../../components/Markdown";
import { ProjectCard, type ProjectSummary } from "../../components/ProjectCard";
import { Mark } from "../../components/Logo";
import { UpgradeCard } from "../../components/UpgradeCard";

interface Attachment {
  fileId: string;
  kind: string;
  name: string;
  mime: string;
  size: number;
}

interface Msg {
  id: string;
  role: "user" | "assistant";
  content: string;
  attachments: Attachment[];
  status: "complete" | "streaming" | "stopped" | "error";
  error?: string | null;
  errorMessage?: string;
  usage?: { totalTokens: number; estimated: boolean };
  feedback?: "up" | "down" | null;
  projectId?: string | null;
  model?: string | null;
}

function AttIcon({ kind }: { kind: string }) {
  if (kind === "image") return &lt;ImageIcon size={14} ／>;
  if (kind === "zip") return &lt;FileArchive size={14} ／>;
  if (kind === "code") return &lt;FileCode2 size={14} ／>;
  return &lt;FileText size={14} ／>;
}

function AttachmentView({ a }: { a: Attachment }) {
  const { t, errorText } = useI18n();
  const navigate = useNavigate();
  const toast = useToast();
  if (a.kind === "image") {
    return (
      &lt;a className="att att-thumb" href={`/api/files/${a.fileId}/content`} target="_blank" rel="noreferrer">
        &lt;img src={`/api/files/${a.fileId}/content`} alt={a.name} loading="lazy" ／>
      &lt;/a>
    );
  }
  return (
    &lt;div className="att">
      &lt;AttIcon kind={a.kind} ／>
      &lt;span className="truncate">{a.name}&lt;/span>
      {a.kind === "zip" && (
        &lt;button
          className="link"
          style={{ fontSize: 12, whiteSpace: "nowrap" }}
          onClick={async () => {
            try {
              const r = await api.post(`/api/files/${a.fileId}/import-project`, {});
              navigate(`/app/projects/${r.projectId}`);
            } catch (e) {
              toast(errorText(e), "error");
            }
          }}
        >&lt;FolderOpen size={12} style={{ display: "inline", verticalAlign: -2 }} ／>{t("chat.importZip")}&lt;/button>
      )&gt;
    &lt;/div>
  );
}

function speak(text: string, locale: string, onEnd: () => void) {
  const clean = text.replace(/```[\s\S]*?```/g, " ").replace(/[#*_`&gt;|-]/g, " ");
  const u = new SpeechSynthesisUtterance(clean.slice(0, 6000));
  u.lang = locale === "fr" ? "fr-FR" : "en-US";
  u.onend = onEnd;
  u.onerror = onEnd;
  speechSynthesis.cancel();
  speechSynthesis.speak(u);
}

function MessageView({
  m, last, busy, onRegenerate, onEdit, project, onProjectUpdate
}: {
  m: Msg;
  last: boolean;
  busy: boolean;
  onRegenerate: (id: string) => void;
  onEdit: (id: string, text: string) => void;
  project?: ProjectSummary;
  onProjectUpdate: (p: ProjectSummary) => void;
}) {
  const { t, locale } = useI18n();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(m.content);
  const [feedback, setFeedback] = useState(m.feedback ?? null);
  const [speaking, setSpeaking] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(m.content);
    toast(t("common.copied"));
  };
  const sendFeedback = async (v: "up" | "down") => {
    const next = feedback === v ? null : v;
    setFeedback(next);
    await api.post(`/api/chat/messages/${m.id}/feedback`, { value: next }).catch(() => undefined);
  };
  if (m.role === "user") {
    return (
      &lt;div className="msg user">
        &lt;div className="msg-body">
          {m.attachments.length &gt; 0 && (
            &lt;div className="attachments">
              {m.attachments.map((a) => (
                &lt;AttachmentView key={a.fileId} a={a} ／&gt;
              ))}
            &lt;/div>
          )}
          {editing ? (
            &lt;div className="stack" style={{ minWidth: "min(560px, 80vw)" }}>
              &lt;textarea className="textarea" value={draft} onChange={(e) => setDraft(e.target.value)} autoFocus ／&gt;
              &lt;div className="row" style={{ justifyContent: "flex-end" }}>
                &lt;button className="btn sm ghost" onClick={() => setEditing(false)}>{t("common.cancel")}&lt;/button>
                &lt;button
                  className="btn sm primary"
                  disabled={!draft.trim() || busy}
                  onClick={() => {
                    setEditing(false);
                    onEdit(m.id, draft.trim());
                  }}&gt;
                  {t("chat.saveSend")}
                &lt;/button>
                &lt;/div>
              &lt;/div>
            ) : (
              m.content &amp;&amp; &lt;div className="bubble">{m.content}&lt;/div>
            )}
          {!editing &amp;&amp; (
            &lt;div className="msg-actions">
              &lt;button className="icon-btn" onClick={copy} title={t("chat.copy")} aria-label={t("chat.copy")}&gt;&lt;Copy size={15} ／&gt;&lt;/button&gt;
              {!m.id.startsWith("tmp-") &amp;&amp; (
                &lt;button className="icon-btn" onClick={() => { setDraft(m.content); setEditing(true); }} disabled={busy} title={t("chat.edit")} aria-label={t("chat.edit")}&gt;
                  &lt;Pencil size={15} ／&gt;
                &lt;/button&gt;
              )}
            &lt;/div>
          )}
        &lt;/div>
      &lt;/div>
    );
  }
  const streaming = m.status === "streaming";
  return (
    &lt;div className="msg">
      &lt;img className="msg-ai-avatar mark" src="/alurb-mark.svg" alt="" ／&gt;
      &lt;div className="msg-body">
        {streaming &amp;&amp; !m.content ? (
          &lt;div className="typing" aria-label={t("chat.thinking")}&gt;&lt;i ／&gt;&lt;i ／&gt;&lt;i ／&gt;&lt;/div&gt;
        ) : (
          &lt;div className={streaming ? "cursor-host" : ""}&gt;
            &lt;Markdown text={m.content + (streaming ? " ▍" : "")} ／&gt;
          &lt;/div>
        )}
        {project && &lt;ProjectCard initial={project} onUpdate={onProjectUpdate} ／&gt;}
        {m.status === "stopped" &amp;&amp; &lt;div className="dim" style={{ fontSize: 12.5, marginTop: 6 }}>{t("chat.stopped")}&lt;/div&gt;}
        {m.status === "error" &amp;&amp; m.error === "insufficient_tokens" && &lt;UpgradeCard ／&gt;}
        {m.status === "error" &amp;&amp; m.error !== "insufficient_tokens" &amp;&amp; (
          &lt;div className="alert error msg-error">
            &lt;AlertTriangle size={16} ／&gt;
            &lt;div className="grow">
              {m.errorMessage || t("err.generic")}
            &lt;/div&gt;
          &lt;/div&gt;
        )}
        {!streaming &amp;&amp; (
          &lt;div className="msg-actions">
            {m.content &amp;&amp; &lt;button className="icon-btn" onClick={copy} title={t("chat.copy")} aria-label={t("chat.copy")}&gt;&lt;Copy size={15} ／&gt;&lt;/button&gt;}
            {last && !m.id.startsWith("tmp-") &amp;&amp; (
              &lt;button className="icon-btn" onClick={() => onRegenerate(m.id)} disabled={busy} title={t("chat.regenerate")} aria-label={t("chat.regenerate")}&gt;
                &lt;RefreshCw size={15} ／&gt;
              &lt;/button&gt;
            )} &lt;/button&gt;
            {m.content && !m.id.startsWith("tmp-") &amp;&amp; (
              &lt;&gt;
                &lt;button className={`icon-btn ${feedback === "up" ? "active" : ""}`} onClick={() => sendFeedback("up")} title={t("chat.goodResponse")} aria-label={t("chat.goodResponse")}&gt;&lt;ThumbsUp size={15} ／&gt;&lt;/button&gt;
                &lt;button className={`icon-btn ${feedback === "down" ? "active" : ""}`} onClick={() => sendFeedback("down")} title={t("chat.badResponse")} aria-label={t("chat.badResponse")}>&lt;ThumbsDown size={15} ／&gt;&lt;/button&gt;
              &lt;/&gt;
            )}
            {m.content && "speechSynthesis" in window &amp;&amp; (
              &lt;button
                className="icon-btn"
                title={speaking ? t("chat.stopReading") : t("chat.readAloud")}
                aria-label={speaking ? t("chat.stopReading") : t("chat.readAloud")}
                onClick={() => {
                  if (speaking) {
                    speechSynthesis.cancel();
                    setSpeaking(false);
                  } else {
                    setSpeaking(true);
                    speak(m.content, locale, () => setSpeaking(false));
                  }
                }}&gt;
                {speaking ? &lt;VolumeX size={15} ／&gt; : &lt;Volume2 size={15} ／&gt;}
              &lt;/button&gt;
            )}&gt;
            {m.usage &amp;&amp; m.usage.totalTokens &gt; 0 &amp;&amp; (
              &lt;span className="msg-meta mono">{t("chat.usage", { n: formatNumber(m.usage.totalTokens, locale) })}{m.usage.estimated ? " ~" : ""}&lt;/span&gt;
            )}&gt;
          &lt;/div&gt;
        )}&gt;
      &lt;/div&gt;
    );
  }
});

interface Pending {
  id: string;
  name: string;
  kind: string;
  uploading: boolean;
}

export function ChatPage({ security: securityOnly = false }: { security?: boolean } = {}) {
  const { id } = useParams();
  const navigate = useNavigate();
  const { t, locale, errorText } = useI18n();
  const { user, config, plan, balance, setBalance, refreshBalance } = useSession();
  const { upsert, reload } = useConversations();
  const toast = useToast();
  const [messages, setMessages] = useState&lt;Msg[]>([]);
  const [projects, setProjects] = useState&lt;Record&lt;string, ProjectSummary>>({});
  const [loading, setLoading] = useState(false);
  const [input, setInput] = useState("");
  const [files, setFiles] = useState&lt;Pending[]>([]);
  const [busy, setBusy] = useState(false);
  const [build, setBuild] = useState(false);
  const [security, setSecurity] = useState(securityOnly);
  const [model, setModel] = useState&lt;string&gt;("");
  const [recording, setRecording] = useState&lt;MediaRecorder | null>(null);
  const [transcribing, setTranscribing] = useState(false);
  const abortRef = useRef&lt;AbortController | null>(null);
  const skipLoad = useRef&lt;string | null>(null);
  const threadRef = useRef&lt;HTMLDivElement>(null);
  const stick = useRef(true);
  const taRef = useRef&lt;HTMLTextAreaElement>(null);
  const fileRef = useRef&lt;HTMLInputElement>(null);

  const load = useCallback(async (cid: string) => {
    setLoading(true);
    try {
      const r = await api.get(`/api/chat/conversations/${cid}`);
      setMessages(r.messages);
      setSecurity(r.conversation?.mode === "security");
      setProjects(Object.fromEntries(r.projects.map((p: any) => [p.id, p])));
    } catch (e) {
      if (e instanceof ApiError &amp;&amp; e.status === 404) navigate("/app", { replace: true });
      else toast(errorText(e), "error");
    } finally {
      setLoading(false);
    }
  }, [navigate, toast, errorText]);

  useEffect(() => {
    if (id &amp;&amp; skipLoad.current === id) {
      skipLoad.current = null;
      return;
    }
    abortRef.current?.abort();
    setBusy(false);
    if (!id) {
      setMessages([]);
      setProjects({});
      setSecurity(securityOnly);
      return;
    }
    void load(id);
  }, [id, load, securityOnly]);

  useLayoutEffect(() => {
    const el = threadRef.current;
    if (el &amp;&amp; stick.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  useEffect(() => {
    const ta = taRef.current;
    if (!ta) return;
    ta.style.height = "auto";
    ta.style.height = `${Math.min(ta.scrollHeight, 260)}px`;
  }, [input]);

  const onScroll = () => {
    const el = threadRef.current;
    if (el) stick.current = el.scrollHeight - el.scrollTop - el.clientHeight &lt; 80;
  };

  const runStream = async (url: string, body: unknown, assistantTmpId: string, cid: string) => {
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setBusy(true);
    stick.current = true;
    let realId = assistantTmpId;
    try {
      await streamPost(
        url,
        body,
        {
          onEvent: (ev, data) => {
            if (ev === "start") {
              realId = data.messageId;
              setMessages((ms) => ms.map((m) => (m.id === assistantTmpId ? { ...m, id: realId } : m)));
            } else if (ev === "delta") {
              setMessages((ms) => ms.map((m) => (m.id === realId ? { ...m, content: m.content + data.text } : m)));
            } else if (ev === "done") {
              setMessages((ms) => ms.map((m) => (m.id === realId ? { ...m, status: "complete", usage: data.usage, model: data.model } : m)));
              if (data.balance) setBalance(data.balance);
            } else if (ev === "error") {
              const msg = errorText(new ApiError(0, data.code, data.message, data.details));
              setMessages((ms) => ms.map((m) => (m.id === realId ? { ...m, status: "error", error: data.code, errorMessage: msg } : m)));
            }
          }
        },
        ctrl.signal
      );
    } catch (e) {
      if ((e as Error).name === "AbortError") {
        setMessages((ms) => ms.map((m) => (m.id === realId &amp;&amp; m.status === "streaming" ? { ...m, status: "stopped" } : m)));
      } else {
        setMessages((ms) => ms.map((m) => (m.id === realId ? { ...m, status: "error", error: (e as ApiError).code, errorMessage: errorText(e) } : m)));
      }
    } finally {
      setBusy(false);
      abortRef.current = null;
      upsert({ id: cid, lastMessageAt: new Date().toISOString() });
      void reload();
      if (!realId.startsWith("tmp-")) void load(cid);
      else void refreshBalance();
    }
  };

  const ensureConversation = async () => {
    if (id) return id;
    const r = await api.post("/api/chat/conversations", {});
    skipLoad.current = r.conversation.id;
    upsert(r.conversation);
    navigate(`/app/${securityOnly ? "security/c" : "c"}/${r.conversation.id}`, { replace: true });
    return r.conversation.id as string;
  };

  const send = async (textArg?: string) => {
    const text = (textArg ?? input).trim();
    const ready = files.filter((f) => !f.uploading);
    if ((!text &amp;&amp; !ready.length) || busy || files.some((f) => f.uploading)) return;
    if (build) {
      if (text.length &lt; 8) return;
      ／/ Continue the project already started in this chat instead of creating a new one.
      const lastProjectId = [...messages].reverse().find((m) => m.projectId)?.projectId;
      const current = lastProjectId ? projects[lastProjectId] : undefined;
      if (current &amp;&amp; (current.status === "planning" || current.status === "generating" || current.running)) {
        toast(t("err.project_busy"), "info");
        return;
      }
      setBusy(true);
      try {
        if (id &amp;&amp; current &amp;&amp; current.fileCount &gt; 0) {
          await api.post(`/api/projects/${current.id}/edit`, { instruction: text, language: user?.preferences.aiLanguage });
          setInput("");
          await load(id);
        } else {
          const r = await api.post("/api/projects/generate", { prompt: text, conversationId: id, language: user?.preferences.aiLanguage });
          setInput("");
          skipLoad.current = null;
          if (r.conversationId !== id) navigate(`/app/c/${r.conversationId}`);
          else await load(r.conversationId);
        }
        void reload();
      } catch (e) {
        toast(errorText(e), "error");
        if ((e as ApiError).code === "insufficient_tokens") void refreshBalance();
      } finally {
        setBusy(false);
      }
      return;
    }
    setInput("");
    setFiles([]);
    let cid: string;
    try {
      cid = await ensureConversation();
    } catch (e) {
      toast(errorText(e), "error");
      return;
    }
    const tmpUser = `tmp-u-${Date.now()}`;
    const tmpAi = `tmp-a-${Date.now()}`;
    setMessages((ms) => [
      ...ms,
      { id: tmpUser, role: "user", content: text, attachments: ready.map((f) => ({ fileId: f.id, kind: f.kind, name: f.name, mime: "", size: 0 })), status: "complete" },
      { id: tmpAi, role: "assistant", content: "", attachments: [], status: "streaming" }
    ]);
    if (!messages.length) upsert({ id: cid, title: text.slice(0, 60) || ready[0]?.name || "New conversation" });
    await runStream(`/api/chat/conversations/${cid}/messages`, { content: text, attachments: ready.map((f) => f.id), model: model || undefined, mode: security ? "security" : "chat" }, tmpAi, cid);
  };

  const regenerate = async (messageId: string) => {
    if (!id || busy) return;
    const tmpAi = `tmp-a-${Date.now()}`;
    setMessages((ms) => {
      const idx = ms.findIndex((m) => m.id === messageId);
      return [...ms.slice(0, idx), { id: tmpAi, role: "assistant", content: "", attachments: [], status: "streaming" }];
    });
    await runStream(`/api/chat/messages/${messageId}/regenerate`, { model: model || undefined }, tmpAi, id);
  };

  const editAndResend = async (messageId: string, text: string) => {
    if (!id || busy) return;
    const tmpAi = `tmp-a-${Date.now()}`;
    setMessages((ms) => {
      const idx = ms.findIndex((m) => m.id === messageId);
      return [...ms.slice(0, idx), { ...ms[idx]!, content: text }, { id: tmpAi, role: "assistant", content: "", attachments: [], status: "streaming" }];
    });
    await runStream(`/api/chat/messages/${messageId}/edit`, { content: text, model: model || undefined }, tmpAi, id);
  };

  const stop = () => abortRef.current?.abort();

  const onPickFiles = async (list: FileList | null) => {
    if (!list) return;
    for (const file of Array.from(list).slice(0, 10)) {
      const tmp = `up-${Math.random()}`;
      const kind = file.type.startsWith("image/") ? "image" : ／\.zip$/i.test(file.name) ? "zip" : ／\.(pdf|txt|md)$/i.test(file.name) ? "document" : "code";
      setFiles((f) => [...f, { id: tmp, name: file.name, kind, uploading: true }]);
      try {
        const r = await api.upload("/api/files", "file", file, file.name);
        setFiles((f) => f.map((x) => (x.id === tmp ? { id: r.file.id, name: r.file.name, kind: r.file.kind, uploading: false } : x)));
      } catch (e) {
        setFiles((f) => f.filter((x) => x.id !== tmp));
        toast(`${t("chat.uploadFailed")}: ${errorText(e)}`, "error");
      }
    }
    if (fileRef.current) fileRef.current.value = "";
  };

  const toggleRecording = async () => {
    if (recording) {
      recording.stop();
      return;
    }
    if (!config?.voice.transcription) {
      toast(t("chat.voiceUnavailable"), "info");
      return;
    }
    if (!plan?.voiceInput) {
      toast(t("err.plan_upgrade_required"), "info");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"].find((m) => MediaRecorder.isTypeSupported(m)) || "";
      const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      rec.onstop = async () => {
        stream.getTracks().forEach((tr) => tr.stop());
        setRecording(null);
        const blob = new Blob(chunks, { type: rec.mimeType || "audio/webm" });
        if (blob.size &lt; 1000) return;
        setTranscribing(true);
        try {
          const ext = blob.type.includes("mp4") ? "m4a" : blob.type.includes("ogg") ? "ogg" : "webm";
          const r = await api.upload("/api/files/transcribe", "audio", blob, `voice.${ext}`, { language: user?.preferences.aiLanguage || "auto" });
          setInput((v) => (v ? `${v} ${r.text}` : r.text));
          taRef.current?.focus();
        } catch (e) {
          toast(errorText(e), "error");
        } finally {
          setTranscribing(false);
        }
      };
      rec.start();
      setRecording(rec);
    } catch (e) {
      toast(errorText(e), "error");
    }
  };

  const lastAssistant = [...messages].reverse().find((m) => m.role === "assistant");
  const icons = [Layers, Code2, Bug, Sparkles];
  const rawSuggestions = (config?.ai.suggestions?.[locale] || []).filter(Boolean);
  const suggestions = (rawSuggestions.length ? rawSuggestions : [`build: ${t("chat.suggest1")}`, t("chat.suggest2"), t("chat.suggest3"), t("chat.suggest4")]).map((s, i) => {
    const build = ／^build:\s*/i.test(s);
    return { icon: build ? Hammer : icons[i % icons.length]!, text: s.replace(/^build:\s*/i, ""), build };
  });
  const welcomeTitle = (locale === "fr" ? config?.ai.welcomeMessageFr : config?.ai.welcomeMessage) || config?.ai.welcomeMessage;
  const welcomeSub = config?.ai.welcomeSubtitle?.[locale] ?? t("brand.tagline");
  const models = config?.ai.models || [];
  const placeholder = build ? t("chat.placeholderBuild") : security ? t("sec.placeholder") : t("chat.placeholder", { name: config?.ai.displayName || "Alurb" });
  const secSuggestions = [t("sec.suggest1"), t("sec.suggest2"), t("sec.suggest3"), t("sec.suggest4")].map((text, i) => ({ icon: [ShieldCheck, Bug, Code2, AlertTriangle][i]!, text, build: false }));
  const shownSuggestions = security ? secSuggestions : suggestions;

  return (
    &lt;div className="chat">
      &lt;div className="thread" ref={threadRef} onScroll={onScroll}>
        {!id && messages.length === 0 ? (
          &lt;div className="welcome">
            &lt;Mark size={56} ／&gt;
            &lt;h1 style={{ marginTop: 20 }}>{security ? t("sec.title") : welcomeTitle}&lt;/h1&gt;
            {security ? &lt;p&gt;{t("sec.subtitle")}&lt;/p&gt; : welcomeSub && &lt;p&gt;{welcomeSub}&lt;/p&gt;}
            &lt;div className="suggestions">
              {shownSuggestions.map((s) => (
                &lt;button
                  key={s.text}
                  className="suggestion"
                  onClick={() => {
                    setInput(s.text);
                    if (s.build) setBuild(true);
                    taRef.current?.focus();
                  }}&gt;
                  &lt;s.icon size={16} ／&gt;
                  &lt;span&gt;s.text&lt;/span&gt;
                &lt;/button&gt;
              ))}
            &lt;/div&gt;
          &lt;/div&gt;
        ) : (
          &lt;div className="thread-inner">
            {loading && messages.length === 0
              ? [1, 2, 3].map((i) => &lt;div key={i} className="skeleton" style={{ height: 18, width: `${90 - i * 15}%`, margin: "18px 0" }} ／&gt;)
              : messages.map((m) => (
                  &lt;MessageView
                    key={m.id}
                    m={m}
                    last={m.id === lastAssistant?.id}
                    busy={busy}
                    onRegenerate={regenerate}
                    onEdit={editAndResend}
                    project={m.projectId &amp;&amp; m.role === "assistant" ? projects[m.projectId] : undefined}
                    onProjectUpdate={() => id &amp;&amp; load(id)}
                  ／&gt;
                ))}
            {Object.values(projects)
              .filter((p) => !messages.some((m) => m.role === "assistant" &amp;&amp; m.projectId === p.id))
              .map((p) => (
                &lt;div className="msg" key={p.id}&gt;
                  &lt;img className="msg-ai-avatar mark" src="/alurb-mark.svg" alt="" ／&gt;
                  &lt;div className="msg-body">
                    &lt;ProjectCard initial={p} onUpdate={() => id &amp;&amp; load(id)} ／&gt;
                  &lt;/div&gt;
                &lt;/div&gt;
              ))}
          &lt;/div&gt;
        )}&gt;
      &lt;/div&gt;
      &lt;div className="composer-wrap">
        {balance &amp;&amp; balance.remaining &lt; Math.max(1500, balance.total * 0.05) &amp;&amp; &lt;UpgradeCard compact ／&gt;}
        &lt;div className={`composer ${build ? "build" : ""}`}&gt;
          {files.length &gt; 0 &amp;&amp; (
            &lt;div className="composer-files">
              {files.map((f) => (
                &lt;span key={f.id} className="chip">
                  {f.uploading ? &lt;Loader2 size={13} className="spin" ／&gt; : &lt;AttIcon kind={f.kind} ／&gt;}
                  &lt;span className="truncate">{f.name}&lt;/span&gt;
                  &lt;button onClick={() => setFiles((l) => l.filter((x) => x.id !== f.id))} aria-label={t("common.delete")}&gt;
                    &lt;X size={12} ／&gt;
                  &lt;/button&gt;
                &lt;/span&gt;
              ))}
            &lt;/div&gt;
          )}&gt;
          &lt;textarea
            ref={taRef}
            rows={1}
            value={input}
            placeholder={recording ? t("chat.recording") : transcribing ? t("chat.transcribing") : placeholder}
            onChange={(e) =&gt; setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" &amp;&amp; !e.shiftKey &amp;&amp; !e.nativeEvent.isComposing &amp;&amp; window.matchMedia("(pointer: fine)").matches) {
                e.preventDefault();
                void send();
              }}
            }
            aria-label={placeholder}
          ／&gt;
          &lt;div className="composer-bar">
            &lt;input ref={fileRef} type="file" multiple hidden accept=".png,.jpg,.jpeg,.webp,.pdf,.txt,.md,.zip,.js,.mjs,.cjs,.jsx,.ts,.tsx,.json,.html,.css,.scss,.py,.java,.go,.rs,.php,.rb,.c,.cpp,.h,.cs,.sql,.yml,.yaml,.sh,.vue,.svelte,.xml,.csv" onChange={(e) => onPickFiles(e.target.files)} ／&gt;
            &lt;button className="icon-btn" onClick={() => fileRef.current?.click()} title={`${t("chat.attach")} — ${t("chat.attachmentKinds")}`} aria-label={t("chat.attach")} disabled={build}&gt;
              &lt;Paperclip size={18} ／&gt;
            &lt;/button&gt;
            &lt;button className={`icon-btn ${recording ? "rec" : ""}`} onClick={toggleRecording} title={config?.voice.transcription ? t("chat.voice") : t("chat.voiceUnavailable")} aria-label={t("chat.voice")} disabled={transcribing}&gt;
              {transcribing ? &lt;Loader2 size={18} className="spin" ／&gt; : &lt;Mic size={18} ／&gt;}
            &lt;/button&gt;
            {!security &amp;&amp; &lt;button className={`toggle-chip ${build ? "on" : ""}`} onClick={() => setBuild((b) => !b)} title={t("chat.buildModeHint")} aria-pressed={build}&gt;
              &lt;Hammer size={14} ／&gt; {t("chat.buildMode")}&lt;/button&gt;
            }&lt;/div&gt;
            &lt;div className="grow" ／&gt;
            {models.length &gt; 1 &amp;&amp; (
              &lt;select className="model-select" value={model || config?.ai.model} onChange={(e) => setModel(e.target.value)} aria-label="Model"
&gt;                {models.map((m) => (
                  &lt;option key={m} value={m}&gt;{m}&lt;/option&gt;
                ))}&gt;
              &lt;/select&gt;
            )}&gt;
            {busy &amp;! build ? (
              &lt;button className="send stop" onClick={stop} aria-label={t("chat.stop")} title={t("chat.stop")}&gt;
                &lt;Square size={14} fill="currentColor" ／&gt;
              &lt;/button&gt;
            ) : (
              &lt;button className="send" onClick={() => send()} disabled={busy || (!input.trim() &amp;&amp; !files.length) || files.some((f) => f.uploading)} aria-label={t("chat.send")}&gt;
                {busy ? &lt;Loader2 size={16} className="spin" ／&gt; : &lt;ArrowUp size={18} ／&gt;}
              &lt;/button&gt;
            )}&gt;
            &lt;/div&gt;
            &lt;div className="composer-note">{t("chat.disclaimer")}&lt;/div&gt;
          &lt;/div&gt;
        &lt;/div&gt;
      &lt;/div&gt;
    );
  }
}
