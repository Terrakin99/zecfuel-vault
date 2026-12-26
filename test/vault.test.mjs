import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ethers } from 'ethers';
import { createVM, runTx } from '@ethereumjs/vm';
import { createCustomCommon, Mainnet } from '@ethereumjs/common';
import { createLegacyTx } from '@ethereumjs/tx';
import {
  createAddressFromString,
  createAccount,
  hexToBytes,
  bytesToHex,
} from '@ethereumjs/util';
import {
  computeDerivedMemoHash,
  signSettlementQuorum,
} from '../scripts/watchtower-relayer.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

function loadArtifact() {
  const artifactPath = path.join(rootDir, 'artifacts', 'ZecFuelCreditVault.json');
  return JSON.parse(fs.readFileSync(artifactPath, 'utf8'));
}

async function createVaultHarness() {
  const artifact = loadArtifact();
  const chainId = 97n;
  const common = createCustomCommon({ chainId: Number(chainId) }, Mainnet, {
    eips: [3855],
  });
  const vm = await createVM({ common });

  const ownerWallet = ethers.Wallet.createRandom();
  const wt1 = ethers.Wallet.createRandom();
  const wt2 = ethers.Wallet.createRandom();
  const wt3 = ethers.Wallet.createRandom();
  const outsider = ethers.Wallet.createRandom();

  const fundAccount = async (address, ethAmount = '100') => {
    await vm.stateManager.putAccount(
      createAddressFromString(address),
      createAccount({ balance: ethers.parseEther(ethAmount) })
    );
  };

  await fundAccount(ownerWallet.address, '100');
  await fundAccount(outsider.address, '10');

  let currentTimestamp = BigInt(Math.floor(Date.now() / 1000));
  const vaultIface = new ethers.Interface(artifact.abi);
  const zUsdIface = new ethers.Interface(artifact.zecUsdAbi);

  const runRawTx = async (wallet, { to = null, data = '0x', value = 0n }) => {
    const senderAddr = createAddressFromString(wallet.address);
    const acc = await vm.stateManager.getAccount(senderAddr);
    const nonce = acc ? acc.nonce : 0n;

    const tx = createLegacyTx(
      {
        nonce,
        gasPrice: 1_000_000_000n,
        gasLimit: 6_000_000n,
        to: to ? createAddressFromString(to) : undefined,
        value,
        data: hexToBytes(data),
      },
      { common }
    ).sign(hexToBytes(wallet.privateKey));

    const result = await runTx(vm, {
      tx,
      block: {
        common,
        header: {
          timestamp: currentTimestamp,
          number: 1n,
          coinbase: createAddressFromString(ownerWallet.address),
          difficulty: 0n,
          prevRandao: new Uint8Array(32),
          gasLimit: 30_000_000n,
          baseFeePerGas: 1_000_000_000n,
        },
      },
    });

    if (result.execResult.exceptionError) {
      const returnData = bytesToHex(result.execResult.returnValue);
      let decodedError = result.execResult.exceptionError.error;
      try {
        const parsed = vaultIface.parseError(returnData);
        if (parsed) decodedError = `${parsed.name}(${parsed.args.join(', ')})`;
      } catch {
        // Keep raw error
      }
      throw new Error(`EVM Revert: ${decodedError}`);
    }
    return result;
  };

  const callView = async (to, iface, fnName, args = []) => {
    const calldata = iface.encodeFunctionData(fnName, args);
    const res = await vm.evm.runCall({
      to: createAddressFromString(to),
      caller: createAddressFromString(ownerWallet.address),
      data: hexToBytes(calldata),
      gasLimit: 2_000_000n,
    });
    if (res.execResult.exceptionError) {
      throw new Error(`View Revert: ${res.execResult.exceptionError.error}`);
    }
    const decoded = iface.decodeFunctionResult(fnName, bytesToHex(res.execResult.returnValue));
    return decoded.length === 1 ? decoded[0] : decoded;
  };

  const factory = new ethers.ContractFactory(artifact.abi, artifact.bytecode);
  const deployTxData = await factory.getDeployTransaction(
    [wt1.address, wt2.address, wt3.address],
    42_00000000n // $42.00
  );

  const deployResult = await runRawTx(ownerWallet, {
    data: deployTxData.data,
    value: ethers.parseEther('10'),
  });
  const vaultAddress = bytesToHex(deployResult.createdAddress.bytes);
  const zUsdAddress = await callView(vaultAddress, vaultIface, 'zUSD');

  return {
    vm,
    chainId,
    vaultAddress,
    zUsdAddress,
    vaultIface,
    zUsdIface,
    ownerWallet,
    wt1,
    wt2,
    wt3,
    outsider,
    runRawTx,
    callView,
    async getBalance(addr) {
      const acc = await vm.stateManager.getAccount(createAddressFromString(addr));
      return acc ? acc.balance : 0n;
    },
    async getNonce(addr) {
      const acc = await vm.stateManager.getAccount(createAddressFromString(addr));
      return acc ? acc.nonce : 0n;
    },
    advanceTime(seconds) {
      currentTimestamp += BigInt(seconds);
    },
    now() {
      return currentTimestamp;
    },
  };
}

