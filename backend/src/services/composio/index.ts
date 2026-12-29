// Gmail (read only) through Composio. Each Alurb user connects their own account.
export const composioEnabled = () => !!process.env.COMPOSIO_API_KEY && !!process.env.COMPOSIO_GMAIL_AUTH_CONFIG_ID;

async function post(path: string, data: unknown, signal: AbortSignal): Promise<any> {
  const res = await fetch(`https://backend.composio.dev/api/v3.1${path}`, {
    method: "POST",
    headers: { "x-api-key": process.env.COMPOSIO_API_KEY!, "Content-Type": "application/json" },
    body: JSON.stringify(data),
    signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)])
  });
  const json: any = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error?.message ?? `Composio returned ${res.status}`);
  return json;
}

export async function connectGmail(userId: string, signal: AbortSignal): Promise<string> {
  const link = await post("/connected_accounts/link", { auth_config_id: process.env.COMPOSIO_GMAIL_AUTH_CONFIG_ID, user_id: userId }, signal);
  return `Give the user this link to connect their Gmail, then ask them to send /gmail again: ${link.redirect_url}`;
}

export async function recentEmails(userId: string, query: string, signal: AbortSignal): Promise<string> {
  const out = await post("/tools/execute/GMAIL_FETCH_EMAILS", { user_id: userId, arguments: { max_results: 5, query } }, signal);
  if (!out.successful) throw new Error(String(out.error ?? "Gmail request failed"));
  return JSON.stringify(out.data).slice(0, 12_000);
}
