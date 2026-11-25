import WebSocket, { RawData } from "ws";
import { logger } from "../../lib/logger.js";

export async function startDerivBot(userId: string, token: string, config: any) {
  // 1. Connect to Deriv
  const ws = new WebSocket(`wss://ws.derivws.com/websockets/v3?app_id=${process.env.DERIV_APP_ID}`);
  
  let currentStake = Number(config.stake);
  let consecutiveLosses = 0;
  let totalProfit = 0;
  const entryDigit = Number(config.entry_digit); // Ensure it's a number
  const martingaleFactor = Number(config.martingale_factor);

  ws.on('open', () => {
    // 2. Authorize
    ws.send(JSON.stringify({ authorize: token }));
  });

  // FIX: Added the RawData type here
  ws.on('message', (data: RawData) => {
    const response = JSON.parse(data.toString());

    // 3. Handle Authorization
    if (response.msg_type === 'authorize') {
      if (response.error) {
        logger.error(`Deriv Auth Error: ${response.error.message}`);
        ws.close();
        return;
      }
      logger.info(`Bot started for user ${userId}. Balance: ${response.authorize.balance}`);
      // Start watching ticks
      ws.send(JSON.stringify({ ticks: config.market, subscribe: 1 }));
    }

    // 4. Analyze Ticks (The Entry Logic)
    if (response.msg_type === 'tick') {
      const lastDigit = parseInt(response.tick.quote.toString().slice(-1));
      
      // If the last digit matches the entry digit (e.g., 9)
      if (lastDigit === entryDigit) {
        // Stop watching ticks and buy
        ws.send(JSON.stringify({ forget_all: 'ticks' }));
        
        // 5. Place the Trade
        ws.send(JSON.stringify({
          buy: 1,
          price: currentStake * 10, // Max payout limit
          parameters: {
            amount: currentStake,
            basis: "stake",
            contract_type: "DIGITMATCH", // Matches the selected digit
            currency: "USD",
            duration: 1, // 1 tick
            duration_unit: "t",
            underlying_symbol: config.market,
            barrier: entryDigit.toString()
          }
        }));
      }
    }

    // 6. Handle Trade Results & Martingale
    if (response.msg_type === 'buy') {
      if (response.error) {
         logger.error(`Trade Error: ${response.error.message}`);
         // If trade fails, resume watching ticks
         ws.send(JSON.stringify({ ticks: config.market, subscribe: 1 }));
         return;
      }
      const contractId = response.buy.contract_id;
      logger.info(`Trade placed. Contract ID: ${contractId}`);
      // Subscribe to the contract to see if it wins or loses
      ws.send(JSON.stringify({ proposal_open_contract: 1, contract_id: contractId, subscribe: 1 }));
    }

    if (response.msg_type === 'proposal_open_contract' && response.proposal_open_contract.is_sold) {
      const profit = parseFloat(response.proposal_open_contract.profit);
      totalProfit += profit;

      if (profit < 0) {
        // LOSS: Apply Martingale
        consecutiveLosses++;
        currentStake = currentStake * martingaleFactor;
        logger.info(`Loss! Martingale Step ${consecutiveLosses}. New Stake: ${currentStake}`);
      } else {
        // WIN: Reset Martingale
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
        // Continue watching ticks for the next entry
        ws.send(JSON.stringify({ ticks: config.market, subscribe: 1 }));
      }
    }
  });

  ws.on('error', (error) => {
    logger.error(`WebSocket Error: ${error.message}`);
  });
}
