"use client";

import Link from "next/link";
import { Logo } from "./Logo";
import { useActionModal } from "./ActionModals";

export function NavBar() {
  const { openModal } = useActionModal();

  return (
    <nav className="nav">
      <div className="nav-inner">
        <div className="nav-left">
          <Link href="/" className="brand">
            <Logo />
          </Link>
          <div className="nav-links">
            <button type="button" className="nav-link-btn" onClick={() => openModal("replay")}>
              Replay
            </button>
            <button type="button" className="nav-link-btn" onClick={() => openModal("watch")}>
              Watch
            </button>
            <Link href="/#how">How it works</Link>
          </div>
        </div>
        <a className="btn" href="https://t.me/NowickSolanaBot" target="_blank" rel="noreferrer">
          Telegram alerts
        </a>
      </div>
    </nav>
  );
}
