import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ethers } from 'ethers';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

function loadEnvLocal() {
  const envPath = path.join(rootDir, '.env.local');
  if (!fs.existsSync(envPath)) {
    throw new Error('Missing .env.local. Run: node scripts/generate-local-env.mjs');
  }
  const env = {};
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const idx = trimmed.indexOf('=');
    if (idx > 0) {
      env[trimmed.slice(0, idx)] = trimmed.slice(idx + 1);
    }
  }
  return env;
}

async function main() {
  const env = loadEnvLocal();
  const rpcUrl = env.BSC_TESTNET_RPC || 'https://data-seed-prebsc-1-s1.bnbchain.org:8545';
  const provider = new ethers.JsonRpcProvider(rpcUrl, 97);
  const deployer = new ethers.Wallet(env.DEPLOYER_PRIVATE_KEY, provider);

  const balance = await provider.getBalance(deployer.address);
  console.log(`Deployer ${deployer.address} balance: ${ethers.formatEther(balance)} tBNB`);
  if (balance < ethers.parseEther('0.03')) {
    throw new Error('Insufficient tBNB on deployer. Fund at least 0.05 tBNB before deploying.');
  }

  const artifactPath = path.join(rootDir, 'artifacts', 'ZecFuelCreditVault.json');
  const artifact = JSON.parse(fs.readFileSync(artifactPath, 'utf8'));

  const watchtowers = [
    env.WATCHTOWER_1_ADDRESS,
    env.WATCHTOWER_2_ADDRESS,
    env.WATCHTOWER_3_ADDRESS,
  ];
  const initialZecPriceUsd8 = 42_00000000n; // $42.00
  const initialGasLiquidity = ethers.parseEther('0.025');

  const factory = new ethers.ContractFactory(artifact.abi, artifact.bytecode, deployer);
  const contract = await factory.deploy(watchtowers, initialZecPriceUsd8, {
    value: initialGasLiquidity,
  });
  await contract.waitForDeployment();
  const vaultAddress = await contract.getAddress();
  const zUsdAddress = await contract.zUSD();
  const deployTx = contract.deploymentTransaction();

  const deploymentsDir = path.join(rootDir, 'deployments');
  fs.mkdirSync(deploymentsDir, { recursive: true });
  const record = {
    network: 'bsc-testnet',
    chainId: 97,
    rpcUrl,
    vaultAddress,
    zUsdAddress,
    deployTxHash: deployTx?.hash || '',
    watchtowers,
    deployedAt: new Date().toISOString(),
  };
  fs.writeFileSync(
    path.join(deploymentsDir, 'bsc-testnet.json'),
    JSON.stringify(record, null, 2) + '\n'
  );
  console.log('Deployed ZecFuelCreditVault:', JSON.stringify(record, null, 2));
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