test('2-of-3 Quorum PASS: Mode 0 Gas Refuel drips tBNB to zero-history wallet and sets nullifier', async () => {
  const h = await createVaultHarness();
  const freshWallet = ethers.Wallet.createRandom();

  assert.equal(await h.getBalance(freshWallet.address), 0n);
  assert.equal(await h.getNonce(freshWallet.address), 0n);

  const memoHash = computeDerivedMemoHash({
    recipient: freshWallet.address,
    derivedPubKey: '0x02' + 'ab'.repeat(32),
    derivedSignature: 'sig_derived_test_1',
  });

  const att = {
    zcashTxid: '0x' + '1a'.repeat(32),
    recipient: freshWallet.address,
    amountZat: 1_000_000n, // 0.01 TAZ -> 0.001 tBNB
    mode: 0,
    memoHash,
    nonce: 1n,
    deadline: h.now() + 3600n,
  };

  const signatures = await signSettlementQuorum({
    chainId: h.chainId,
    verifyingContract: h.vaultAddress,
    attestation: att,
    watchtowerWallets: [h.wt1, h.wt3],
  });

  const calldata = h.vaultIface.encodeFunctionData('settleWithQuorum', [att, signatures]);
  const res = await h.runRawTx(h.ownerWallet, { to: h.vaultAddress, data: calldata });

  assert.equal(await h.getBalance(freshWallet.address), ethers.parseEther('0.001'));

  const nullifier = await h.callView(h.vaultAddress, h.vaultIface, 'computeNullifier', [
    att.zcashTxid,
    att.nonce,
    att.mode,
  ]);
  const settled = await h.callView(h.vaultAddress, h.vaultIface, 'settledNullifiers', [nullifier]);
  assert.equal(settled, true);

  const receipt = await h.callView(h.vaultAddress, h.vaultIface, 'receipts', [nullifier]);
  assert.equal(receipt.memoHash, memoHash);
  assert.equal(Number(receipt.signerCount), 2);
  assert.ok(res.execResult.logs.length >= 1);
});

test('Quorum FAIL: 1-of-3 signature reverts with InsufficientQuorum', async () => {
  const h = await createVaultHarness();
  const freshWallet = ethers.Wallet.createRandom();

  const att = {
    zcashTxid: '0x' + '2b'.repeat(32),
    recipient: freshWallet.address,
    amountZat: 1_000_000n,
    mode: 0,
    memoHash: '0x' + 'cc'.repeat(32),
    nonce: 1n,
    deadline: h.now() + 3600n,
  };

  const signatures = await signSettlementQuorum({
    chainId: h.chainId,
    verifyingContract: h.vaultAddress,
    attestation: att,
    watchtowerWallets: [h.wt1],
  });

  const calldata = h.vaultIface.encodeFunctionData('settleWithQuorum', [att, signatures]);
  await assert.rejects(
    () => h.runRawTx(h.ownerWallet, { to: h.vaultAddress, data: calldata }),
    /InsufficientQuorum/
  );
});

test('Quorum FAIL: duplicate signer or unauthorized signer reverts', async () => {
  const h = await createVaultHarness();
  const freshWallet = ethers.Wallet.createRandom();

  const att = {
    zcashTxid: '0x' + '3c'.repeat(32),
    recipient: freshWallet.address,
    amountZat: 1_000_000n,
    mode: 0,
    memoHash: '0x' + 'cc'.repeat(32),
    nonce: 1n,
    deadline: h.now() + 3600n,
  };

  // Duplicate signer
  const singleSig = await signSettlementQuorum({
    chainId: h.chainId,
    verifyingContract: h.vaultAddress,
    attestation: att,
    watchtowerWallets: [h.wt1],
  });
  const dupData = h.vaultIface.encodeFunctionData('settleWithQuorum', [
    att,
    [singleSig[0], singleSig[0]],
  ]);
  await assert.rejects(
    () => h.runRawTx(h.ownerWallet, { to: h.vaultAddress, data: dupData }),
    /InvalidSignatureOrder/
  );

  // Unauthorized signer
  const badSigs = await signSettlementQuorum({
    chainId: h.chainId,
    verifyingContract: h.vaultAddress,
    attestation: att,
    watchtowerWallets: [h.wt1, h.outsider],
  });
  const badData = h.vaultIface.encodeFunctionData('settleWithQuorum', [att, badSigs]);
  await assert.rejects(
    () => h.runRawTx(h.ownerWallet, { to: h.vaultAddress, data: badData }),
    /UnauthorizedWatchtower/
  );
});

