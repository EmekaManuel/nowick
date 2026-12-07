import { getSaveSummary } from "../../../src/data/save-data";
import { SaveForm } from "./SaveForm";
import { BackLink } from "../../components/PageNav";

export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{ position: string }>;
  /** An alert link carries the signed maximum (a) and the suggested amount (usd). */
  searchParams: Promise<{ a?: string; usd?: string }>;
};

export default async function SavePage({ params, searchParams }: Props) {
  const [{ position }, { a, usd }] = await Promise.all([params, searchParams]);

  let summary;
  try {
    summary = await getSaveSummary(position, a);
  } catch (err) {
    return (
      <main className="wrap save">
        <BackLink />
        <p className="eyebrow">Save</p>
        <h1 className="serif save-title">Can&apos;t open this position</h1>
        <p style={{ color: "var(--muted)" }}>{err instanceof Error ? err.message : "Something went wrong. Try again shortly."}</p>
      </main>
    );
  }

  return <SaveForm position={position} cap={a ?? null} initialUsd={Number(usd) > 0 ? Number(usd) : null} summary={summary} />;
}
