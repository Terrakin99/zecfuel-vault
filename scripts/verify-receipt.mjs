import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ethers } from 'ethers';
import { normalizeZcashTxid } from './watchtower-relayer.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const DEFAULT_RPC = 'https://data-seed-prebsc-1-s1.bnbchain.org:8545';

function loadAbi() {
  const artifactPath = path.join(rootDir, 'artifacts', 'ZecFuelCreditVault.json');
  if (!fs.existsSync(artifactPath)) {
    throw new Error('Missing artifacts/ZecFuelCreditVault.json. Run: npm run compile');
  }
  return JSON.parse(fs.readFileSync(artifactPath, 'utf8'));
}

export async function verifySettlementReceipt({
  zcashTxid,
  bscTxHash,
  provider,
  expectedChainId = 97,
  expectedVaultAddress = null,
}) {
  const normalizedZcashTxid = normalizeZcashTxid(zcashTxid);
  const artifact = loadAbi();
  const iface = new ethers.Interface(artifact.abi);

  const networkChainId = Number((await provider.getNetwork()).chainId);
  if (expectedChainId !== null && networkChainId !== Number(expectedChainId)) {
    throw new Error(`Unexpected chainId: expected ${expectedChainId}, got ${networkChainId}`);
  }

  const receipt = await provider.getTransactionReceipt(bscTxHash);
  if (!receipt) {
    throw new Error(`Transaction receipt not found for ${bscTxHash}`);
  }
  if (receipt.status !== 1) {
    throw new Error(`Transaction ${bscTxHash} reverted (status=${receipt.status})`);
  }

  const vaultAddress = receipt.to;
  if (!vaultAddress) {
    throw new Error(`Transaction ${bscTxHash} has no target contract address`);
  }
  if (
    expectedVaultAddress &&
    vaultAddress.toLowerCase() !== ethers.getAddress(expectedVaultAddress).toLowerCase()
  ) {
    throw new Error(
      `Vault address mismatch: expected ${expectedVaultAddress}, got ${vaultAddress}`
    );
  }

  const code = await provider.getCode(vaultAddress);
  if (!code || code === '0x') {
    throw new Error(`No contract bytecode deployed at ${vaultAddress}`);
  }

  let matchedEvent = null;
  for (const log of receipt.logs) {
    if (log.address.toLowerCase() !== vaultAddress.toLowerCase()) continue;
    try {
      const parsed = iface.parseLog({ topics: log.topics, data: log.data });
      if (parsed && (parsed.name === 'GasRefueled' || parsed.name === 'CreditLineOpened')) {
        matchedEvent = parsed;
        break;
      }
    } catch {
      // Ignore unrelated logs
    }
  }

  if (!matchedEvent) {
    throw new Error(`No GasRefueled or CreditLineOpened event found in ${bscTxHash}`);
  }

  const eventZcashTxid = matchedEvent.args.zcashTxid.toLowerCase();
  if (eventZcashTxid !== normalizedZcashTxid.toLowerCase()) {
    throw new Error(
      `Zcash txid mismatch: expected ${normalizedZcashTxid}, got ${eventZcashTxid}`
    );
  }

  const nullifier = matchedEvent.args.nullifier;
  const recipient = matchedEvent.args.recipient;
  const signerCount = Number(matchedEvent.args.signerCount);
  if (signerCount < 2) {
    throw new Error(`Quorum check failed: signerCount=${signerCount} < 2`);
  }

  const vault = new ethers.Contract(vaultAddress, artifact.abi, provider);
  const isSettled = await vault.settledNullifiers(nullifier);
  if (!isSettled) {
    throw new Error(`Nullifier ${nullifier} is not marked settled on-chain`);
  }
  if (typeof vault.receipts === 'function') {
    try {
      const onChainReceipt = await vault.receipts(nullifier);
      if (
        onChainReceipt &&
        onChainReceipt.zcashTxid &&
        onChainReceipt.zcashTxid.toLowerCase() !== normalizedZcashTxid.toLowerCase()
      ) {
        throw new Error('On-chain receipt zcashTxid mismatch');
      }
    } catch (err) {
      if (String(err?.message || '').includes('mismatch')) throw err;
    }
  }

  const bnbBalance = await provider.getBalance(recipient);
  const zUsdAddress = await vault.zUSD();
  const zUsd = new ethers.Contract(zUsdAddress, artifact.zecUsdAbi, provider);
  const zUsdBalance = await zUsd.balanceOf(recipient);

  return {
    verified: true,
    networkChainId,
    bscTxHash,
    vaultAddress,
    eventName: matchedEvent.name,
    zcashTxid: normalizedZcashTxid,
    nullifier,
    recipient,
    amountZat: matchedEvent.args.amountZat.toString(),
    payoutWeiOrZusd:
      matchedEvent.name === 'GasRefueled'
        ? matchedEvent.args.gasWei.toString()
        : matchedEvent.args.mintedZusd.toString(),
    memoHash: matchedEvent.args.memoHash,
    signerCount,
    nullifierSettledOnChain: isSettled,
    recipientBnbWei: bnbBalance.toString(),
    recipientZusdWei: zUsdBalance.toString(),
  };
}

