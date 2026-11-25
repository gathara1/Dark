import { Router } from "express";
import { env } from "../config/env.js";
import { requireVerified } from "../middleware/auth.js";
import { logger } from "../lib/logger.js";
import { limiter } from "../lib/rateLimit.js";
import { assertTraderAccess } from "../services/trader/access.js";
import { STRATEGIES } from "../services/trader/strategies.js";
import { completeDerivLogin, derivStatus, disconnectDeriv, startDerivLogin } from "../services/trader/deriv.js";

export const traderRouter = Router();

// Deriv sends the browser back here after login. The OAuth state identifies the user.
traderRouter.get("/deriv/callback", async (req, res) => {
  const home = `${env().APP_URL.replace(/\/$/, "")}/app/trader`;
  try {
    const code = String(req.query.code || "");
    const state = String(req.query.state || "");
    if (req.query.error || !code || !state) return res.redirect(`${home}?deriv=denied`);
    await completeDerivLogin(code, state);
    return res.redirect(`${home}?deriv=connected`);
  } catch (err) {
    logger.warn({ err: (err as Error).message }, "deriv oauth callback failed");
    return res.redirect(`${home}?deriv=error`);
  }
});

traderRouter.use(requireVerified);

const connectLimiter = limiter("deriv-connect", { windowMs: 15 * 60_000, limit: 20, keyGenerator: (req) => String((req as any).user?._id) });

traderRouter.get("/overview", async (req, res) => {
  await assertTraderAccess(req.user);
  res.json({ strategies: STRATEGIES, deriv: await derivStatus(req.user._id) });
});

traderRouter.post("/deriv/connect", connectLimiter, async (req, res) => {
  await assertTraderAccess(req.user);
  res.json({ url: await startDerivLogin(req.user._id) });
});

traderRouter.post("/deriv/disconnect", async (req, res) => {
  await assertTraderAccess(req.user);
  await disconnectDeriv(req.user._id);
  res.json({ ok: true });
});