test('Replay Protection: duplicate nullifier reverts with NullifierAlreadySettled', async () => {
  const h = await createVaultHarness();
  const freshWallet = ethers.Wallet.createRandom();

  const att = {
    zcashTxid: '0x' + '4d'.repeat(32),
    recipient: freshWallet.address,
    amountZat: 1_000_000n,
    mode: 0,
    memoHash: '0x' + 'dd'.repeat(32),
    nonce: 7n,
    deadline: h.now() + 3600n,
  };

  const signatures = await signSettlementQuorum({
    chainId: h.chainId,
    verifyingContract: h.vaultAddress,
    attestation: att,
    watchtowerWallets: [h.wt2, h.wt3],
  });

  const calldata = h.vaultIface.encodeFunctionData('settleWithQuorum', [att, signatures]);
  await h.runRawTx(h.ownerWallet, { to: h.vaultAddress, data: calldata });

  await assert.rejects(
    () => h.runRawTx(h.ownerWallet, { to: h.vaultAddress, data: calldata }),
    /NullifierAlreadySettled/
  );
});

test('Rate Cap Protection: exceeds epochGasCap reverts with EpochCapExceeded', async () => {
  const h = await createVaultHarness();
  const recipient = ethers.Wallet.createRandom().address;

  // Lower epochGasCap to 0.06 ether so 2nd tx of 0.05 ether reverts
  const capData = h.vaultIface.encodeFunctionData('setCaps', [
    ethers.parseEther('0.05'),
    ethers.parseEther('0.06'),
    ethers.parseEther('5000'),
  ]);
  await h.runRawTx(h.ownerWallet, { to: h.vaultAddress, data: capData });

  const att1 = {
    zcashTxid: '0x' + '5e'.repeat(32),
    recipient,
    amountZat: 50_000_000n, // 0.5 TAZ -> capped at 0.05 tBNB
    mode: 0,
    memoHash: '0x' + 'ee'.repeat(32),
    nonce: 1n,
    deadline: h.now() + 3600n,
  };
  const sigs1 = await signSettlementQuorum({
    chainId: h.chainId,
    verifyingContract: h.vaultAddress,
    attestation: att1,
    watchtowerWallets: [h.wt1, h.wt2],
  });
  await h.runRawTx(h.ownerWallet, {
    to: h.vaultAddress,
    data: h.vaultIface.encodeFunctionData('settleWithQuorum', [att1, sigs1]),
  });

  const att2 = { ...att1, zcashTxid: '0x' + '5f'.repeat(32), nonce: 2n };
  const sigs2 = await signSettlementQuorum({
    chainId: h.chainId,
    verifyingContract: h.vaultAddress,
    attestation: att2,
    watchtowerWallets: [h.wt1, h.wt2],
  });
  await assert.rejects(
    () =>
      h.runRawTx(h.ownerWallet, {
        to: h.vaultAddress,
        data: h.vaultIface.encodeFunctionData('settleWithQuorum', [att2, sigs2]),
      }),
    /EpochCapExceeded/
  );
});

