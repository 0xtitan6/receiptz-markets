import { AccountId, Client, Hbar, PrivateKey } from "@hiero-ledger/sdk";
import { loadConfig, type Config } from "../config.js";

export function operatorKey(raw: string): PrivateKey {
  const key = raw.trim();
  if (key.startsWith("302")) return PrivateKey.fromStringDer(key);
  const hex = key.startsWith("0x") || key.startsWith("0X") ? key.slice(2) : key;
  if (/^[0-9a-fA-F]{64}$/.test(hex)) return PrivateKey.fromStringECDSA(hex);
  return PrivateKey.fromString(key);
}

export function hederaClient(config: Config = loadConfig()): Client {
  if (!config.hederaAccountId || !config.hederaPrivateKey) {
    throw new Error("HEDERA_ACCOUNT_ID and HEDERA_PRIVATE_KEY are required");
  }
  const client = Client.forTestnet();
  client.setOperator(AccountId.fromString(config.hederaAccountId), operatorKey(config.hederaPrivateKey));
  // Testnet caps. The SDK defaults are too low for contract create and execute.
  client.setDefaultMaxTransactionFee(new Hbar(20));
  client.setDefaultMaxQueryPayment(new Hbar(2));
  return client;
}
