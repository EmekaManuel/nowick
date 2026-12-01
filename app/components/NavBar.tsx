import Link from "next/link";
import { Logo } from "./Logo";

export function NavBar() {
  return (
    <nav className="nav">
      <div className="nav-inner">
        <Link href="/" className="brand">
          <Logo />
        </Link>
        <div className="nav-links">
          <Link href="/#replay">Replay</Link>
          <Link href="/#watch">Watch</Link>
          <a href="https://t.me/NowickSolanaBot" target="_blank" rel="noreferrer">
            Telegram bot
          </a>
        </div>
      </div>
    </nav>
  );
}
