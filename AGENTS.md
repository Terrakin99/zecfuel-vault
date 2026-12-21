# ZecFuel Vault — Workspace Rules

## Build & Verify
- Run `npm run verify` to compile Solidity, run all `node:test` suites, build `apps/web`, and run frontend hygiene checks.
- Pure-JS Solidity toolchain: `solc` + `ethers` + `@ethereumjs/vm` (no Foundry/MSVC on Windows).

## Zcash NU8 & BSC Testnet
- Zcash NU8 Testnet (`branch 0x42e13092`): use **Valar Faucet** (`https://faucet.testnet.valargroup.dev`) + `testnet.zec.rocks:443` ONLY. Never use Fauzec.
- BSC Testnet: `https://data-seed-prebsc-1-s1.bnbchain.org:8545` (Chain ID `97`).

## Security & Git
- Standalone Git repo (`Terrakin99/zecfuel-vault`). Never touch parent `freelance-ops` git state.
- Zero private keys, mnemonics, or secrets in tracked files. Use `.env.local` (gitignored).
- RHEA adapter in Node: import `/core`, `/noir-wallet`, `/aggregation`, `/lending` (never root `./styles.css`).
