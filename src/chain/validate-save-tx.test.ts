// Runs the Save allowlist against real captured Jupiter deposit transactions, then against
// tampered copies of them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AddressLookupTableAccount, PublicKey, SystemProgram, TransactionInstruction, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import { checkSaveTransaction, type SaveExpectation } from "./validate-save-tx.js";
import { readCapToken, signCapToken } from "./cap-token.js";

function load(kind: "sol" | "token") {
  const f = JSON.parse(readFileSync(`src/chain/fixtures/save-${kind}.json`, "utf8"));
  const tables = f.lookups.map(
    (l: any) =>
      new AddressLookupTableAccount({
        key: new PublicKey(l.table),
        state: { deactivationSlot: 2n ** 64n - 1n, lastExtendedSlot: 0, lastExtendedSlotStartIndex: 0, addresses: l.addresses.map((a: string) => new PublicKey(a)) },
      })
  );
  const tx = VersionedTransaction.deserialize(Buffer.from(f.txBase64, "base64"));
  const exp: SaveExpectation = { position: f.position, owner: f.owner, collateralMint: f.collateralMint, rawAmount: BigInt(f.rawAmount) };
  return { tx, tables, exp };
}

const check = (tx: VersionedTransaction, tables: AddressLookupTableAccount[], exp: SaveExpectation) =>
  checkSaveTransaction(tx, tx.message.getAccountKeys({ addressLookupTableAccounts: tables }), exp);

/** Rebuilds the real transaction with its instructions edited. */
function tamper(kind: "sol" | "token", edit: (ixs: TransactionInstruction[], owner: PublicKey) => void) {
  const { tx, tables, exp } = load(kind);
  const message = TransactionMessage.decompile(tx.message, { addressLookupTableAccounts: tables });
  edit(message.instructions, new PublicKey(exp.owner));
  return { tx: new VersionedTransaction(message.compileToV0Message(tables)), tables, exp };
}

for (const kind of ["sol", "token"] as const) {
  test(`accepts a real ${kind}-collateral deposit`, () => {
    const { tx, tables, exp } = load(kind);
    assert.equal(check(tx, tables, exp).ownerPubkey, exp.owner);
  });

  test(`${kind}: refuses a different amount than requested`, () => {
    const { tx, tables, exp } = load(kind);
    assert.throws(() => check(tx, tables, { ...exp, rawAmount: exp.rawAmount - 1n }), /amount you asked for/);
  });

  test(`${kind}: refuses an added transfer of the owner's SOL`, () => {
    const t = tamper(kind, (ixs, owner) => ixs.push(SystemProgram.transfer({ fromPubkey: owner, toPubkey: PublicKey.unique(), lamports: 1 })));
    assert.throws(() => check(t.tx, t.tables, t.exp), /Refusing/);
  });

  test(`${kind}: refuses an instruction for an unrecognised program`, () => {
    const t = tamper(kind, (ixs, owner) => ixs.push(new TransactionInstruction({ programId: PublicKey.unique(), keys: [{ pubkey: owner, isSigner: true, isWritable: true }], data: Buffer.alloc(0) })));
    assert.throws(() => check(t.tx, t.tables, t.exp), /unrecognised program/);
  });

  test(`${kind}: refuses a different position`, () => {
    const { tx, tables, exp } = load(kind);
    assert.throws(() => check(tx, tables, { ...exp, position: PublicKey.unique().toBase58() }), /wrong position/);
  });
}

test("sol: refuses redirecting the SOL wrap to someone else", () => {
  const t = tamper("sol", (ixs, owner) => {
    const i = ixs.findIndex((x) => x.programId.equals(SystemProgram.programId));
    ixs[i] = SystemProgram.transfer({ fromPubkey: owner, toPubkey: PublicKey.unique(), lamports: load("sol").exp.rawAmount });
  });
  assert.throws(() => check(t.tx, t.tables, t.exp), /unexpected system instruction/);
});

test("cap token: valid only for its own position and secret", () => {
  const token = signCapToken(7, "positionA", "secret");
  assert.equal(readCapToken(token, "positionA", "secret"), "7");
  assert.equal(readCapToken(token, "positionB", "secret"), null);
  assert.equal(readCapToken(token, "positionA", "other"), null);
  assert.equal(readCapToken(token.replace(/^7/, "8"), "positionA", "secret"), null);
});
