// Attribution per https://brand.coingecko.com/resources/attribution-guide (on-chain data via GeckoTerminal):
// text options "On-chain data provided by GeckoTerminal" and "Powered by CoinGecko API", linked,
// placed next to the data. The official logo files ship only as a brand-kit zip, which is not bundled here.
export const GT_URL = "https://www.geckoterminal.com?utm_source=haircut&utm_medium=referral";
export const CG_API_URL = "https://www.coingecko.com/en/api/?utm_source=haircut&utm_medium=referral";

export function Attribution({ jupiter = true }: { jupiter?: boolean }) {
  return (
    <div className="attrib">
      <span>
        On-chain data provided by{" "}
        <a href={GT_URL} target="_blank" rel="noreferrer">GeckoTerminal</a>
      </span>
      <span>
        Powered by{" "}
        <a href={CG_API_URL} target="_blank" rel="noreferrer">CoinGecko API</a>
      </span>
      {jupiter && <span>Executable quotes: Jupiter (read-only)</span>}
    </div>
  );
}
