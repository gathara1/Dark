import { Link } from "react-router-dom";
import { ArrowUpRight, ShieldAlert } from "lucide-react";
import { useI18n } from "../../lib/i18n";

export function SecurityLocked() {
  const { t } = useI18n();
  return (
    <div className="chat">
      <div className="thread">
        <div className="welcome">
          <ShieldAlert size={48} />
          <h1 style={{ marginTop: 20 }}>{t("sec.lockedTitle")}</h1>
          <p>{t("sec.lockedBody")}</p>
          <Link to="/app/billing#plans" className="btn primary" style={{ marginTop: 16 }}>
            {t("sec.lockedCta")} <ArrowUpRight size={15} />
          </Link>
        </div>
      </div>
    </div>
  );
}
