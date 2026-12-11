"use client";
import { useEffect, useMemo } from "react";
import { ConnectionProvider, WalletProvider, useWallet } from "@solana/wallet-adapter-react";
import { WalletModalProvider, WalletMultiButton } from "@solana/wallet-adapter-react-ui";
import "@solana/wallet-adapter-react-ui/styles.css";

// Read-only: Haircut only reads the connected public key. It never asks the wallet to sign.
function Bridge({ onAddress }: { onAddress: (a: string) => void }) {
  const { publicKey } = useWallet();
  useEffect(() => {
    if (publicKey) onAddress(publicKey.toBase58());
  }, [publicKey, onAddress]);
  return <WalletMultiButton>Connect wallet</WalletMultiButton>;
}

export default function WalletConnect({ onAddress }: { onAddress: (a: string) => void }) {
  // Wallets that implement the Wallet Standard (Phantom, Solflare, Backpack...) are detected automatically.
  const wallets = useMemo(() => [], []);
  return (
    <ConnectionProvider endpoint="https://api.mainnet-beta.solana.com">
      <WalletProvider wallets={wallets} autoConnect={false}>
        <WalletModalProvider>
          <Bridge onAddress={onAddress} />
        </WalletModalProvider>
      </WalletProvider>
    </ConnectionProvider>
  );
}
