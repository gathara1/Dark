import WebSocket, { RawData } from "ws";
import { logger } from "../../lib/logger.js";

export async function startDerivBot(userId: string, token: string, config: any) {
  // 1. Connect to Deriv
  const ws = new WebSocket(`wss://ws.derivws.com/websockets/v3?app_id=${process.env.DERIV_APP_ID || 1089}`);
  
  let currentStake = Number(config.stake);
  let consecutiveLosses = 0;
  let totalProfit = 0;
  const entryDigit = Number(config.entry_digit);
  const martingaleFactor = Number(config.martingale_factor);

  ws.on('open', () => {
    // 2. Authorize
    ws.send(JSON.stringify({ authorize: token }));
  });

  // 3. Handle incoming messages
  ws.on('message', (data: RawData) => {
    let response: any;
    try {
      response = JSON.parse(data.toString());
    } catch (err: any) {
      // FIX: Typed the catch block and passed the error as an object to Pino
      logger.error({ err: err.message || err }, "Failed to parse WebSocket message");
      return;
    }

    // Handle Authorization
    if (response.msg_type === 'authorize') {
      if (response.error) {
        logger.error(`Deriv Auth Error: ${response.error.message}`);
        ws.close();
        return;
      }
      logger.info(`Bot started for user ${userId}. Balance: ${response.authorize.balance}`);
      ws.send(JSON.stringify({ ticks: config.market, subscribe: 1 }));
    }

    // Analyze Ticks (The Entry Logic)
    if (response.msg_type === 'tick') {
      const lastDigit = parseInt(response.tick.quote.toString().slice(-1));
      
      if (lastDigit === entryDigit) {
        ws.send(JSON.stringify({ forget_all: 'ticks' }));
        
        // Place the Trade
        ws.send(JSON.stringify({
          buy: 1,
          price: currentStake * 10,
          parameters: {
            amount: currentStake,
            basis: "stake",
            contract_type: "DIGITMATCH",
            currency: "USD",
            duration: 1,
            duration_unit: "t",
            underlying_symbol: config.market,
            barrier: entryDigit.toString()
          }
        }));
      }
    }

    // Handle Trade Results & Martingale
    if (response.msg_type === 'buy') {
      if (response.error) {
         logger.error(`Trade Error: ${response.error.message}`);
         ws.send(JSON.stringify({ ticks: config.market, subscribe: 1 }));
         return;
      }
      const contractId = response.buy.contract_id;
      logger.info(`Trade placed. Contract ID: ${contractId}`);
      ws.send(JSON.stringify({ proposal_open_contract: 1, contract_id: contractId, subscribe: 1 }));
    }

    if (response.msg_type === 'proposal_open_contract' && response.proposal_open_contract.is_sold) {
      const profit = parseFloat(response.proposal_open_contract.profit);
      totalProfit += profit;

      if (profit < 0) {
        consecutiveLosses++;
        currentStake = currentStake * martingaleFactor;
        logger.info(`Loss! Martingale Step ${consecutiveLosses}. New Stake: ${currentStake}`);
      } else {
        consecutiveLosses = 0;
        currentStake = Number(config.stake);
        logger.info(`Win! Profit: ${profit}. Stake reset to ${currentStake}`);
      }

      // Check Take Profit / Stop Loss
      if (totalProfit >= Number(config.take_profit)) {
        logger.info(`Take Profit hit! Stopping bot.`);
        ws.close();
      } else if (totalProfit <= -Number(config.stop_loss)) {
        logger.info(`Stop Loss hit! Stopping bot.`);
        ws.close();
      } else {
        ws.send(JSON.stringify({ ticks: config.market, subscribe: 1 }));
      }
    }
  });

  // FIX: Explicitly type `error` as `Error` to satisfy TypeScript strict mode
  ws.on('error', (error: Error) => {
    logger.error(`WebSocket Error: ${error.message}`);
  });
}
