import { notFound } from "next/navigation";
import { WalletDebug } from "./WalletDebug";

export const dynamic = "force-dynamic";

export default function DevWalletPage() {
  if (process.env.NEXT_PUBLIC_DEV_PAGES !== "1") {
    notFound();
  }
  return <WalletDebug />;
}
