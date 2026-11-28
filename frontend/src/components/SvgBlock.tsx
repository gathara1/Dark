import { useMemo, useState, type ReactNode } from "react";
import { useToast } from "./Toast";

function sizeOf(svg: string) {
  const w = svg.match(/<svg[^>]*\swidth=["']?(\d+(?:\.\d+)?)(?![\d%])/i)?.[1];
  const h = svg.match(/<svg[^>]*\sheight=["']?(\d+(?:\.\d+)?)(?![\d%])/i)?.[1];
  if (w && h) return { w: Number(w), h: Number(h) };
  const vb = svg.match(/viewBox=["']\s*-?[\d.]+[\s,]+-?[\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i);
  if (vb) return { w: Number(vb[1]), h: Number(vb[2]) };
  return { w: 1024, h: 1024 };
}

function save(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/**
 * Shows a finished ```svg code block as a real image (loaded through <img>, so any
 * script inside the SVG cannot run). The original highlighted code stays available.
 */
export function SvgBlock({ code, children }: { code: string; children: ReactNode }) {
  const toast = useToast();
  const [view, setView] = useState<"preview" | "code">("preview");
  const svg = useMemo(
    () => (/<svg[^>]*\sxmlns=/i.test(code) ? code : code.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"')),
    [code]
  );
  const url = useMemo(() => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`, [svg]);

  const downloadSvg = () => save(new Blob([svg], { type: "image/svg+xml" }), "alurb-image.svg");

  const downloadPng = async () => {
    try {
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error("render"));
        img.src = url;
      });
      const { w, h } = sizeOf(svg);
      const scale = Math.min(2, 4096 / Math.max(w, h, 1));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(w * scale));
      canvas.height = Math.max(1, Math.round(h * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("canvas");
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((b) => {
        if (b) save(b, "alurb-image.png");
        else toast("Could not export PNG", "error");
      }, "image/png");
    } catch {
      toast("Could not export PNG", "error");
    }
  };

  return (
    <div style={{ margin: "12px 0" }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 8 }}>
        <button className={`btn sm ${view === "preview" ? "primary" : "ghost"}`} onClick={() => setView("preview")}>Image</button>
        <button className={`btn sm ${view === "code" ? "primary" : "ghost"}`} onClick={() => setView("code")}>Code</button>
        <div style={{ flex: 1 }} />
        <button className="btn sm" onClick={downloadSvg}>SVG</button>
        <button className="btn sm" onClick={downloadPng}>PNG</button>
      </div>
      {view === "preview" ? (
        <div
          style={{
            background: "#0b0b10",
            border: "1px solid var(--border)",
            borderRadius: 12,
            padding: 8,
            display: "flex",
            justifyContent: "center"
          }}
        >
          <img src={url} alt="Generated image" style={{ maxWidth: "100%", height: "auto", borderRadius: 8 }} />
        </div>
      ) : (
        children
      )}
    </div>
  );
}
