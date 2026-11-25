# Alurb Trader update: manual edits (do these on GitHub)

All other files in this zip: copy over the same path in your repo.

## 1. backend/src/app.ts
Add with the other router imports:
    import { traderRouter } from "./routes/trader.js";
Add under `app.use("/api/admin", adminRouter);`:
    app.use("/api/trader", traderRouter);

## 2. backend/src/config/env.ts
Add right after the AI_OLLAMA_MODELS line (or after OLLAMA_MODEL):
    DERIV_CLIENT_ID: z.string().optional().default(""),
    DERIV_CLIENT_SECRET: z.string().optional().default(""),
    DERIV_REDIRECT_URI: z.string().optional().default(""),
    DERIV_SCOPES: z.string().optional().default("trade"),

## 3. frontend/src/lib/i18n.en.ts  (add inside the object, e.g. after "nav.projects")
  "nav.trader": "Trader",
  "trader.title": "Alurb Trader",
  "trader.subtitle": "Pick a strategy and trade with discipline. Results are never guaranteed.",
  "trader.placeholder": "Ask Alurb Trader…",
  "trader.suggest1": "Explain Lycifer 1 and its risks",
  "trader.suggest2": "Which strategy suits a small account?",
  "trader.suggest3": "Suggest safe inputs for Lycifer 2",
  "trader.suggest4": "Help me plan a stop-loss and take-profit",
  "trader.lockedTitle": "Premium feature",
  "trader.lockedBody": "Alurb Trader is available on the Premium plan. Upgrade to unlock it.",
  "trader.lockedCta": "Upgrade to Premium",
  "trader.connectDeriv": "Connect Deriv",
  "trader.connected": "Deriv account connected",
  "trader.notConnected": "Connect your Deriv account to trade",
  "trader.notConfigured": "The Deriv connection is not set up yet",
  "trader.expired": "Your Deriv session expired. Reconnect to continue.",
  "trader.disconnect": "Disconnect",
  "trader.strategy": "Strategy",
  "trader.risk": "Trading is risky and no result is guaranteed. Start on a demo account with small stakes.",
  "trader.toastConnected": "Deriv connected",
  "trader.toastDenied": "Deriv login was cancelled",
  "trader.toastError": "Could not connect to Deriv. Please try again.",
  "pricing.feat.trader": "Alurb Trader",

## 4. frontend/src/lib/i18n.fr.ts  (same keys, French)
  "nav.trader": "Trader",
  "trader.title": "Alurb Trader",
  "trader.subtitle": "Choisissez une stratégie et tradez avec discipline. Aucun résultat n'est garanti.",
  "trader.placeholder": "Posez une question à Alurb Trader…",
  "trader.suggest1": "Explique Lycifer 1 et ses risques",
  "trader.suggest2": "Quelle stratégie convient à un petit compte ?",
  "trader.suggest3": "Propose des réglages prudents pour Lycifer 2",
  "trader.suggest4": "Aide-moi à planifier un stop-loss et un take-profit",
  "trader.lockedTitle": "Fonction Premium",
  "trader.lockedBody": "Alurb Trader est disponible avec l'offre Premium. Passez à Premium pour le débloquer.",
  "trader.lockedCta": "Passer à Premium",
  "trader.connectDeriv": "Connecter Deriv",
  "trader.connected": "Compte Deriv connecté",
  "trader.notConnected": "Connectez votre compte Deriv pour trader",
  "trader.notConfigured": "La connexion Deriv n'est pas encore configurée",
  "trader.expired": "Votre session Deriv a expiré. Reconnectez-vous pour continuer.",
  "trader.disconnect": "Déconnecter",
  "trader.strategy": "Stratégie",
  "trader.risk": "Le trading est risqué et aucun résultat n'est garanti. Commencez sur un compte démo avec de petites mises.",
  "trader.toastConnected": "Deriv connecté",
  "trader.toastDenied": "Connexion Deriv annulée",
  "trader.toastError": "Impossible de se connecter à Deriv. Réessayez.",
  "pricing.feat.trader": "Alurb Trader",

## 5. Render environment variables
    DERIV_CLIENT_ID=<from developers.deriv.com>
    DERIV_REDIRECT_URI=https://alurb.vercel.app/api/trader/deriv/callback
    (optional) DERIV_CLIENT_SECRET=<only if Deriv gave you one>
The redirect URI must be registered with Deriv exactly as written and must go through your site's /api proxy.

## 6. Optional cleanup
frontend/src/pages/app/SecurityLocked.tsx is no longer used. You can delete it.
