import { WalletContext } from "./WalletContext";

export default function SaveLayout({ children }: { children: React.ReactNode }) {
  return <WalletContext>{children}</WalletContext>;
}
