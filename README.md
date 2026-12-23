# ZecFuel Vault

**2-of-3 EIP-712 Watchtower Quorum `ZecFuelCreditVault` + 60% LTV `zUSD` Credit Line & Zero-History `tBNB` Gas Refuel.**

ZecFuel Vault lets users send shielded ZEC (NU8 testnet TAZ) via Noir Wallet v2.3.0 (`fundingSource: 'shielded'`, `signingMode: 'derived'`) to privately fund a brand-new, zero-history (`txCount: 0`) BNB Smart Chain wallet with `tBNB` gas or open a ZEC-backed `zUSD` credit line on BSC Testnet (Chain ID 97), without CEX KYC withdrawal trails or single-party HTLC relays.

Built for the **HackQuest BNB Privacy Hackathon** (Shielded Labs x NoirWallet track).

- **Live Web App:** https://zecfuel-vault.pages.dev
- **Demo Video (YouTube):** https://youtu.be/JfzUQZySAvw
- **HackQuest Submission:** https://www.hackquest.io/projects/ZecFuel-Vault
- **X Announcement:** https://x.com/Terrakin9/status/2134957699716776074
- **Live BSC Testnet Vault (`Chain ID 97`):** `0xdF776Ba54702C630a0D5Ef2d243Bf7D2C449d9c6`

[![Watch the ZecFuel Vault Demo](https://img.youtube.com/vi/JfzUQZySAvw/hqdefault.jpg)](https://youtu.be/JfzUQZySAvw)

## What It Ships

1. **`contracts/ZecFuelCreditVault.sol` + `ZecUSD`:**
   - **Mode 0 (Zero-History Gas Refuel):** Drips `tBNB` to a fresh `0x...` address with zero prior on-chain history.
   - **Mode 1 (ZEC-Backed `zUSD` Credit Vault):** Mints `zUSD` up to 60% LTV against locked ZEC collateral, tracks live health factor, and burns `zUSD` on `repayCredit` with an on-chain `CollateralReleaseRequested` receipt.
   - **2-of-3 EIP-712 Watchtower Quorum:** Requires at least 2 distinct watchtower signatures sorted by address, with immutable `settledNullifiers[bytes32]` replay protection and per-epoch gas/mint caps.
2. **Pure-JS Solidity Toolchain (Windows-ready, zero Foundry/MSVC required):**
   - `scripts/compile-contracts.mjs` compiles with `solc` (`evmVersion: "paris"`, zero warnings).
   - `test/vault.test.mjs` runs 6 unit tests against `@ethereumjs/vm` (`node:test`).
   - `scripts/verify-receipt.mjs <zcashTxid> <bscTxHash>` independently verifies deployed contract code, `settledNullifiers`, quorum signer count, and recipient balance delta against live BSC Testnet RPC.
3. **Web Workspace (`apps/web`):**
   - Integrates `@rhea-finance/zcash-wallet-adapter@0.2.13` across `/noir-wallet`, `/aggregation`, and `/lending`.
   - Includes a built-in zero-history BSC wallet generator, 1-click Live Proof Inspector, CEX vs. ZecFuel Privacy Diff, Mainnet RHEA routing view, and Security & Threat Model tab.

## Live Testnet Deployment & Proof

- **Live Web App:** https://zecfuel-vault.pages.dev
- **BSC Testnet Vault (`Chain ID 97`):** `0xdF776Ba54702C630a0D5Ef2d243Bf7D2C449d9c6`
- **Testnet `zUSD` Token:** `0x989a630F70a91636e8c6FA7D53ef47bAC8fD18FF`
- **Zcash NU8 Txid (Mode 0 Gas Refuel):** `454e1ca986611084b1d75ac91d7a0a209d9d4b0146d5955c9e05a744434bf8f0`
- **BSC Testnet Mode 0 Settlement Tx (`GasRefueled`):** `0x2ad7bbad5515436da63bbaf9ac612eaeb76535137b4f492d09b07ce1b5a46db8`
- **Zero-History Recipient (`txCount: 0` -> `0.005 tBNB`):** `0xcdABbdC8f981B04F5cd8ff0D0AE23f6E8d1E5267`
- **Zcash NU8 Txid (Mode 1 `zUSD` Credit Line):** `380da67d371ebf9d6b218a487bfc0e0a125d0baff2f5244089226cda501e5ed5`
- **BSC Testnet Mode 1 Credit Tx (`CreditLineOpened`, `0.504 zUSD` minted):** `0x648f64c7748a5607403d3ef8c14310d5eb9218795b38fc70d45c22d6cf439231`
- **BSC Testnet Repay & Release Tx (`CollateralReleaseRequested`, `0.252 zUSD` burned):** `0x8965d58aafba31747e188cc80f0bcf4bda6bd0debd4bd1e84e85867692e0f18e`

Verify both live settlements independently:

```bash
node scripts/verify-receipt.mjs 454e1ca986611084b1d75ac91d7a0a209d9d4b0146d5955c9e05a744434bf8f0 0x2ad7bbad5515436da63bbaf9ac612eaeb76535137b4f492d09b07ce1b5a46db8 --vault 0xdF776Ba54702C630a0D5Ef2d243Bf7D2C449d9c6
node scripts/verify-receipt.mjs 380da67d371ebf9d6b218a487bfc0e0a125d0baff2f5244089226cda501e5ed5 0x648f64c7748a5607403d3ef8c14310d5eb9218795b38fc70d45c22d6cf439231 --vault 0xdF776Ba54702C630a0D5Ef2d243Bf7D2C449d9c6
```

## Quick Verification

```bash
npm install
npm run verify
```

`npm run verify` compiles the Solidity contract, runs all contract and verifier unit tests, builds the Vite production bundle, and runs the frontend hygiene check.

## Zcash NU8 Testnet Rules

Zcash upgraded to NU8 on Dec 11, 2026 (`branch 0x42e13092`). Use **Valar Faucet** (`https://faucet.testnet.valargroup.dev`) and `testnet.zec.rocks:443` in Noir Wallet v2.3.0. Do not use Fauzec.
