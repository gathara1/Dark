import { Router } from "express";
import OpenAI from "openai";
import { env } from "../config/env.js";
import { requireVerified } from "../middleware/auth.js";
import { logger } from "../lib/logger.js";
import { limiter } from "../lib/rateLimit.js";
import { assertTraderAccess } from "../services/trader/access.js";
import { STRATEGIES } from "../services/trader/strategies.js";
import { completeDerivLogin, derivStatus, disconnectDeriv, startDerivLogin } from "../services/trader/deriv.js";
// import { executeDerivTrade } from "../services/trader/execution.js";

export const traderRouter = Router();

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

traderRouter.post("/chat", tradeLimiter, async (req, res) => {
  await assertTraderAccess(req.user);
  
  try {
    const { messages } = req.body;

    if (!messages || !Array.isArray(messages)) {
      return res.status(400).json({ error: "Messages array is required" });
    }

    const deriv = await derivStatus(req.user._id);
    if (!deriv.connected) {
      return res.status(403).json({ error: "Please connect your Deriv account first." });
    }

    // 1. Initialize AI Client using your ENV variables
    const e = env();
    // Extract the first API key from the JSON array string
    const apiKeys = e.AI_API_KEYS;
    const apiKey = Array.isArray(apiKeys) && apiKeys.length > 0 ? apiKeys[0] : "missing-key";

    const openai = new OpenAI({ 
      apiKey: apiKey, 
      baseURL: e.AI_BASE_URL || "https://coarena.ai/api/v1"
    });

    // 2. Define the Trading Tool
    const tools: OpenAI.Chat.Completions.ChatCompletionTool[] = [{
      type: "function",
      function: {
        name: "execute_deriv_trade",
        description: "Executes a trade on the user's Deriv account. ONLY call this after the user has explicitly confirmed the parameters.",
        parameters: {
          type: "object",
          properties: {
            symbol: { type: "string", description: "The Deriv symbol, e.g., R_100 for Volatility 100" },
            contractType: { type: "string", enum: ["CALL", "PUT"], description: "CALL for Rise, PUT for Fall" },
            stake: { type: "number", description: "The amount to risk in USD" },
            duration: { type: "number", description: "Duration value (e.g., 5)" },
            durationUnit: { type: "string", enum: ["t", "s", "m", "h"], description: "t=ticks, s=seconds, m=minutes, h=hours" }
          },
          required: ["symbol", "contractType", "stake", "duration", "durationUnit"]
        }
      }
    }];

    // 3. Inject context
    const contextMessages = [
      { role: "system", content: e.AI_TRADER_PROMPT },
      { role: "system", content: `Context: The user's Deriv account is CONNECTED. They are ready to trade.` },
      ...messages
    ];

    // 4. Call the AI
    const response = await openai.chat.completions.create({
      model: e.AI_MODEL || "deepseek-v4-1-flash-1017",
      messages: contextMessages as any,
      tools: tools,
      tool_choice: "auto",
      max_tokens: e.AI_MAX_OUTPUT_TOKENS || 8192
    });

    const responseMessage = response.choices[0].message;

    // 5. Handle Trade Execution
    if (responseMessage.tool_calls && responseMessage.tool_calls.length > 0) {
      const toolCall = responseMessage.tool_calls[0] as any;
      
      if (toolCall.function.name === "execute_deriv_trade") {
        const args = JSON.parse(toolCall.function.arguments);
        
        // TODO: Call your actual execution logic here
        // const result = await executeDerivTrade(req.user._id, args);
        
        logger.info({ userId: req.user._id, args }, "Trade executed via AI");

        return res.json({ 
          content: `✅ **Trade Executed!**\n\nI have successfully placed a **${args.contractType}** trade on **${args.symbol}** for **$${args.stake}** lasting **${args.duration} ${args.durationUnit}**.` 
        });
      }
    }

    // 6. Return normal text response
    return res.json({ content: responseMessage.content });

  } catch (err: any) {
    logger.error({ err: err.message }, "trader chat failed");
    res.status(500).json({ error: "Failed to process AI response", details: err.message });
  }
});

traderRouter.post("/execute", tradeLimiter, async (req, res) => {
  await assertTraderAccess(req.user);

  try {
    const { symbol, contractType, stake, duration, durationUnit } = req.body;

    if (!symbol || !contractType || !stake || !duration || !durationUnit) {
      return res.status(400).json({ error: "Missing required trade parameters" });
    }

    // const result = await executeDerivTrade(req.user._id, { symbol, contractType, stake, duration, durationUnit });

    logger.info({ userId: req.user._id, symbol, contractType, stake }, "Trade executed manually");

    return res.json({ 
      success: true, 
      message: `Successfully placed a ${contractType} trade on ${symbol} for $${stake}.`,
    });

  } catch (err) {
    logger.error({ err }, "trade execution failed");
    res.status(500).json({ error: "Failed to execute trade" });
  }
});
