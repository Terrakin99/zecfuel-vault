import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ethers } from 'ethers';
import {
  computeDerivedMemoHash,
  normalizeZcashTxid,
  signSettlementQuorum,
} from './watchtower-relayer.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

function loadEnvLocal() {
  const envPath = path.join(rootDir, '.env.local');
  const env = {};
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const idx = trimmed.indexOf('=');
    if (idx > 0) env[trimmed.slice(0, idx)] = trimmed.slice(idx + 1);
  }
  return env;
}

async function main() {
  const zcashTxidArg =
    process.argv[2] || '454e1ca986611084b1d75ac91d7a0a209d9d4b0146d5955c9e05a744434bf8f0';
  const env = loadEnvLocal();
  const deployment = JSON.parse(
    fs.readFileSync(path.join(rootDir, 'deployments', 'bsc-testnet.json'), 'utf8')
  );
  const artifact = JSON.parse(
    fs.readFileSync(path.join(rootDir, 'artifacts', 'ZecFuelCreditVault.json'), 'utf8')
  );

  const provider = new ethers.JsonRpcProvider(deployment.rpcUrl, 97);
  const deployer = new ethers.Wallet(env.DEPLOYER_PRIVATE_KEY, provider);
  const wt1 = new ethers.Wallet(env.WATCHTOWER_1_PRIVATE_KEY);
  const wt2 = new ethers.Wallet(env.WATCHTOWER_2_PRIVATE_KEY);

  const freshRecipient = ethers.Wallet.createRandom();
  const preNonce = await provider.getTransactionCount(freshRecipient.address);
  const preBal = await provider.getBalance(freshRecipient.address);
  if (preNonce !== 0 || preBal !== 0n) {
    throw new Error('Expected fresh zero-history recipient');
  }

  const zcashTxid = normalizeZcashTxid(zcashTxidArg);
  const memoHash = computeDerivedMemoHash({
    recipient: freshRecipient.address,
    derivedPubKey: '0x02' + 'ab'.repeat(32),
    derivedSignature: 'noir_derived_live_nu8_binding',
  });

  const block = await provider.getBlock('latest');
  const attestation = {
    zcashTxid,
    recipient: freshRecipient.address,
    amountZat: 5_000_000n, // 0.05 TAZ -> 0.005 tBNB
    mode: 0,
    memoHash,
    nonce: 1n,
    deadline: BigInt((block?.timestamp || Math.floor(Date.now() / 1000)) + 3600),
  };

  const signatures = await signSettlementQuorum({
    chainId: 97,
    verifyingContract: deployment.vaultAddress,
    attestation,
    watchtowerWallets: [wt1, wt2],
  });

  const vault = new ethers.Contract(deployment.vaultAddress, artifact.abi, deployer);
  const tx = await vault.settleWithQuorum(attestation, signatures);
  const receipt = await tx.wait();

  const postBal = await provider.getBalance(freshRecipient.address);
  const postNonce = await provider.getTransactionCount(freshRecipient.address);

  const record = {
    network: 'bsc-testnet',
    chainId: 97,
    vaultAddress: deployment.vaultAddress,
    zUsdAddress: deployment.zUsdAddress,
    zcashTxid,
    bscGasTxHash: receipt.hash,
    recipientAddress: freshRecipient.address,
    recipientPreTxCount: preNonce,
    recipientPostTxCount: postNonce,
    recipientPostBalanceTbnb: ethers.formatEther(postBal),
    settledAt: new Date().toISOString(),
  };

  fs.writeFileSync(
    path.join(rootDir, 'deployments', 'live-settlements.json'),
    JSON.stringify(record, null, 2) + '\n'
  );
  console.log('Live E2E Settlement Complete:', JSON.stringify(record, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
