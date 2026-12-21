import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ethers } from 'ethers';
import { verifySettlementReceipt } from '../scripts/verify-receipt.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

function loadArtifact() {
  const artifactPath = path.join(rootDir, 'artifacts', 'ZecFuelCreditVault.json');
  return JSON.parse(fs.readFileSync(artifactPath, 'utf8'));
}

function createMockProvider({
  status = 1,
  eventName = 'GasRefueled',
  zcashTxid = '0x' + 'aa'.repeat(32),
  nullifierSettled = true,
  signerCount = 2,
} = {}) {
  const artifact = loadArtifact();
  const iface = new ethers.Interface(artifact.abi);
  const zUsdIface = new ethers.Interface(artifact.zecUsdAbi);
  const vaultIface = new ethers.Interface(artifact.abi);

  const vaultAddress = '0x1111111111111111111111111111111111111111';
  const zUsdAddress = '0x2222222222222222222222222222222222222222';
  const recipient = '0x3333333333333333333333333333333333333333';
  const nullifier = '0x' + 'bb'.repeat(32);
  const memoHash = '0x' + 'cc'.repeat(32);

  const encodedLog =
    eventName === 'GasRefueled'
      ? iface.encodeEventLog('GasRefueled', [
          nullifier,
          zcashTxid,
          recipient,
          1000000n,
          ethers.parseEther('0.001'),
          memoHash,
          signerCount,
        ])
      : iface.encodeEventLog('CreditLineOpened', [
          nullifier,
          zcashTxid,
          recipient,
          10000000n,
          ethers.parseEther('2.52'),
          memoHash,
          signerCount,
        ]);

  return {
    async getTransactionReceipt() {
      return {
        status,
        to: vaultAddress,
        logs: [
          {
            address: vaultAddress,
            topics: encodedLog.topics,
            data: encodedLog.data,
          },
        ],
      };
    },
    async getCode() {
      return '0x6080604052';
    },
    async getNetwork() {
      return { chainId: 97n };
    },
    async getBalance() {
      return ethers.parseEther('0.001');
    },
    async call(tx) {
      const to = (tx.to || '').toLowerCase();
      if (to === vaultAddress.toLowerCase()) {
        const selector = tx.data.slice(0, 10);
        if (selector === vaultIface.getFunction('settledNullifiers').selector) {
          return vaultIface.encodeFunctionResult('settledNullifiers', [nullifierSettled]);
        }
        if (selector === vaultIface.getFunction('zUSD').selector) {
          return vaultIface.encodeFunctionResult('zUSD', [zUsdAddress]);
        }
      }
      if (to === zUsdAddress.toLowerCase()) {
        return zUsdIface.encodeFunctionResult('balanceOf', [ethers.parseEther('2.52')]);
      }
      return '0x';
    },
  };
}

test('verifySettlementReceipt passes for valid GasRefueled tx', async () => {
  const zcashTxid = 'aa'.repeat(32);
  const bscTxHash = '0x' + 'dd'.repeat(32);
  const provider = createMockProvider({ eventName: 'GasRefueled', zcashTxid: `0x${zcashTxid}` });

  const report = await verifySettlementReceipt({ zcashTxid, bscTxHash, provider });
  assert.equal(report.verified, true);
  assert.equal(report.eventName, 'GasRefueled');
  assert.equal(report.signerCount, 2);
  assert.equal(report.nullifierSettledOnChain, true);
});

test('verifySettlementReceipt passes for valid CreditLineOpened tx', async () => {
  const zcashTxid = '0x' + 'ee'.repeat(32);
  const bscTxHash = '0x' + 'ff'.repeat(32);
  const provider = createMockProvider({ eventName: 'CreditLineOpened', zcashTxid });

  const report = await verifySettlementReceipt({ zcashTxid, bscTxHash, provider });
  assert.equal(report.verified, true);
  assert.equal(report.eventName, 'CreditLineOpened');
  assert.equal(report.recipientZusdWei, ethers.parseEther('2.52').toString());
});

test('verifySettlementReceipt fails on mismatched zcashTxid', async () => {
  const provider = createMockProvider({ zcashTxid: '0x' + '11'.repeat(32) });
  await assert.rejects(
    () =>
      verifySettlementReceipt({
        zcashTxid: '0x' + '22'.repeat(32),
        bscTxHash: '0x' + '33'.repeat(32),
        provider,
      }),
    /Zcash txid mismatch/
  );
});

test('verifySettlementReceipt fails on reverted transaction', async () => {
  const provider = createMockProvider({ status: 0 });
  await assert.rejects(
    () =>
      verifySettlementReceipt({
        zcashTxid: '0x' + 'aa'.repeat(32),
        bscTxHash: '0x' + '33'.repeat(32),
        provider,
      }),
    /reverted/
  );
});
