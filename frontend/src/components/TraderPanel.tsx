import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Link2, Loader2, Unlink } from "lucide-react";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { useToast } from "./Toast";

interface Strategy {
  id: string;
  name: string;
  market: string;
  contract: string;
}

export function TraderPanel({ strategy, onStrategy }: { strategy: string | null; onStrategy: (id: string | null) => void }) {
  const { t, errorText } = useI18n();
  const toast = useToast();
  const [data, setData] = useState<{ strategies: Strategy[]; deriv: any } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await api.get("/api/trader/overview"));
    } catch (e) {
      toast(errorText(e), "error");
    }
  }, []);

  useEffect(() => {
    void load();
    const params = new URLSearchParams(window.location.search);
    const result = params.get("deriv");
    if (result) {
      toast(t(result === "connected" ? "trader.toastConnected" : result === "denied" ? "trader.toastDenied" : "trader.toastError"), result === "connected" ? "success" : "error");
      params.delete("deriv");
      const qs = params.toString();
      window.history.replaceState({}, "", window.location.pathname + (qs ? `?${qs}` : ""));
    }
  }, []);

  async function connect() {
    setBusy(true);
    try {
      const r = await api.post("/api/trader/deriv/connect");
      window.location.href = r.url;
    } catch (e) {
      toast(errorText(e), "error");
      setBusy(false);
    }
  }

  async function disconnect() {
    setBusy(true);
    try {
      await api.post("/api/trader/deriv/disconnect");
      await load();
    } catch (e) {
      toast(errorText(e), "error");
    } finally {
      setBusy(false);
    }
  }

  if (!data) return null;
  const d = data.deriv;
  const live = d.connected && !d.expired;

  return (
    <div style={{ padding: "10px 16px 0", display: "grid", gap: 8, maxWidth: 820, width: "100%", margin: "0 auto" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", padding: "8px 12px", border: "1px solid var(--border)", borderRadius: 10, background: "var(--surface)" }}>
        {live ? <CheckCircle2 size={16} /> : <Link2 size={16} />}
        <span style={{ fontSize: 13.5, flex: 1, minWidth: 140 }}>
          {!d.configured ? t("trader.notConfigured") : live ? t("trader.connected") : d.connected ? t("trader.expired") : t("trader.notConnected")}
        </span>
        {d.configured && (live ? (
          <button className="toggle-chip" onClick={disconnect} disabled={busy}>
            {busy ? <Loader2 size={14} className="spin" /> : <Unlink size={14} />} {t("trader.disconnect")}
          </button>
        ) : (
          <button className="toggle-chip on" onClick={connect} disabled={busy}>
            {busy ? <Loader2 size={14} className="spin" /> : <Link2 size={14} />} {t("trader.connectDeriv")}
          </button>
        ))}
      </div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
        <span style={{ fontSize: 12.5, color: "var(--text-secondary)" }}>{t("trader.strategy")}</span>
        {data.strategies.map((s) => (
          <button key={s.id} className={`toggle-chip ${strategy === s.id ? "on" : ""}`} onClick={() => onStrategy(strategy === s.id ? null : s.id)} aria-pressed={strategy === s.id} title={`${s.contract} · ${s.market}`}>
            {s.name.split(" - ")[0]}
          </button>
        ))}
      </div>
      <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>{t("trader.risk")}</div>
    </div>
  );
}
