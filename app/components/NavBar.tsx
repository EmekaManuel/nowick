import Link from "next/link";
import { Logo } from "./Logo";

export function NavBar() {
  return (
    <nav className="nav">
      <div className="nav-inner">
        <div className="nav-left">
          <Link href="/" className="brand">
            <Logo />
          </Link>
          <div className="nav-links">
            <Link href="/#replay">Replay</Link>
            <Link href="/#watch">Watch</Link>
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
