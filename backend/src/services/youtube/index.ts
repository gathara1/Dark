// Video details and search through the YouTube Data API. It does not give transcripts.
export const youtubeEnabled = () => !!process.env.YOUTUBE_API_KEY;

export const YOUTUBE_LINK = /(?:youtube\.com\/(?:watch\?(?:\S*&)?v=|shorts\/|live\/)|youtu\.be\/)([\w-]{11})/i;

async function api(path: string, params: Record<string, string>, signal: AbortSignal): Promise<any[]> {
  const query = new URLSearchParams({ ...params, key: process.env.YOUTUBE_API_KEY! });
  const res = await fetch(`https://www.googleapis.com/youtube/v3/${path}?${query}`, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)])
  });
  if (!res.ok) throw new Error(`YouTube returned ${res.status}`);
  return ((await res.json()) as any).items ?? [];
}

export async function videoDetails(id: string, signal: AbortSignal): Promise<string> {
  const [v] = await api("videos", { part: "snippet,statistics", id }, signal);
  if (!v) return "Video not found.";
  return `Title: ${v.snippet.title}\nChannel: ${v.snippet.channelTitle}\nPublished: ${v.snippet.publishedAt}\nViews: ${v.statistics?.viewCount ?? "unknown"}\nDescription: ${String(v.snippet.description).slice(0, 3000)}\n(No transcript: only these details are available.)`;
}

export async function searchVideos(q: string, signal: AbortSignal): Promise<string> {
  const items = await api("search", { part: "snippet", type: "video", maxResults: "5", q }, signal);
  return items.map((i) => `- ${i.snippet.title} (${i.snippet.channelTitle}) https://youtu.be/${i.id.videoId}`).join("\n") || "No videos found.";
}
