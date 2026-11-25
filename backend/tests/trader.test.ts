import { describe, expect, it } from "vitest";
import { isStrategyId, STRATEGIES } from "../src/services/trader/strategies.js";
import { traderPrompt } from "../src/services/trader/prompt.js";

describe("trader strategies", () => {
  it("knows the two built-in strategies", () => {
    expect(STRATEGIES.map((s) => s.id)).toEqual(["lycifer-1", "lycifer-2"]);
    expect(isStrategyId("lycifer-1")).toBe(true);
    expect(isStrategyId("nope")).toBe(false);
  });

  it("builds a prompt that lists both strategies and forbids guarantees", () => {
    const p = traderPrompt("lycifer-2");
    expect(p).toContain("lycifer-1");
    expect(p).toContain("lycifer-2");
    expect(p).toMatch(/Never say or imply that any trade/);
    expect(p).toContain('The user selected "Lycifer 2');
  });
});
