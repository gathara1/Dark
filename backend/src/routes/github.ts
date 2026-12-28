import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { body } from "../lib/validate.js";
import { AppError, forbidden } from "../lib/errors.js";
import { ProviderKey, AdminSetting, ProviderUsage } from "../models/index.js";
import { sha256, decrypt, maskSecret } from "../lib/crypto.js";
import { providerConfig } from "../config/provider.js";
import { logger } from "../lib/logger.js";
import { providerManager } from "../services/ai/providerManager.js";

export const githubRouter = Router();

// GitHub OAuth flow initiation
githubRouter.get("/authorize", async (req: Request, res: Response) => {
  const { GITHUB_CLIENT_ID, GITHUB_REDIRECT_URI } = process.env;
  if (!GITHUB_CLIENT_ID) {
    throw new AppError(503, "provider_not_configured", "GitHub OAuth not configured");
  }

  const state = Buffer.from(JSON.stringify({
    redirect: req.query.redirect || "/",
    userId: req.user?._id
  })).toString("base64");

  const authUrl = `https://github.com/login/oauth/authorize?client_id=${GITHUB_CLIENT_ID}&redirect_uri=${encodeURIComponent(GITHUB_REDIRECT_URI ?? "")}&scope=repo&state=${state}`;
  res.redirect(authUrl);
});

// GitHub OAuth callback
githubRouter.get("/callback", async (req: Request, res: Response) => {
  const code = req.query.code as string | undefined;
  const state = req.query.state as string | undefined;

  if (!code) {
    throw new AppError(400, "missing_code", "GitHub OAuth callback missing code");
  }

  const tokenRes = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: {
      "Accept": "application/json",
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      client_id: process.env.GITHUB_CLIENT_ID,
      client_secret: process.env.GITHUB_CLIENT_SECRET,
      code
    })
  });

  const tokenData = await tokenRes.json();
  const accessToken = tokenData.access_token;

  if (!accessToken) {
    throw new AppError(400, "oauth_failed", "GitHub OAuth failed");
  }

  const userRes = await fetch("https://api.github.com/user", {
    headers: {
      "Authorization": `Bearer ${accessToken}`,
      "Accept": "application/vnd.github.v3+json"
    }
  });

  const githubUser = await userRes.json();

  try {
    const existingKey = await ProviderKey.findOne({
      provider: "github",
      owner: req.user?._id
    }).lean<any>();

    if (existingKey) {
      await ProviderKey.updateOne(
        { _id: existingKey._id },
        {
          $set: {
            encryptedKey: await decrypt(accessToken),
            label: githubUser.login,
            owner: req.user?._id,
            enabled: true
          }
        }
      );
    } else {
      await ProviderKey.create({
        provider: "github",
        encryptedKey: await decrypt(accessToken),
        label: githubUser.login,
        owner: req.user?._id,
        enabled: true
      });
    }
  } catch (err) {
    logger.error({ err }, "GitHub OAuth key storage error");
  }

  const fingerprint = sha256(`github:${accessToken}`).slice(0, 16);

  res.json({
    success: true,
    githubUser: {
      id: githubUser.id,
      login: githubUser.login,
      email: githubUser.email
    },
    fingerprint
  });
});

// Test GitHub key
githubRouter.post("/test", async (req: Request, res: Response) => {
  const fingerprint = body(req, z.object({ fingerprint: z.string() })).fingerprint;
  const key = providerManager?.keys?.get(fingerprint);
  if (!key) {
    throw new AppError(404, "key_not_found", "GitHub key not found");
  }
  try {
    res.json({ ok: true, label: key.label });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    res.status(500).json({ ok: false, error: message });
  }
});

// List user's GitHub-connected repos
githubRouter.get("/repos", async (req: Request, res: Response) => {
  try {
    const keys = await ProviderKey.find({ provider: "github", owner: req.user?._id, enabled: true })
      .select("label fingerprint")
      .lean<any[]>();
    res.json({ keys });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: message });
  }
});

export default githubRouter;
