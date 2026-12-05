import {
  ContractCallQuery,
  ContractExecuteTransaction,
  ContractFunctionParameters,
  ContractId,
  Hbar,
  type Client,
} from "@hiero-ledger/sdk";
import { loadConfig, type Config } from "../config.js";
import type { TradeVenue } from "../types.js";
import { hederaClient } from "./client.js";

/**
 * The trade venue is our own ParimutuelMarket (solidity/src) on Hedera EVM testnet,
 * settled in HBAR. HBAR avoids the two testnet tokens that are both called "USDC"
 * (0.0.429274 Circle, 0.0.5449 SaucerSwap).
 *
 * Inside the EVM every amount is in tinybars (1 HBAR = 1e8 tinybars).
 */
export const TINYBARS_PER_HBAR = 100_000_000n;

export type Outcome = "unresolved" | "yes" | "no" | "void";
const OUTCOMES: Outcome[] = ["unresolved", "yes", "no", "void"];

export interface MarketState {
  contractId: string;
  marketId: number;
  closeTime: Date;
  outcome: Outcome;
  yesPool: bigint;
  noPool: bigint;
  /** yesPool / (yesPool + noPool). 0.5 when both pools are empty. */
  yesPrice: number;
}

export interface TradeOrder {
  side: "yes" | "no";
  stakeTinybars: bigint;
}

export interface TradeFill {
  venue: TradeVenue;
  contractId: string;
  marketId: number;
  transactionId: string;
  consensusTimestamp: string;
  side: "yes" | "no";
  stakeTinybars: bigint;
  /** Pool share of the bought side after the trade: what one unit of stake is priced at. */
  fillPrice: number;
  yesPriceAfter: number;
}

export function hbarToTinybars(hbar: number): bigint {
  return BigInt(Math.round(hbar * Number(TINYBARS_PER_HBAR)));
}

export function tinybarsToHbar(tinybars: bigint): number {
  return Number(tinybars) / Number(TINYBARS_PER_HBAR);
}

/** Implied YES price for a pair of pools. */
export function poolPrice(yesPool: bigint, noPool: bigint): number {
  const pot = yesPool + noPool;
  if (pot === 0n) return 0.5;
  return Number((yesPool * 1_000_000n) / pot) / 1_000_000;
}

/**
 * Price a parimutuel stake actually pays: the bought side's share of the pot
 * after the stake is added. Final odds still move with later buys.
 */
export function parimutuelFillPrice(
  yesPool: bigint,
  noPool: bigint,
  side: "yes" | "no",
  stake: bigint,
): number {
  const yes = side === "yes" ? yesPool + stake : yesPool;
  const no = side === "no" ? noPool + stake : noPool;
  const price = poolPrice(yes, no);
  return side === "yes" ? price : 1 - price;
}

function marketIds(config: Config): { contractId: ContractId; marketId: number } {
  if (!config.marketContractId || !config.marketId) {
    throw new Error("MARKET_CONTRACT_ID and MARKET_ID are empty. Run npm run deploy-market first.");
  }
  const marketId = Number(config.marketId);
  if (!Number.isInteger(marketId) || marketId <= 0) throw new Error(`MARKET_ID ${config.marketId} is not valid`);
  return { contractId: ContractId.fromString(config.marketContractId), marketId };
}

function big(value: { toString(): string }): bigint {
  return BigInt(value.toString());
}

async function queryMarket(client: Client, contractId: ContractId, marketId: number): Promise<MarketState> {
  const result = await new ContractCallQuery()
    .setContractId(contractId)
    .setGas(120_000)
    .setFunction("getMarket", new ContractFunctionParameters().addUint256(marketId))
    .execute(client);
  // getMarket returns (question, rules, closeTime, outcome, yesPool, noPool, yesPrice).
  const outcome = OUTCOMES[result.getUint8(3)];
  if (!outcome) throw new Error(`Unknown market outcome ${result.getUint8(3)}`);
  const yesPool = big(result.getUint256(4));
  const noPool = big(result.getUint256(5));
  return {
    contractId: contractId.toString(),
    marketId,
    closeTime: new Date(Number(big(result.getUint64(2))) * 1000),
    outcome,
    yesPool,
    noPool,
    yesPrice: poolPrice(yesPool, noPool),
  };
}

/** getMarket(uint256) selector, from solidity/out methodIdentifiers. */
const GET_MARKET_SELECTOR = "eb44fdd3";
const MIRROR = "https://testnet.mirrornode.hedera.com";

/**
 * Read a market through the mirror node's eth_call endpoint. Free, unlike a
 * ContractCallQuery (~0.28 testnet HBAR each). The mirror lags consensus by a
 * few seconds.
 */
