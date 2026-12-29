// Web search and page reading through Apify's RAG Web Browser actor.
export const apifyEnabled = () => !!process.env.APIFY_TOKEN;

/** `query` is either search words or one URL. */
export async function browse(query: string, signal: AbortSignal): Promise<string> {
  const res = await fetch("https://api.apify.com/v2/acts/apify~rag-web-browser/run-sync-get-dataset-items", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.APIFY_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query, maxResults: 3, outputFormats: ["markdown"] }),
    signal: AbortSignal.any([signal, AbortSignal.timeout(60_000)])
  });
  if (!res.ok) throw new Error(`Apify returned ${res.status}`);
  const pages = (await res.json()) as any[];
  return pages
    .map((p) => `### ${p.metadata?.title ?? p.searchResult?.title ?? ""}\n${p.metadata?.url ?? p.searchResult?.url ?? ""}\n${String(p.markdown ?? "").slice(0, 5000)}`)
    .join("\n\n");
}
