import { NotImplemented } from "../errors.js";

/** HCS-14 agent identity. Registration is a stub until the topic and account exist. */
export async function registerAgentIdentity(): Promise<{ accountId: string }> {
  throw new NotImplemented("hedera/identity");
}