async function mirrorMarket(contractId: ContractId, marketId: number): Promise<MarketState> {
  const data = `0x${GET_MARKET_SELECTOR}${marketId.toString(16).padStart(64, "0")}`;
  const response = await fetch(`${MIRROR}/api/v1/contracts/call`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ to: `0x${contractId.toEvmAddress()}`, data, estimate: false, block: "latest" }),
    signal: AbortSignal.timeout(30_000),
  });
  const body = (await response.json()) as { result?: string; _status?: unknown };
  if (!response.ok || !body.result) throw new Error(`Mirror contract call ${response.status}: ${JSON.stringify(body).slice(0, 200)}`);
  const hex = body.result.slice(2);
  // Static head of (string, string, uint64, uint8, uint256, uint256, uint256): words 2-5.
  const word = (i: number) => BigInt(`0x${hex.slice(i * 64, (i + 1) * 64)}`);
  const outcome = OUTCOMES[Number(word(3))];
  if (!outcome) throw new Error(`Unknown market outcome ${word(3)}`);
  const yesPool = word(4);
  const noPool = word(5);
  return {
    contractId: contractId.toString(),
    marketId,
    closeTime: new Date(Number(word(2)) * 1000),
    outcome,
    yesPool,
    noPool,
    yesPrice: poolPrice(yesPool, noPool),
  };
}

export async function readMarket(config: Config = loadConfig()): Promise<MarketState> {
  const { contractId, marketId } = marketIds(config);
  return mirrorMarket(contractId, marketId);
}

/**
 * Buy one side of the parimutuel with HBAR from the operator account.
 * Waits for the receipt and the record. Throws unless the status is SUCCESS.
 */
export async function executeTrade(
  venue: TradeVenue,
  order: TradeOrder,
  /** Trade from this account instead of the operator (game agents). */
  as?: { accountId: string; privateKey: string },
  /** Market id inside the contract; defaults to MARKET_ID. */
  marketIdOverride?: number,
): Promise<TradeFill> {
  if (venue !== "parimutuel") throw new Error(`Trade venue ${venue} is not supported`);
  if (order.stakeTinybars <= 0n) throw new Error("Stake must be positive");
  const config = loadConfig();
  const { contractId, marketId } = marketIds(
    marketIdOverride === undefined ? config : { ...config, marketId: String(marketIdOverride) },
  );
  const client = hederaClient(
    as ? { ...config, hederaAccountId: as.accountId, hederaPrivateKey: as.privateKey } : config,
  );
  try {
    const before = await mirrorMarket(contractId, marketId);
    if (before.outcome !== "unresolved") throw new Error(`Market ${marketId} is already ${before.outcome}`);
    if (before.closeTime.getTime() <= Date.now()) throw new Error(`Market ${marketId} is closed`);

    const response = await new ContractExecuteTransaction()
      .setContractId(contractId)
      .setGas(150_000)
      .setPayableAmount(Hbar.fromTinybars(order.stakeTinybars.toString()))
      .setFunction(
        "buy",
        new ContractFunctionParameters().addUint256(marketId).addBool(order.side === "yes"),
      )
      .execute(client);
    const receipt = await response.getReceipt(client);
    const status = receipt.status.toString();
    if (status !== "SUCCESS") throw new Error(`buy status ${status}`);
    // The buy has settled. A failed record fetch must not turn it into a "failed" trade.
    const record = await response.getRecord(client).catch(() => undefined);

    return {
      venue,
      contractId: contractId.toString(),
      marketId,
      transactionId: response.transactionId.toString(),
      consensusTimestamp: record?.consensusTimestamp.toString() ?? "unavailable",
      side: order.side,
      stakeTinybars: order.stakeTinybars,
      fillPrice: parimutuelFillPrice(before.yesPool, before.noPool, order.side, order.stakeTinybars),
      yesPriceAfter: poolPrice(
        order.side === "yes" ? before.yesPool + order.stakeTinybars : before.yesPool,
        order.side === "no" ? before.noPool + order.stakeTinybars : before.noPool,
      ),
    };
  } finally {
    client.close();
  }
}

/** Owner-only. Used by the market scripts, not by the agent. */
export async function callMarket(
  client: Client,
  contractId: ContractId,
  fn: string,
  params: ContractFunctionParameters,
  payableTinybars?: bigint,
): Promise<{ transactionId: string; uint256Result: bigint }> {
  let tx = new ContractExecuteTransaction().setContractId(contractId).setGas(1_500_000).setFunction(fn, params);
  if (payableTinybars !== undefined) tx = tx.setPayableAmount(Hbar.fromTinybars(payableTinybars.toString()));
  const response = await tx.execute(client);
  const receipt = await response.getReceipt(client);
  const status = receipt.status.toString();
  if (status !== "SUCCESS") throw new Error(`${fn} status ${status}`);
  const record = await response.getRecord(client);
  const result = record.contractFunctionResult;
  const uint256Result = result && result.bytes.length >= 32 ? big(result.getUint256(0)) : 0n;
  return { transactionId: response.transactionId.toString(), uint256Result };
}

export { queryMarket };