test('Mode 1 Credit Vault Lifecycle: mints zUSD at 60% LTV and repays with collateral release event', async () => {
  const h = await createVaultHarness();
  const borrower = ethers.Wallet.createRandom();

  // Fund borrower with 0.1 tBNB so they can pay gas for repayCredit
  await h.vm.stateManager.putAccount(
    createAddressFromString(borrower.address),
    createAccount({ balance: ethers.parseEther('0.1') })
  );

  // 1 ZEC = 100_000_000 zat at $42.00 => 60% LTV = 25.2 zUSD
  const att = {
    zcashTxid: '0x' + '6a'.repeat(32),
    recipient: borrower.address,
    amountZat: 100_000_000n,
    mode: 1,
    memoHash: '0x' + 'aa'.repeat(32),
    nonce: 1n,
    deadline: h.now() + 3600n,
  };
  const sigs = await signSettlementQuorum({
    chainId: h.chainId,
    verifyingContract: h.vaultAddress,
    attestation: att,
    watchtowerWallets: [h.wt1, h.wt2, h.wt3],
  });

  await h.runRawTx(h.ownerWallet, {
    to: h.vaultAddress,
    data: h.vaultIface.encodeFunctionData('settleWithQuorum', [att, sigs]),
  });

  const expectedZusd = ethers.parseEther('25.2');
  const zUsdBal = await h.callView(h.zUsdAddress, h.zUsdIface, 'balanceOf', [borrower.address]);
  assert.equal(zUsdBal, expectedZusd);

  const pos = await h.callView(h.vaultAddress, h.vaultIface, 'getPosition', [borrower.address]);
  assert.equal(pos.collateralZat, 100_000_000n);
  assert.equal(pos.debtZusd, expectedZusd);
  assert.equal(pos.ltvBps, 6000n);
  assert.equal(pos.healthFactorBps, 12500n);
  assert.equal(pos.isHealthy, true);

  // Repay 50% (12.6 zUSD) -> unlocks 50% collateral (0.5 ZEC)
  const repayHalf = ethers.parseEther('12.6');
  const releaseHash = ethers.keccak256(ethers.toUtf8Bytes('u1testreleaseaddress'));
  const repayRes = await h.runRawTx(borrower, {
    to: h.vaultAddress,
    data: h.vaultIface.encodeFunctionData('repayCredit', [repayHalf, releaseHash]),
  });

  const posAfter = await h.callView(h.vaultAddress, h.vaultIface, 'getPosition', [borrower.address]);
  assert.equal(posAfter.collateralZat, 50_000_000n);
  assert.equal(posAfter.debtZusd, repayHalf);
  assert.equal(
    await h.callView(h.zUsdAddress, h.zUsdIface, 'balanceOf', [borrower.address]),
    repayHalf
  );
  assert.ok(repayRes.execResult.logs.length >= 2); // Transfer(burn) + CollateralReleaseRequested
});

test('Security FAIL: cross-mode zcashTxid replay and expired attestation both revert', async () => {
  const h = await createVaultHarness();
  const recipient = ethers.Wallet.createRandom();
  const sharedZcashTxid = '0x' + '7e'.repeat(32);

  // Expired deadline must revert with AttestationExpired
  const expiredAtt = {
    zcashTxid: '0x' + '7d'.repeat(32),
    recipient: recipient.address,
    amountZat: 1_000_000n,
    mode: 0,
    memoHash: '0x' + 'bb'.repeat(32),
    nonce: 1n,
    deadline: h.now() - 10n,
  };
  const expiredSigs = await signSettlementQuorum({
    chainId: h.chainId,
    verifyingContract: h.vaultAddress,
    attestation: expiredAtt,
    watchtowerWallets: [h.wt1, h.wt2],
  });
  await assert.rejects(
    () =>
      h.runRawTx(h.ownerWallet, {
        to: h.vaultAddress,
        data: h.vaultIface.encodeFunctionData('settleWithQuorum', [expiredAtt, expiredSigs]),
      }),
    /AttestationExpired/
  );

  // Settle once in Mode 0, then attempt cross-mode replay of same zcashTxid in Mode 1
  const mode0Att = {
    zcashTxid: sharedZcashTxid,
    recipient: recipient.address,
    amountZat: 1_000_000n,
    mode: 0,
    memoHash: '0x' + 'cc'.repeat(32),
    nonce: 1n,
    deadline: h.now() + 3600n,
  };
  const mode0Sigs = await signSettlementQuorum({
    chainId: h.chainId,
    verifyingContract: h.vaultAddress,
    attestation: mode0Att,
    watchtowerWallets: [h.wt1, h.wt2],
  });
  await h.runRawTx(h.ownerWallet, {
    to: h.vaultAddress,
    data: h.vaultIface.encodeFunctionData('settleWithQuorum', [mode0Att, mode0Sigs]),
  });

  const crossModeAtt = {
    zcashTxid: sharedZcashTxid,
    recipient: recipient.address,
    amountZat: 1_000_000n,
    mode: 1,
    memoHash: '0x' + 'dd'.repeat(32),
    nonce: 2n,
    deadline: h.now() + 3600n,
  };
  const crossModeSigs = await signSettlementQuorum({
    chainId: h.chainId,
    verifyingContract: h.vaultAddress,
    attestation: crossModeAtt,
    watchtowerWallets: [h.wt1, h.wt2],
  });
  await assert.rejects(
    () =>
      h.runRawTx(h.ownerWallet, {
        to: h.vaultAddress,
        data: h.vaultIface.encodeFunctionData('settleWithQuorum', [crossModeAtt, crossModeSigs]),
      }),
    /NullifierAlreadySettled/
  );
});
