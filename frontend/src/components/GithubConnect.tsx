import { useEffect, useState } from "react";
import { Github, Loader2 } from "lucide-react";
import { useI18n } from "../lib/i18n";
import { useToast } from "./Toast";
import { api } from "../lib/api";

export function GithubPush({ projectId, projectName }: { projectId: string; projectName: string }) {
  const { t, errorText } = useI18n();
  const toast = useToast();
  const [connected, setConnected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [url, setUrl] = useState("");

  useEffect(() => {
    api.get("/api/github/status").then((r) => setConnected(r.connected)).catch(() => undefined);
  }, []);

  const click = async () => {
    if (!connected) {
      window.location.href = `/api/github/authorize?project=${projectId}`;
      return;
    }
    const name = projectName.toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "alurb-project";
    setBusy(true);
    try {
      const r = await api.post(`/api/github/push/${projectId}`, { name });
      setUrl(r.url);
      toast(t("github.pushed"));
    } catch (e) {
      toast(errorText(e), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button className="btn sm" onClick={click} disabled={busy}>
        {busy ? <Loader2 size={14} className="spin" /> : <Github size={14} />} {connected ? t("github.push") : t("github.connect")}
      </button>
      {url && <a className="link" href={url} target="_blank" rel="noreferrer">{t("github.open")}</a>}
    </>
  );
}
