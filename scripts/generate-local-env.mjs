import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ethers } from 'ethers';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const envPath = path.join(rootDir, '.env.local');

if (fs.existsSync(envPath)) {
  const existing = fs.readFileSync(envPath, 'utf8');
  const match = existing.match(/^DEPLOYER_ADDRESS=(0x[a-fA-F0-9]{40})$/m);
  console.log('.env.local already exists (preserving existing keys).');
  if (match) {
    console.log(`Deployer public address: ${match[1]}`);
  }
  process.exit(0);
}

const deployer = ethers.Wallet.createRandom();
const wt1 = ethers.Wallet.createRandom();
const wt2 = ethers.Wallet.createRandom();
const wt3 = ethers.Wallet.createRandom();

const content = `# Ephemeral testnet-only keys for ZecFuel Vault (gitignored).
# NEVER commit this file or use these keys on mainnet.
BSC_TESTNET_RPC=https://data-seed-prebsc-1-s1.bnbchain.org:8545
DEPLOYER_ADDRESS=${deployer.address}
DEPLOYER_PRIVATE_KEY=${deployer.privateKey}
WATCHTOWER_1_ADDRESS=${wt1.address}
WATCHTOWER_1_PRIVATE_KEY=${wt1.privateKey}
WATCHTOWER_2_ADDRESS=${wt2.address}
WATCHTOWER_2_PRIVATE_KEY=${wt2.privateKey}
WATCHTOWER_3_ADDRESS=${wt3.address}
WATCHTOWER_3_PRIVATE_KEY=${wt3.privateKey}
`;

fs.writeFileSync(envPath, content, { mode: 0o600 });
console.log('Generated ephemeral testnet .env.local (gitignored).');
console.log(`Send BSC Testnet tBNB to Deployer public address: ${deployer.address}`);
console.log(`Watchtower addresses: ${wt1.address}, ${wt2.address}, ${wt3.address}`);
