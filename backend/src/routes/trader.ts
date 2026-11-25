import { Router } from "express";
import { env } from "../config/env.js";
import { requireVerified } from "../middleware/auth.js";
import { logger } from "../lib/logger.js";
import { limiter } from "../lib/rateLimit.js";
import { assertTraderAccess } from "../services/trader/access.js";
import { STRATEGIES } from "../services/trader/strategies.js";
import { completeDerivLogin, derivStatus, disconnectDeriv, startDerivLogin } from "../services/trader/deriv.js";
// You will need to import your AI provider (e.g., OpenAI, DeepSeek, Ollama) and Deriv execute function
// import { generateChatResponse } from "../services/ai.js";
// import { executeDerivTrade } from "../services/trader/execution.js";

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
const tradeLimiter = limiter("deriv-trade", { windowMs: 60_000, limit: 10, keyGenerator: (req) => String((req as any).user?._id) });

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

// ==========================================
// NEW ENDPOINTS FOR TRADING & BRAINSTORMING
// ==========================================

/**
 * 1. AI Chat Brainstorming Endpoint
 * Receives the chat history and responds using the TRADER persona.
 */
traderRouter.post("/chat", tradeLimiter, async (req, res) => {
  await assertTraderAccess(req.user);
  
  try {
    const { messages } = req.body; // Array of { role: "user" | "assistant", content: string }

    if (!messages || !Array.isArray(messages)) {
      return res.status(400).json({ error: "Messages array is required" });
    }

    // Verify user has a connected Deriv account
    const deriv = await derivStatus(req.user._id);
    if (!deriv.connected) {
      return res.status(403).json({ error: "Please connect your Deriv account first." });
    }

    // Here you will call your AI service (OpenAI, DeepSeek, etc.)
    // We inject the AI_TRADER_PROMPT from env.ts to enforce the brainstorming logic.
    /*
    const response = await generateChatResponse({
      systemPrompt: env().AI_TRADER_PROMPT,
      messages: messages,
      // If you have function calling enabled, add the execute_deriv_trade tool here
    });
    
    return res.json({ content: response });
    */

    // Placeholder response (Replace with actual AI call above)
    return res.json({ 
      content: "I'm ready to trade. What asset are you looking at, what stake, and what duration? Remember, I won't execute until you confirm." 
    });

  } catch (err) {
    logger.error({ err }, "trader chat failed");
    res.status(500).json({ error: "Failed to process AI response" });
  }
});

/**
 * 2. Execute Trade Endpoint
 * Triggered by the frontend "Confirm Trade" button or the AI Tool Call.
 */
traderRouter.post("/execute", tradeLimiter, async (req, res) => {
  await assertTraderAccess(req.user);

  try {
    const { symbol, contractType, stake, duration, durationUnit } = req.body;

    if (!symbol || !contractType || !stake || !duration || !durationUnit) {
      return res.status(400).json({ error: "Missing required trade parameters" });
    }

    // Call your Deriv WebSocket execution service
    // const result = await executeDerivTrade(req.user._id, { symbol, contractType, stake, duration, durationUnit });

    logger.info({ userId: req.user._id, symbol, contractType, stake }, "Trade executed");

    // Return the contract ID or success status
    return res.json({ 
      success: true, 
      message: `Successfully placed a ${contractType} trade on ${symbol} for $${stake}.`,
      // contractId: result.contractId
    });

  } catch (err) {
    logger.error({ err }, "trade execution failed");
    res.status(500).json({ error: "Failed to execute trade" });
  }
});
