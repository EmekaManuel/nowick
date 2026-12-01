import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import type { BorshEventCoder } from "@coral-xyz/anchor";

const IDL_PATH = "src/idl/perpetuals-onchain.json";

/**
 * Anchor's `emit_cpi!` self-CPI mechanism (used for events routed through the event-authority
 * PDA, per PLAN.md/get-perpetuals-events.ts) prefixes the instruction data with this fixed
 * 8-byte tag — identical for every program and every event — before the event's own
 * discriminator and borsh payload. Confirmed empirically: stripping it is what let a real
 * decoded instruction resolve to `InstantDecreasePositionEvent` instead of `null`. Anchor source:
 * the constant is sha256("event")[0:8], reused across all anchor programs.
 */
const ANCHOR_SELF_CPI_EVENT_TAG = Buffer.from([0xe4, 0x45, 0xa5, 0x2e, 0x51, 0xcb, 0x9a, 0x1d]);

/** Decode a self-CPI event instruction's raw (non-base64) bytes, stripping the fixed tag. */
export function decodeSelfCpiEvent(eventCoder: BorshEventCoder, rawIxData: Buffer): ReturnType<BorshEventCoder["decode"]> {
  if (rawIxData.length < 16 || !rawIxData.subarray(0, 8).equals(ANCHOR_SELF_CPI_EVENT_TAG)) return null;
  return eventCoder.decode(rawIxData.subarray(8).toString("base64"));
}

/**
 * Recursively converts BN/PublicKey instances to decimal/base58 strings. Needed because
 * `JSON.stringify`'s replacer callback receives the result of `value.toJSON()` when one is
 * defined — bn.js's `toJSON()` returns a *hex* string, which runs before any custom replacer
 * ever sees the real BN — so `JSON.stringify(x, (_k, v) => v.toString())` silently stores hex,
 * not decimal. Converting beforehand, like this, is the only way to get decimal out.
 */
export function jsonSafe(value: unknown): unknown {
  if (value == null) return value;
  if (typeof value === "bigint") return value.toString();
  if (Array.isArray(value)) return value.map(jsonSafe);
  if (typeof value === "object") {
    const ctorName = (value as any).constructor?.name;
    if (ctorName === "BN" || ctorName === "PublicKey") return (value as any).toString();
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = jsonSafe(v);
    return out;
  }
  return value;
}

/**
 * The on-chain Perps IDL predates Anchor's 0.30 IDL spec change, so @coral-xyz/anchor@0.30's
 * coders reject it as-is:
 *  - type names use the old spelling ("publicKey" instead of "pubkey")
 *  - `defined` types use the old shorthand (`{defined: "Foo"}` instead of `{defined: {name: "Foo"}}`)
 *  - accounts/events/instructions carry no precomputed `discriminator`; 0.30 no longer
 *    computes it at runtime, it must already be in the IDL
 *  - account and event struct layouts must live in `idl.types` (looked up by name), not inline
 *    on the account/event entry, as they do in this legacy IDL
 * This function converts the fetched IDL into the shape anchor 0.30 expects. It is a format
 * shim only — it does not guess at any field, discriminator or formula; the discriminator bytes
 * are Anchor's own well-known sighash (sha256("<namespace>:<name>")[0:8]), which is self-checking:
 * a wrong guess here throws "Invalid account discriminator" or simply fails to decode, rather
 * than silently producing wrong data.
 */
export function loadIdl(): any {
  const idl = JSON.parse(readFileSync(IDL_PATH, "utf8"));

  idl.types = idl.types ?? [];
  const types: any[] = idl.types;
  const typeNames = new Set(types.map((t: any) => t.name));

  for (const t of types) convertTypeDefInPlace(t);

  for (const acc of idl.accounts ?? []) {
    if (!typeNames.has(acc.name)) {
      const def = { name: acc.name, type: acc.type };
      convertTypeDefInPlace(def);
      types.push(def);
      typeNames.add(acc.name);
    }
    acc.discriminator = acc.discriminator ?? Array.from(sighash("account", acc.name));
  }

  for (const ev of idl.events ?? []) {
    if (!typeNames.has(ev.name)) {
      const def = { name: ev.name, type: { kind: "struct", fields: ev.fields } };
      convertTypeDefInPlace(def);
      types.push(def);
      typeNames.add(ev.name);
    }
    ev.discriminator = ev.discriminator ?? Array.from(sighash("event", ev.name));
  }

  for (const ix of idl.instructions ?? []) {
    ix.args = convertFields(ix.args) ?? ix.args;
    ix.discriminator = ix.discriminator ?? Array.from(sighash("global", camelToSnake(ix.name)));
  }

  return idl;
}

function sighash(namespace: string, name: string): Buffer {
  return createHash("sha256").update(`${namespace}:${name}`).digest().subarray(0, 8);
}

function camelToSnake(name: string): string {
  return name.replace(/([A-Z])/g, "_$1").toLowerCase();
}

function convertType(node: any): any {
  if (typeof node === "string") return node === "publicKey" ? "pubkey" : node;
  if (Array.isArray(node)) return [convertType(node[0]), node[1]];
  if (node && typeof node === "object") {
    if ("option" in node) return { option: convertType(node.option) };
    if ("vec" in node) return { vec: convertType(node.vec) };
    if ("array" in node) return { array: [convertType(node.array[0]), node.array[1]] };
    if ("defined" in node) {
      const d = node.defined;
      return { defined: typeof d === "string" ? { name: d } : d };
    }
  }
  return node;
}

function convertFields(fields: any[] | undefined): any[] | undefined {
  if (!fields) return fields;
  return fields.map((f: any) => (f && typeof f === "object" && "type" in f ? { ...f, type: convertType(f.type) } : f));
}

function convertTypeDefInPlace(def: any): void {
  const t = def.type;
  if (!t) return;
  if (t.kind === "struct") {
    t.fields = convertFields(t.fields);
  } else if (t.kind === "enum") {
    for (const v of t.variants ?? []) {
      if (v.fields) v.fields = convertFields(v.fields);
    }
  }
}
