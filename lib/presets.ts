// Public mainnet wallets that hold a mix of liquid and illiquid tokens. They were found on
// 2026-12-11 among recent large buyers in long-tail pools (CoinGecko pool trades) and checked
// to hold several priced tokens. They are arbitrary public addresses, not known entities, and
// their holdings change over time; labels describe the mix, not the owner.
export const PRESETS: { label: string; address: string }[] = [
  { label: "Large illiquid bags", address: "EFAmoHKE5YekcoJHtLBenfGjcRQeG18T1ngBUxGwBsie" },
  { label: "Mixed long tail", address: "HUg1XNBfdJbFDLEaMBmc2VWf6SCrBkFe11E83ktXXz3f" },
  { label: "Concentrated microcaps", address: "GV6yEra2akAeKCA2VUJqG5WYeqeUzPJQPhSVEvQUAjRF" },
];
