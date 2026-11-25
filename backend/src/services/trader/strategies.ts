export const STRATEGY_IDS = ["lycifer-1", "lycifer-2"] as const;
export type StrategyId = (typeof STRATEGY_IDS)[number];

export interface StrategyInput {
  key: string;
  label: string;
  default: number;
  min: number;
  max: number;
  step: number;
}

export interface TraderStrategy {
  id: StrategyId;
  name: string;
  symbol: string;
  market: string;
  contract: string;
  duration: string;
  inputs: StrategyInput[];
  howItWorks: string[];
  risks: string[];
}

// Summarised from the two Deriv Bot XML files supplied by the owner.
export const STRATEGIES: TraderStrategy[] = [
  {
    id: "lycifer-1",
    name: "Lycifer 1 - Over/Under Martingale",
    symbol: "1HZ15V",
    market: "Volatility 15 (1s) Index",
    contract: "Digits Over/Under",
    duration: "1 tick",
    inputs: [
      { key: "stake", label: "Stake", default: 20, min: 0.35, max: 1000, step: 0.01 },
      { key: "martingale", label: "Martingale factor", default: 2, min: 1.1, max: 3, step: 0.1 },
      { key: "martingaleLevel", label: "Martingale level", default: 4, min: 1, max: 6, step: 1 },
      { key: "takeProfit", label: "Take profit", default: 200, min: 1, max: 100000, step: 1 }
    ],
    howItWorks: [
      "Trades 1-tick Digits Over/Under contracts on Volatility 15 (1s).",
      "After a win the stake returns to the base stake and the bot alternates between its two Over/Under setups.",
      "After a loss the stake is multiplied by the martingale factor and the bot switches to prediction 4.",
      "It stops when total profit reaches the take profit, or when the martingale level is used up."
    ],
    risks: [
      "Martingale multiplies the stake after every loss. At the defaults (stake 20, factor 2, level 4) one losing streak can cost roughly 15 to 31 times the base stake.",
      "Digit outcomes are random, so no setting makes a win certain."
    ]
  },
  {
    id: "lycifer-2",
    name: "Lycifer 2 - Under 7 Entry-Digit Recovery",
    symbol: "1HZ50V",
    market: "Volatility 50 (1s) Index",
    contract: "Digits Under 7",
    duration: "1 tick",
    inputs: [
      { key: "stake", label: "Stake", default: 2, min: 0.35, max: 1000, step: 0.01 },
      { key: "entryDigit", label: "Entry digit", default: 9, min: 0, max: 9, step: 1 },
      { key: "runs", label: "Number of runs", default: 3, min: 1, max: 20, step: 1 }
    ],
    howItWorks: [
      "Trades 1-tick Digits Under 7 on Volatility 50 (1s).",
      "Uses an entry-digit filter: a trade is placed when the last digit matches the entry digit (default 9).",
      "After a loss it sizes the next stake from the total lost so far, aiming for one win to recover it.",
      "It counts completed runs and stops once the number of runs is reached and total profit is at least 0.01.",
      "The minimum stake is 0.35."
    ],
    risks: [
      "Recovery staking grows the stake after losses, so a bad streak can be expensive.",
      "Under 7 wins often but pays little, so one loss can erase many wins. Results are never guaranteed."
    ]
  }
];

export function isStrategyId(v: unknown): v is StrategyId {
  return typeof v === "string" && (STRATEGY_IDS as readonly string[]).includes(v);
}

export function getStrategy(id: unknown) {
  return isStrategyId(id) ? STRATEGIES.find((s) => s.id === id) : undefined;
}

export function strategyBrief(s: TraderStrategy) {
  const inputs = s.inputs.map((i) => `${i.label} (default ${i.default}, allowed ${i.min} to ${i.max})`).join("; ");
  return [
    `Strategy "${s.name}" (id ${s.id}): ${s.contract} on ${s.market} (${s.symbol}), duration ${s.duration}.`,
    `Inputs: ${inputs}.`,
    `How it works: ${s.howItWorks.join(" ")}`,
    `Risks: ${s.risks.join(" ")}`
  ].join("\n");
}
