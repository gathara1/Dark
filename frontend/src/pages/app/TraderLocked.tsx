import { Link } from "react-router-dom";
import { ArrowUpRight, TrendingUp } from "lucide-react";
import { useI18n } from "../../lib/i18n";

export function TraderLocked() {
  const { t } = useI18n();
  return (
    <div className="chat">
      <div className="thread">
        <div className="welcome">
          <TrendingUp size={48} />
          <h1 style={{ marginTop: 20 }}>{t("trader.lockedTitle")}</h1>
          <p>{t("trader.lockedBody")}</p>
          <Link to="/app/billing#plans" className="btn primary" style={{ marginTop: 16 }}>
            {t("trader.lockedCta")} <ArrowUpRight size={15} />
          </Link>
        </div>
      </div>
    </div>
  );
}
