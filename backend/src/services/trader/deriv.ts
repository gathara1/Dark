import crypto from "node:crypto";
import { env } from "../../config/env.js";
import { AppError, badRequest, unavailable } from "../../lib/errors.js";
import { encrypt } from "../../lib/crypto.js";
import { DerivConnection, DerivOAuthState } from "../../models/index.js";

const AUTH_URL = "https://auth.deriv.com/oauth2/auth";
const TOKEN_URL = "https://auth.deriv.com/oauth2/token";

export function derivConfigured() {
  return Boolean(env().DERIV_CLIENT_ID);
}

function redirectUri() {
  const e = env();
  return e.DERIV_REDIRECT_URI || `${e.APP_URL.replace(/\/$/, "")}/api/trader/deriv/callback`;
}

export async function startDerivLogin(userId: unknown) {
  if (!derivConfigured()) throw unavailable("deriv_not_configured", "The Deriv connection is not set up yet");
  const e = env();
  const verifier = crypto.randomBytes(48).toString("base64url");
  const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
  const state = crypto.randomBytes(24).toString("base64url");
  await DerivOAuthState.create({ state, userId, verifier });
  const params = new URLSearchParams({
    response_type: "code",
    client_id: e.DERIV_CLIENT_ID,
    redirect_uri: redirectUri(),
    scope: e.DERIV_SCOPES,
    state,
    code_challenge: challenge,
    code_challenge_method: "S256"
  });
  return `${AUTH_URL}?${params.toString()}`;
}

export async function completeDerivLogin(code: string, state: string) {
  const e = env();
  const rec = await DerivOAuthState.findOneAndDelete({ state }).lean<any>();
  if (!rec) throw badRequest("invalid_state", "The login request expired. Please try again.");
  const form = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: e.DERIV_CLIENT_ID,
    code,
    code_verifier: rec.verifier,
    redirect_uri: redirectUri()
  });
  if (e.DERIV_CLIENT_SECRET) form.set("client_secret", e.DERIV_CLIENT_SECRET);
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: form,
    signal: AbortSignal.timeout(15_000)
  });
  const data: any = await res.json().catch(() => null);
  if (!res.ok || !data?.access_token) throw new AppError(502, "deriv_token_failed", "Deriv did not accept the login");
  await DerivConnection.findOneAndUpdate(
    { userId: rec.userId },
    {
      $set: {
        accessTokenEnc: encrypt(String(data.access_token)),
        refreshTokenEnc: data.refresh_token ? encrypt(String(data.refresh_token)) : null,
        scope: String(data.scope || e.DERIV_SCOPES),
        expiresAt: new Date(Date.now() + (Number(data.expires_in) || 3600) * 1000),
        connectedAt: new Date()
      }
    },
    { upsert: true }
  );
  return String(rec.userId);
}

export async function derivStatus(userId: unknown) {
  const conn = await DerivConnection.findOne({ userId }).lean<any>();
  return {
    configured: derivConfigured(),
    connected: Boolean(conn),
    expired: Boolean(conn && new Date(conn.expiresAt).getTime() < Date.now()),
    scope: conn?.scope || "",
    expiresAt: conn?.expiresAt || null,
    connectedAt: conn?.connectedAt || null
  };
}

export async function disconnectDeriv(userId: unknown) {
  await DerivConnection.deleteOne({ userId });
}
