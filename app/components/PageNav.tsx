"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionModal } from "./ActionModals";

/** Back to the previous page on this site, or to the home page when the visitor arrived from a
 * shared link (a Telegram alert, a tweet), where going back would leave No Wick. */
export function BackLink() {
  const router = useRouter();
  return (
    <Link
      href="/"
      className="back-link"
      onClick={(e) => {
        const cameFromHere = document.referrer.startsWith(window.location.origin) && window.history.length > 1;
        if (cameFromHere) {
          e.preventDefault();
          router.back();
        }
      }}
    >
      ← Back
    </Link>
  );
}

/** Where to go after reading a Replay. */
export function ReplayNextSteps() {
  const { openModal } = useActionModal();
  return (
    <div className="page-actions">
      <Link href="/#recent" className="btn btn-secondary">
        ← Recent liquidations
      </Link>
      <button type="button" className="btn btn-secondary" onClick={() => openModal("replay")}>
        Replay another
      </button>
      <button type="button" className="btn" onClick={() => openModal("watch")}>
        Watch my positions
      </button>
    </div>
  );
}
