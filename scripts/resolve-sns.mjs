// Resolve .sol names to their owners with read-only RPC (SNS name account derivation).
// Usage: node scripts/resolve-sns.mjs toly   (used to source the toly.sol demo wallet)
import { PublicKey, Connection } from "@solana/web3.js";
import { createHash } from "node:crypto";
const SNS = new PublicKey("namesLPneVptA9Z5rqUDD9tMTWEJwofgaYwp8cawRkX");
const ROOT = new PublicKey("58PwtjSDuFHuUkYjH9BYnnQKHfwo9reZhC2zMJv9JPkx");
const conn = new Connection(process.env.SOLANA_RPC_URL ?? "https://api.mainnet-beta.solana.com");
for (const name of process.argv.slice(2)) {
  const hashed = createHash("sha256").update("SPL Name Service" + name).digest();
  const [acc] = PublicKey.findProgramAddressSync([hashed, Buffer.alloc(32), ROOT.toBuffer()], SNS);
  const info = await conn.getAccountInfo(acc);
  console.log(name + ".sol", info ? new PublicKey(info.data.subarray(32, 64)).toBase58() : "not found");
}
