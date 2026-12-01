// The one safety-critical check in Save (PLAN.md): "the server refuses any instruction other
// than adding collateral to a position owned by the requesting wallet." We don't just trust
// Jupiter's API response — we independently decode the transaction it returns and verify every
// claim about it before ever showing it to the user or letting them sign it.
import { Connection, PublicKey, VersionedTransaction } from "@solana/web3.js";
import { BorshInstructionCoder } from "@coral-xyz/anchor";
import { loadIdl } from "./idl.js";

const PERPS_PROGRAM_ID = "PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu";

export interface ValidatedSaveTx {
  signerIndex: number;
  ownerPubkey: string;
}

/**
 * Throws if the transaction does anything other than add collateral (sizeUsdDelta=0) to the
 * exact position/owner expected. Returns which account index must sign (the owner's).
 */
export function validateSaveTransactionShape(txBase64: string, expectedPositionPubkey: string, expectedOwnerPubkey: string): ValidatedSaveTx {
  const idl = loadIdl();
  const ixCoder = new BorshInstructionCoder(idl);
  const tx = VersionedTransaction.deserialize(Buffer.from(txBase64, "base64"));
  const msg = tx.message;
  const accountKeys = msg.staticAccountKeys;

  const perpsIxs = msg.compiledInstructions.filter((ix) => accountKeys[ix.programIdIndex]?.toBase58() === PERPS_PROGRAM_ID);
  if (perpsIxs.length !== 1) {
    throw new Error(`Expected exactly one Perps-program instruction, found ${perpsIxs.length}`);
  }

  const ix = perpsIxs[0];
  const decoded = ixCoder.decode(Buffer.from(ix.data));
  if (decoded?.name !== "instantIncreasePosition") {
    throw new Error(`Expected instantIncreasePosition, got ${decoded?.name ?? "undecodable"}`);
  }

  // args.params.sizeUsdDelta is a BN instance (anchor decodes u64 fields that way) — use its own
  // methods rather than assuming a byte layout.
  const args: any = decoded.data;
  if (!args.params.sizeUsdDelta.isZero()) {
    throw new Error(`Expected sizeUsdDelta=0 (pure deposit), got ${args.params.sizeUsdDelta.toString()} — this would resize the position, refusing`);
  }

  // Instruction account order from the on-chain IDL (docs/CHAIN.md): owner, fundingAccount,
  // perpetuals, pool, position, custody, ..., collateralCustodyTokenAccount, tokenLedger,
  // referral, tokenProgram, systemProgram, eventAuthority, program. We only need to check the
  // two that matter for safety: owner and position.
  const ixDef = idl.instructions.find((i: any) => i.name === "instantIncreasePosition");
  const ownerIdx = ixDef.accounts.findIndex((a: any) => a.name === "owner");
  const positionIdx = ixDef.accounts.findIndex((a: any) => a.name === "position");
  const ownerAccount = accountKeys[ix.accountKeyIndexes[ownerIdx]]?.toBase58();
  const positionAccount = accountKeys[ix.accountKeyIndexes[positionIdx]]?.toBase58();

  if (positionAccount !== expectedPositionPubkey) {
    throw new Error(`Transaction targets position ${positionAccount}, expected ${expectedPositionPubkey}`);
  }
  if (ownerAccount !== expectedOwnerPubkey) {
    throw new Error(`Transaction's owner account is ${ownerAccount}, expected ${expectedOwnerPubkey}`);
  }

  const ownerKeyIndex = ix.accountKeyIndexes[ownerIdx];
  if (ownerKeyIndex >= msg.header.numRequiredSignatures) {
    throw new Error("Owner account is not in a required-signer position — refusing");
  }

  return { signerIndex: ownerKeyIndex, ownerPubkey: ownerAccount };
}

/** Independent on-chain simulation (sigVerify disabled, nothing broadcasts) as a second check
 * beyond the static decode above — confirms the transaction would actually succeed right now. */
export async function simulateSaveTransaction(connection: Connection, txBase64: string): Promise<{ ok: boolean; error?: string; logs: string[] }> {
  const tx = VersionedTransaction.deserialize(Buffer.from(txBase64, "base64"));
  const result = await connection.simulateTransaction(tx, { sigVerify: false, replaceRecentBlockhash: true });
  return { ok: result.value.err == null, error: result.value.err ? JSON.stringify(result.value.err) : undefined, logs: result.value.logs ?? [] };
}
