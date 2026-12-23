# ZecFuel Vault | HackQuest BNB Privacy Hackathon Submission

**Track:** Shielded Labs x NoirWallet ($10,000)
**Builder:** Terrakin (`@Terrakin99` GitHub, `@Terrakin9` X)
**GitHub Repo:** https://github.com/Terrakin99/zecfuel-vault
**Live App:** https://zecfuel-vault.pages.dev
**Demo Video (YouTube):** https://youtu.be/JfzUQZySAvw
**HackQuest Project:** https://www.hackquest.io/projects/ZecFuel-Vault
**X Announcement:** https://x.com/Terrakin9/status/2134957699716776074

## Tagline
Fund a zero-history BNB Smart Chain wallet with `tBNB` gas or open a ZEC-backed `zUSD` credit line directly from shielded ZEC (NU8 testnet TAZ) via Noir Wallet v2.3.0.

## What It Solves
Funding a new EVM wallet from a centralized exchange links your on-chain activity to KYC withdrawal logs. Bridging transparent ZEC leaks your `t1` address and note history. ZecFuel Vault uses Noir Wallet v2.3.0 (`fundingSource: 'shielded'` + `signingMode: 'derived'`) and a 2-of-3 EIP-712 watchtower quorum to settle shielded NU8 TAZ deposits into:
1. **Mode 0 (Zero-History Gas Refuel):** Drips `tBNB` directly to a brand-new `0x` address starting at `txCount: 0`.
2. **Mode 1 (ZEC-Backed `zUSD` Credit Line):** Mints `zUSD` at 60% LTV against locked ZEC collateral, tracks health factor on-chain, and burns `zUSD` on `repayCredit` with a `CollateralReleaseRequested` receipt.

## Verified Live Proof (Zcash NU8 Testnet -> BSC Testnet Chain ID 97)
- **ZecFuelCreditVault Contract:** `0xdF776Ba54702C630a0D5Ef2d243Bf7D2C449d9c6`
- **ZecUSD (`zUSD`) Token:** `0x989a630F70a91636e8c6FA7D53ef47bAC8fD18FF`
- **Zcash NU8 Testnet Txid (0.125 TAZ Valar Faucet):** `454e1ca986611084b1d75ac91d7a0a209d9d4b0146d5955c9e05a744434bf8f0`
- **BSC Testnet Gas Refuel Settlement Tx:** `0x2ad7bbad5515436da63bbaf9ac612eaeb76535137b4f492d09b07ce1b5a46db8`
- **Zero-History Recipient (`txCount: 0` -> `0.005 tBNB`):** `0xcdABbdC8f981B04F5cd8ff0D0AE23f6E8d1E5267`

Verify independently with the Judge CLI:
```bash
node scripts/verify-receipt.mjs 454e1ca986611084b1d75ac91d7a0a209d9d4b0146d5955c9e05a744434bf8f0 0x2ad7bbad5515436da63bbaf9ac612eaeb76535137b4f492d09b07ce1b5a46db8 --vault 0xdF776Ba54702C630a0D5Ef2d243Bf7D2C449d9c6
```

## X Thread Draft (@Terrakin9)

1/5 Built ZecFuel Vault for the BNB Privacy Hackathon (Shielded Labs x NoirWallet track).

Send shielded ZEC (NU8 testnet TAZ) via Noir Wallet v2.3.0 to fund a brand-new, zero-history BNB Smart Chain wallet with tBNB gas or open a ZEC-backed zUSD credit line.

Live app: https://zecfuel-vault.pages.dev

2/5 Why it matters: funding a fresh 0x wallet from a CEX links it to KYC withdrawal logs. ZecFuel uses Noir Wallet's `fundingSource: 'shielded'` and `signingMode: 'derived'` so your primary `t1` address never touches the public ledger.

3/5 On BNB Smart Chain Testnet (Chain ID 97), `ZecFuelCreditVault.sol` enforces a 2-of-3 EIP-712 watchtower quorum, immutable `settledNullifiers` + `settledZcashTxids` replay protection, and per-epoch gas/mint caps.

4/5 Verified live on-chain:
- NU8 txid: `454e1ca986611084b1d75ac91d7a0a209d9d4b0146d5955c9e05a744434bf8f0`
- BSC Testnet tx: `0x2ad7bbad5515436da63bbaf9ac612eaeb76535137b4f492d09b07ce1b5a46db8`
- Fresh recipient (`txCount: 0`) received `0.005 tBNB`

5/5 Judges can verify in 1 click on the Live Proof Inspector tab or via CLI:
`node scripts/verify-receipt.mjs 454e1ca986611084b1d75ac91d7a0a209d9d4b0146d5955c9e05a744434bf8f0 0x2ad7bbad5515436da63bbaf9ac612eaeb76535137b4f492d09b07ce1b5a46db8 --vault 0xdF776Ba54702C630a0D5Ef2d243Bf7D2C449d9c6`
