import { Link } from "react-router-dom";

export function Mark({ size = 28 }: { size?: number }) {
  return (
    <span
      aria-hidden="true"
      className="mark"
      style={{
        width: size,
        height: size,
        display: "inline-grid",
        placeItems: "center",
        borderRadius: "9px",
        background: "linear-gradient(135deg, #8b5cf6, #22d3ee)",
        color: "#08090D",
        fontWeight: 800,
        fontSize: Math.round(size * 0.62),
        lineHeight: 1
      }}
    >A</span>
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
