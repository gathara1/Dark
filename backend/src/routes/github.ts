// backend/src/routes/github.ts
import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { body } from "../lib/validate.js";
import { AppError, forbidden } from "../lib/errors.js";
import { ProviderKey, AdminSetting, ProviderUsage } from "../models/index.js";
import { sha256, decrypt, maskSecret } from "../lib/crypto.js";
import { providerConfig } from "../config/provider.js";

export const githubRouter = Router();

// GitHub OAuth flow initiation
githubRouter.get("/authorize", async (req: Request, res: Response) => {
  // ... OAuth flow
});

// GitHub OAuth callback
githubRouter.get("/callback", async (req: Request, res: Response) => {
  // ... handle callback, store keys
});

// Test GitHub key
githubRouter.post("/test", async (req: Request, res: Response) => { ... });

// List user's GitHub-connected repos
githubRouter.get("/repos", async (req: Request, res: Response) => { ... });

export { githubRouter };
