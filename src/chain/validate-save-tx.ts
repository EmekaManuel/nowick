// The safety-critical check in Save (PLAN.md): "the server refuses any instruction other than
// adding collateral to a position owned by the requesting wallet." Jupiter's response is not
// trusted: every instruction must match an allowlist built from real captured deposit
// transactions (src/chain/fixtures), and anything unrecognised is refused.
import { ComputeBudgetProgram, Connection, Ed25519Program, MessageAccountKeys, PublicKey, SystemProgram, VersionedTransaction } from "@solana/web3.js";
import { BorshInstructionCoder } from "@coral-xyz/anchor";
import { loadIdl } from "./idl.js";

const PERPS = "PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu";
const DOVES = "DoVEsk76QybCEHQGzkvYPWLQu9gzNoZZZt3TPiL597e"; // Jupiter's oracle update program
const TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const ATA = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
const WSOL = "So11111111111111111111111111111111111111112";
const MAX_PRIORITY_FEE_LAMPORTS = 5_000_000n; // 0.005 SOL; real quotes are a few thousand lamports
const MAX_COMPUTE_UNITS = 1_400_000n;

export interface SaveExpectation {
  position: string;
  owner: string;
  collateralMint: string;
  /** Exact deposit in the collateral token's base units. */
  rawAmount: bigint;
}

export interface ValidatedSaveTx {
  signerIndex: number;
  ownerPubkey: string;
}

function refuse(reason: string): never {
  throw new Error(`Refusing this transaction: ${reason}`);
}

export function associatedTokenAddress(owner: string, mint: string): string {
  return PublicKey.findProgramAddressSync(
    [new PublicKey(owner).toBuffer(), new PublicKey(TOKEN).toBuffer(), new PublicKey(mint).toBuffer()],
    new PublicKey(ATA)
  )[0].toBase58();
}

/** Pure check. `keys` must include the accounts loaded from address lookup tables. */
export function checkSaveTransaction(tx: VersionedTransaction, keys: MessageAccountKeys, exp: SaveExpectation): ValidatedSaveTx {
  const idl = loadIdl();
  const ixCoder = new BorshInstructionCoder(idl);
  const msg = tx.message;
  const funding = associatedTokenAddress(exp.owner, exp.collateralMint);
  const isSol = exp.collateralMint === WSOL;

  const ownerKeyIndex = msg.staticAccountKeys.findIndex((k) => k.toBase58() === exp.owner);
  if (ownerKeyIndex < 0 || ownerKeyIndex >= msg.header.numRequiredSignatures) refuse("the position owner is not a required signer");

  let perps = 0;
  let wraps = 0;
  let units = MAX_COMPUTE_UNITS;
  let microLamportsPerUnit = 0n;
  const seen = new Set<string>();
  const once = (name: string) => {
    if (seen.has(name)) refuse(`more than one ${name} instruction`);
    seen.add(name);
  };

  for (const ix of msg.compiledInstructions) {
    const program = keys.get(ix.programIdIndex)?.toBase58();
    const accounts = ix.accountKeyIndexes.map((i) => keys.get(i)?.toBase58() ?? refuse("an account could not be resolved"));
    const data = Buffer.from(ix.data);
    const is = (...expected: string[]) => accounts.length === expected.length && expected.every((a, i) => accounts[i] === a);

    if (program === ComputeBudgetProgram.programId.toBase58()) {
      if (data[0] === 2 && data.length === 5) {
        once("compute unit limit");
        units = BigInt(data.readUInt32LE(1));
      } else if (data[0] === 3 && data.length === 9) {
        once("compute unit price");
        microLamportsPerUnit = data.readBigUInt64LE(1);
      } else refuse("unexpected compute budget instruction");
    } else if (program === Ed25519Program.programId.toBase58()) {
      if (accounts.length !== 0) refuse("signature check instruction with accounts");
    } else if (program === DOVES) {
      // Without the owner or their token account in its account list, it cannot use either.
      if (accounts.includes(exp.owner) || accounts.includes(funding)) refuse("oracle instruction touches your accounts");
    } else if (program === ATA) {
      once("token account creation");
      const [payer, account, wallet, mint] = accounts;
      if (!isSol || data.length !== 1 || data[0] !== 1 || payer !== exp.owner || account !== funding || wallet !== exp.owner || mint !== WSOL) {
        refuse("unexpected token account creation");
      }
    } else if (program === SystemProgram.programId.toBase58()) {
      once("SOL transfer");
      if (!isSol || data.length !== 12 || data.readUInt32LE(0) !== 2 || !is(exp.owner, funding)) refuse("unexpected system instruction");
      if (data.readBigUInt64LE(4) !== exp.rawAmount) refuse("the SOL transfer does not match the amount you asked for");
      wraps++;
    } else if (program === TOKEN) {
      if (isSol && data.length === 1 && data[0] === 17 && is(funding)) once("sync native");
      else if (isSol && data.length === 1 && data[0] === 9 && is(funding, exp.owner, exp.owner)) once("close wrapped SOL account");
      else refuse("unexpected token instruction");
    } else if (program === PERPS) {
      perps++;
      const decoded = ixCoder.decode(data);
      if (decoded?.name !== "instantIncreasePosition") refuse(`expected instantIncreasePosition, got ${decoded?.name ?? "an undecodable instruction"}`);
      const params: any = (decoded.data as any).params;
      if (!params.sizeUsdDelta.isZero()) refuse("it would change your position size");
      if (!params.collateralTokenDelta || BigInt(params.collateralTokenDelta.toString()) !== exp.rawAmount) {
        refuse("the deposit does not match the amount you asked for");
      }
      const def = idl.instructions.find((i: any) => i.name === "instantIncreasePosition");
      const account = (name: string) => accounts[def.accounts.findIndex((a: any) => a.name === name)];
      if (account("owner") !== exp.owner) refuse("wrong owner account");
      if (account("position") !== exp.position) refuse("wrong position");
      if (account("fundingAccount") !== funding) refuse("collateral is not taken from your own token account");
    } else {
      refuse(`unrecognised program ${program}`);
    }
  }

  if (perps !== 1) refuse(`expected exactly one Perps instruction, found ${perps}`);
  if (isSol && wraps !== 1) refuse("expected exactly one SOL transfer");
  if ((units * microLamportsPerUnit) / 1_000_000n > MAX_PRIORITY_FEE_LAMPORTS) refuse("the priority fee is too high");

  return { signerIndex: ownerKeyIndex, ownerPubkey: exp.owner };
}

export async function validateSaveTransaction(connection: Connection, txBase64: string, exp: SaveExpectation): Promise<ValidatedSaveTx> {
  const tx = VersionedTransaction.deserialize(Buffer.from(txBase64, "base64"));
  const tables = await Promise.all(
    tx.message.addressTableLookups.map(async (l) => (await connection.getAddressLookupTable(l.accountKey)).value ?? refuse("an address lookup table is missing"))
  );
  return checkSaveTransaction(tx, tx.message.getAccountKeys({ addressLookupTableAccounts: tables }), exp);
}

/** Independent simulation (sigVerify disabled, nothing broadcasts): would it succeed right now? */
export async function simulateSaveTransaction(connection: Connection, txBase64: string): Promise<{ ok: boolean; error?: string; logs: string[] }> {
  const tx = VersionedTransaction.deserialize(Buffer.from(txBase64, "base64"));
  const result = await connection.simulateTransaction(tx, { sigVerify: false, replaceRecentBlockhash: true });
  return { ok: result.value.err == null, error: result.value.err ? JSON.stringify(result.value.err) : undefined, logs: result.value.logs ?? [] };
}
