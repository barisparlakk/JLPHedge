import styles from "./CoinGeckoCredit.module.css";
import { COINGECKO_HREF } from "./context";

/** CoinGecko's logo and credit line, linked to their API page. Reads on both surfaces. */
export function CoinGeckoCredit() {
  return (
    <a href={COINGECKO_HREF} target="_blank" rel="noreferrer" className={styles.credit}>
      <img src="/coingecko.png" alt="" width={24} height={24} />
      <span>
        Powered by <strong>CoinGecko</strong>
      </span>
      <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" focusable="false">
        <path d="M1 9 9 1M2.5 1H9v6.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
      </svg>
    </a>
  );
}
