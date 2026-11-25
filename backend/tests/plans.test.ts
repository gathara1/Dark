import { describe, expect, it } from "vitest";
import { basePlans } from "../src/config/plans.js";

describe("plan features", () => {
  it("limits the security assistant to premium and custom plans", () => {
    const p = basePlans();
    expect(p.free.securityAssistant).toBe(false);
    expect(p.pro.securityAssistant).toBe(false);
    expect(p.premium.securityAssistant).toBe(true);
    expect(p.custom.securityAssistant).toBe(true);
  });

  it("limits Alurb Trader to premium and custom plans", () => {
    const p = basePlans();
    expect(p.free.traderAssistant).toBe(false);
    expect(p.pro.traderAssistant).toBe(false);
    expect(p.premium.traderAssistant).toBe(true);
    expect(p.custom.traderAssistant).toBe(true);
  });
});
