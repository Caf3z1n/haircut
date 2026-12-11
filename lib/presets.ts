// Demo wallets. All are public mainnet addresses; holdings change over time.
//
// toly.sol: the owner of the Solana Name Service domain toly.sol, resolved on-chain (name account
// derived from the SNS program, read with getAccountInfo) on 2026-12-11. The name is the one
// publicly used by Solana co-founder Anatoly Yakovenko. Most of its long-tail tokens are
// unsolicited airdrops, not purchases: the point is what that paper value is worth.
//
// The other two were found on 2026-12-11 among recent large buyers in long-tail pools
// (CoinGecko pool trades). They are arbitrary addresses, not known entities; the labels describe
// the mix of holdings, not the owner.
export const PRESETS: { label: string; address: string; source: string }[] = [
  {
    label: "toly.sol",
    address: "86xCnPeV69n6t3DnyGvkKobf9FdN2H9oiVDdaMpo2MMY",
    source: "Owner of toly.sol (Solana Name Service, resolved on-chain), the name used by Solana co-founder Anatoly Yakovenko. Most long-tail tokens here are unsolicited airdrops.",
  },
  {
    label: "Large illiquid bags",
    address: "EFAmoHKE5YekcoJHtLBenfGjcRQeG18T1ngBUxGwBsie",
    source: "Anonymous wallet found among recent large buyers in long-tail pools (CoinGecko pool trades).",
  },
  {
    label: "Mixed long tail",
    address: "HUg1XNBfdJbFDLEaMBmc2VWf6SCrBkFe11E83ktXXz3f",
    source: "Anonymous wallet found among recent large buyers in long-tail pools (CoinGecko pool trades).",
  },
];
