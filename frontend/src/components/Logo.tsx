import { Link } from "react-router-dom";

const LOGO_URL = "https://files.catbox.moe/rgvxwj.png";

export function Mark({ size = 28 }: { size?: number }) {
  return (
    <img
      aria-hidden="true"
      className="mark"
      src={LOGO_URL}
      alt=""
      width={size}
      height={size}
      style={{ width: size, height: size, objectFit: "cover" }}
    />
  );
}

export function Logo({ to = "/", compact = false }: { to?: string; compact?: boolean }) {
  return (
    <Link to={to} className="logo" aria-label="Alurb AI">
      <Mark size={compact ? 26 : 30} />
      <span className="logo-word">
        Alurb<span className="logo-ai">AI</span>
      </span>
    </Link>
  );
}
