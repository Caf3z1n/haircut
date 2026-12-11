// Demo wallets. All are public mainnet addresses; holdings change over time.
//
// toly.sol: the owner of the Solana Name Service domain toly.sol, resolved on-chain (name account
// derived from the SNS program, read with getAccountInfo) on 2026-12-11. The name is the one
// publicly used by Solana co-founder Anatoly Yakovenko. Its balance is mostly
// unsolicited airdropped tokens.
//
// The other two were found on 2026-12-11 among recent large buyers in long-tail pools
// (CoinGecko pool trades). They are arbitrary addresses, not known entities; the labels describe
// the mix of holdings, not the owner.
export const PRESETS: { label: string; address: string; source: string }[] = [
  {
    label: "toly.sol",
    address: "86xCnPeV69n6t3DnyGvkKobf9FdN2H9oiVDdaMpo2MMY",
    source: "Well-known public wallet: owner of the Solana Name Service name toly.sol (resolved on-chain), publicly associated with Solana co-founder Anatoly Yakovenko. Its balance is mostly unsolicited airdropped tokens.",
  },
  {
    label: "Large illiquid positions",
    address: "EFAmoHKE5YekcoJHtLBenfGjcRQeG18T1ngBUxGwBsie",
    source: "Anonymous wallet found among recent large buyers in long-tail pools (CoinGecko pool trades).",
  },
  {
    label: "Mixed long tail",
    address: "HUg1XNBfdJbFDLEaMBmc2VWf6SCrBkFe11E83ktXXz3f",
    source: "Anonymous wallet found among recent large buyers in long-tail pools (CoinGecko pool trades).",
  },
];