async function runCli() {
  const rawArgs = process.argv.slice(2);
  let rpcUrl = DEFAULT_RPC;
  let expectedChainId = 97;
  let expectedVaultAddress = null;
  const positional = [];

  for (let i = 0; i < rawArgs.length; i++) {
    const arg = rawArgs[i];
    if (arg.startsWith('--rpc=')) {
      rpcUrl = arg.slice(6);
      if (!rpcUrl) throw new Error('Missing value for --rpc=');
    } else if (arg === '--rpc') {
      if (i + 1 >= rawArgs.length || rawArgs[i + 1].startsWith('--')) {
        throw new Error('Missing value for --rpc');
      }
      rpcUrl = rawArgs[++i];
    } else if (arg.startsWith('--chain-id=')) {
      const val = arg.slice(11);
      if (!val || Number.isNaN(Number(val))) throw new Error(`Invalid --chain-id=${val}`);
      expectedChainId = Number(val);
    } else if (arg === '--chain-id') {
      if (i + 1 >= rawArgs.length || rawArgs[i + 1].startsWith('--')) {
        throw new Error('Missing value for --chain-id');
      }
      const val = rawArgs[++i];
      if (Number.isNaN(Number(val))) throw new Error(`Invalid --chain-id ${val}`);
      expectedChainId = Number(val);
    } else if (arg.startsWith('--vault=')) {
      expectedVaultAddress = arg.slice(8);
      if (!expectedVaultAddress) throw new Error('Missing value for --vault=');
    } else if (arg === '--vault') {
      if (i + 1 >= rawArgs.length || rawArgs[i + 1].startsWith('--')) {
        throw new Error('Missing value for --vault');
      }
      expectedVaultAddress = rawArgs[++i];
    } else if (arg.startsWith('--')) {
      throw new Error(`Unknown flag: ${arg}`);
    } else {
      positional.push(arg);
    }
  }

  if (positional.length < 2) {
    console.error(
      'Usage: node scripts/verify-receipt.mjs <zcashTxid> <bscTxHash> [--rpc <url>] [--chain-id <id>] [--vault <addr>]'
    );
    process.exit(1);
  }
  const [zcashTxid, bscTxHash] = positional;

  const provider = new ethers.JsonRpcProvider(rpcUrl);
  const report = await verifySettlementReceipt({
    zcashTxid,
    bscTxHash,
    provider,
    expectedChainId,
    expectedVaultAddress,
  });
  console.log(JSON.stringify(report, null, 2));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCli().catch((err) => {
    console.error(`VERIFY_FAILED: ${err.message || err}`);
    process.exit(1);
  });
}
