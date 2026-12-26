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

const VAULT_SHIELDED_TAZ_ADDRESS =
  'utest13kcwcn4pymnd59n8wn6w2wqrm27rs4u2pq2gq5lwuyl0m8mgzg0escpudeeulh8ggs5n059rd0l9cv8xslaqkyxsctlts9hek8qr5s84dq8g84tejjhd23ecxu04qz3amspscpn3xxucs2cvs97l6k04kspkqpdc28mq02cla5ead9r4';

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
  const zcashTxidArg = process.argv[2];
  if (!zcashTxidArg) {
    throw new Error('Usage: node scripts/settle-credit-live.mjs <zcashTxid>');
  }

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

  const zcashTxid = normalizeZcashTxid(zcashTxidArg);
  const memoHash = computeDerivedMemoHash({
    recipient: deployer.address,
    derivedPubKey: '0x02' + 'cd'.repeat(32),
    derivedSignature: 'noir_derived_live_nu8_credit_binding',
  });

  const block = await provider.getBlock('latest');
  const attestation = {
    zcashTxid,
    recipient: deployer.address,
    amountZat: 2_000_000n, // 0.02 TAZ at $42/ZEC -> 0.504 zUSD minted at 60% LTV
    mode: 1,
    memoHash,
    nonce: 2n,
    deadline: BigInt((block?.timestamp || Math.floor(Date.now() / 1000)) + 3600),
  };

  const signatures = await signSettlementQuorum({
    chainId: 97,
    verifyingContract: deployment.vaultAddress,
    attestation,
    watchtowerWallets: [wt1, wt2],
  });

  const vault = new ethers.Contract(deployment.vaultAddress, artifact.abi, deployer);
  const creditTx = await vault.settleWithQuorum(attestation, signatures);
  const creditReceipt = await creditTx.wait();

  const iface = new ethers.Interface(artifact.abi);
  let mintedZusd = 0n;
  for (const log of creditReceipt.logs) {
    if (log.address.toLowerCase() !== deployment.vaultAddress.toLowerCase()) continue;
    try {
      const parsed = iface.parseLog({ topics: log.topics, data: log.data });
      if (parsed && parsed.name === 'CreditLineOpened') {
        mintedZusd = BigInt(parsed.args.mintedZusd);
        break;
      }
    } catch {
      // Ignore unrelated logs
    }
  }
  if (mintedZusd === 0n) {
    throw new Error('CreditLineOpened event not found or mintedZusd is 0');
  }

  const repayAmount = mintedZusd / 2n;
  const zcashReleaseAddressHash = ethers.keccak256(
    ethers.toUtf8Bytes(VAULT_SHIELDED_TAZ_ADDRESS)
  );
  const repayTx = await vault.repayCredit(repayAmount, zcashReleaseAddressHash);
  const repayReceipt = await repayTx.wait();

  const settlementsPath = path.join(rootDir, 'deployments', 'live-settlements.json');
  const existing = fs.existsSync(settlementsPath)
    ? JSON.parse(fs.readFileSync(settlementsPath, 'utf8'))
    : {};

  const updated = {
    ...existing,
    creditZcashTxid: zcashTxid,
    bscCreditTxHash: creditReceipt.hash,
    bscRepayTxHash: repayReceipt.hash,
    creditRecipient: deployer.address,
    mintedZusd: ethers.formatEther(mintedZusd),
    repaidZusd: ethers.formatEther(repayAmount),
    creditSettledAt: new Date().toISOString(),
  };

  fs.writeFileSync(settlementsPath, JSON.stringify(updated, null, 2) + '\n');
  console.log('Live Mode 1 Credit + Repay Complete:', JSON.stringify(updated, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
