import { Router } from "express";
import { z } from "zod";
import mongoose, { Schema } from "mongoose";
import { body, objectId } from "../lib/validate.js";
import { AppError, badRequest } from "../lib/errors.js";
import { encrypt, decrypt, signPayload, verifyPayload } from "../lib/crypto.js";
import { requireAuth, requireVerified } from "../middleware/auth.js";
import { projectAccess } from "../services/access.js";
import { ProjectFile } from "../models/index.js";
import { logger } from "../lib/logger.js";

const accountSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, required: true, unique: true },
  login: { type: String, required: true },
  token: { type: String, required: true }, // encrypted
  repos: { type: Map, of: String, default: {} } // projectId -> owner/name
});
const GithubAccount = mongoose.models.GithubAccount || mongoose.model("GithubAccount", accountSchema);

function config() {
  const { GITHUB_CLIENT_ID: id, GITHUB_CLIENT_SECRET: secret, GITHUB_REDIRECT_URI: redirect } = process.env;
  if (!id || !secret || !redirect) throw new AppError(503, "github_not_configured", "GitHub is not configured on the server");
  return { id, secret, redirect };
}

async function gh(token: string, method: string, path: string, data?: unknown): Promise<any> {
  const res = await fetch(`https://api.github.com${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "User-Agent": "alurb-ai", "Content-Type": "application/json" },
    body: data ? JSON.stringify(data) : undefined,
    signal: AbortSignal.timeout(30_000)
  });
  const json: any = await res.json().catch(() => ({}));
  if (res.status === 401) throw new AppError(401, "github_reconnect", "GitHub access expired. Disconnect and connect again.");
  if (!res.ok) throw new AppError(res.status === 422 ? 409 : 502, "github_error", `GitHub: ${json.errors?.[0]?.message || json.message || res.status}`);
  return json;
}

export const githubRouter = Router();
githubRouter.use(requireAuth, requireVerified);

githubRouter.get("/status", async (req, res) => {
  const account: any = await GithubAccount.findOne({ userId: req.user._id });
  res.json({ connected: !!account, login: account?.login ?? null });
});

githubRouter.get("/authorize", (req, res) => {
  const { id, redirect } = config();
  const project = objectId.safeParse(req.query.project).success ? String(req.query.project) : "";
  const state = signPayload({ u: String(req.user._id), p: project }, 600, "github");
  res.redirect(`https://github.com/login/oauth/authorize?${new URLSearchParams({ client_id: id, redirect_uri: redirect, scope: "repo", state })}`);
});

githubRouter.get("/callback", async (req, res) => {
  const { id, secret, redirect } = config();
  // The signed state must belong to the person who is logged in now.
  const state = verifyPayload<{ u: string; p: string }>(String(req.query.state || ""), "github");
  if (!state || state.u !== String(req.user._id)) throw badRequest("github_state", "This GitHub sign-in link is invalid or expired");
  const back = state.p ? `/app/projects/${state.p}` : "/app/projects";
  if (!req.query.code) return res.redirect(back);
  const tokenRes = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({ client_id: id, client_secret: secret, code: String(req.query.code), redirect_uri: redirect })
  });
  const data: any = await tokenRes.json();
  if (!data.access_token) {
    logger.warn({ error: data.error }, "github token exchange failed");
    throw badRequest("github_oauth", "GitHub sign-in failed. Check the client ID and secret.");
  }
  const user = await gh(data.access_token, "GET", "/user");
  await GithubAccount.updateOne({ userId: req.user._id }, { $set: { login: user.login, token: encrypt(data.access_token) } }, { upsert: true });
  res.redirect(back);
});

githubRouter.delete("/", async (req, res) => {
  await GithubAccount.deleteOne({ userId: req.user._id });
  res.json({ ok: true });
});

githubRouter.post("/push/:projectId", async (req, res) => {
  const { project } = await projectAccess(req, String(req.params.projectId), "owner");
  const { name } = body(req, z.object({ name: z.string().trim().regex(/^[A-Za-z0-9._-]{1,90}$/) }));
  const account: any = await GithubAccount.findOne({ userId: req.user._id });
  if (!account) throw new AppError(401, "github_reconnect", "Connect GitHub first");
  const files: any[] = await ProjectFile.find({ projectId: project._id }).lean();
  if (!files.length) throw badRequest("github_empty", "This project has no files to push");

  const token = decrypt(account.token);
  const key = String(project._id);
  let full: string = account.repos?.get(key);
  // A name that already exists is rejected by GitHub, so other repos are never overwritten.
  if (!full) {
    full = (await gh(token, "POST", "/user/repos", { name, private: true, auto_init: true })).full_name;
    account.repos.set(key, full);
    await account.save();
  }
  const repo = await gh(token, "GET", `/repos/${full}`);
  const ref = await gh(token, "GET", `/repos/${full}/git/ref/heads/${repo.default_branch}`);
  const head = await gh(token, "GET", `/repos/${full}/git/commits/${ref.object.sha}`);
  const tree: any[] = [];
  for (const f of files) {
    if (f.encoding === "base64") {
      const blob = await gh(token, "POST", `/repos/${full}/git/blobs`, { content: f.content, encoding: "base64" });
      tree.push({ path: f.path, mode: "100644", type: "blob", sha: blob.sha });
    } else {
      tree.push({ path: f.path, mode: "100644", type: "blob", content: f.content });
    }
  }
  const newTree = await gh(token, "POST", `/repos/${full}/git/trees`, { base_tree: head.tree.sha, tree });
  const commit = await gh(token, "POST", `/repos/${full}/git/commits`, { message: "Update from Alurb AI", tree: newTree.sha, parents: [ref.object.sha] });
  await gh(token, "PATCH", `/repos/${full}/git/refs/heads/${repo.default_branch}`, { sha: commit.sha });
  res.json({ url: repo.html_url });
});
