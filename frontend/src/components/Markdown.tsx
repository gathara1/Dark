import { memo, useState, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import rehypeHighlight from "rehype-highlight";
import { Check, Copy } from "lucide-react";
import { useI18n } from "../lib/i18n";
import { useToast } from "./Toast";
import { SvgBlock } from "./SvgBlock";

function textOf(node: ReactNode): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (typeof node === "object" && "props" in (node as any)) return textOf((node as any).props.children);
  return "";
}

function CodeBlock({ children, lang }: { children: ReactNode; lang: string }) {
  const { t } = useI18n();
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(textOf(children).replace(/\n$/, ""));
    setCopied(true);
    toast(t("common.copied"));
    setTimeout(() => setCopied(false), 1500);
  };
  return (
    <div className="codeblock">
      <div className="codeblock-head">
        <span className="mono">{lang || "text"}</span>
        <button className="codeblock-copy" onClick={copy}>
          {copied ? <Check size={13} /> : <Copy size={13} />}
          {copied ? t("common.copied") : t("chat.copyCode")}
        </button>
      </div>
      <pre>{children}</pre>
    </div>
  );
}

const VIDEO_RE = /\.(mp4|webm|mov|m4v)(?:[?#].*)?$/i;
const AUDIO_RE = /\.(mp3|wav|ogg|m4a|aac)(?:[?#].*)?$/i;

/** Markdown media: ![alt](url) renders as an image, video or audio player depending on the file type. */
function Media({ src, alt }: { src?: unknown; alt?: string }) {
  const url = typeof src === "string" ? src : "";
  if (!url) return null;
  if (VIDEO_RE.test(url)) {
    return (
      <video
        controls
        playsInline
        preload="metadata"
        src={url}
        style={{ display: "block", maxWidth: "100%", borderRadius: 12, margin: "8px 0" }}
      />
    );
  }
  if (AUDIO_RE.test(url)) {
    return <audio controls preload="metadata" src={url} style={{ display: "block", width: "100%", margin: "8px 0" }} />;
  }
  return (
    <a href={url} target="_blank" rel="noopener noreferrer nofollow" style={{ display: "inline-block" }}>
      <img
        src={url}
        alt={alt || ""}
        loading="lazy"
        referrerPolicy="no-referrer"
        style={{ display: "block", maxWidth: "100%", height: "auto", borderRadius: 12, margin: "8px 0" }}
      />
    </a>
  );
}

export const Markdown = memo(function Markdown({ text }: { text: string }) {
  return (
    <div className="md">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[[rehypeKatex, { throwOnError: false, strict: false }], [rehypeHighlight, { detect: true, ignoreMissing: true }]]}
        components={{
          pre: ({ children }) => {
            const child: any = Array.isArray(children) ? children[0] : children;
            const cls: string = child?.props?.className || "";
            const lang = cls.match(/language-([\w+-]+)/)?.[1] || "";
            const code = textOf(children).replace(/\n$/, "");
            // A finished SVG is shown as a real image (with the code one tap away).
            if ((lang === "svg" || lang === "xml" || lang === "") && /^\s*<svg[\s>]/i.test(code) && /<\/svg>\s*$/i.test(code)) {
              return (
                <SvgBlock code={code}>
                  <CodeBlock lang={lang || "svg"}>{children}</CodeBlock>
                </SvgBlock>
              );
            }
            return <CodeBlock lang={lang}>{children}</CodeBlock>;
          },
          img: ({ src, alt }) => <Media src={src} alt={alt} />,
          a: ({ href, children }) => (
            <a href={href} target="_blank" rel="noopener noreferrer nofollow">
              {children}
            </a>
          ),
          table: ({ children }) => (
            <div className="md-table">
              <table>{children}</table>
            </div>
          )
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
});
