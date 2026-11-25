import { forbidden } from "../../lib/errors.js";
import { getPlan } from "../settings.js";

export async function assertTraderAccess(user: any) {
  if (user?.role === "admin") return;
  const plan = await getPlan(user?.plan || "free");
  if (!plan.traderAssistant) throw forbidden("plan_upgrade_required", "Alurb Trader requires the Premium plan");
}
