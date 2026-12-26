import { useEffect, useState } from 'react';
import { ethers } from 'ethers';
import {
  BSC_TESTNET_EXPLORER,
  BSC_TESTNET_RPC,
  LIVE_PROOF_RECORD,
  ZCASH_NU8_EXPLORER,
} from '../data/liveProofs';
import { ZECFUEL_VAULT_ABI, ZEC_USD_ABI } from '../contracts/vaultAbi';

interface InspectionResult {
  kind: 'settlement' | 'repay';
  txHash: string;
  vaultAddress: string;
  eventName: string;
  zcashTxid?: string;
  nullifier?: string;
  nullifierSettledOnChain?: boolean;
  recipient: string;
  signerCount?: number;
  payoutFormatted: string;
  unlockedTazFormatted?: string;
  releaseId?: string;
  releaseAddressHash?: string;
  positionHealthFormatted?: string;
  recipientBnb: string;
  recipientZusd: string;
}

export function ProofInspector() {
  const [txHashInput, setTxHashInput] = useState<string>(LIVE_PROOF_RECORD.bscGasTxHash);
  const [loading, setLoading] = useState<boolean>(false);
  const [result, setResult] = useState<InspectionResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string>('');

  useEffect(() => {
    if (LIVE_PROOF_RECORD.status === 'settled_live' && LIVE_PROOF_RECORD.bscGasTxHash) {
      void inspectTransaction(LIVE_PROOF_RECORD.bscGasTxHash);
    }
  }, []);

  async function inspectTransaction(targetHash: string) {
    const clean = targetHash.trim();
    setErrorMsg('');
    setResult(null);
    if (!/^0x[0-9a-fA-F]{64}$/.test(clean)) {
      setErrorMsg('Enter a valid 66-character BSC Testnet transaction hash.');
      return;
    }

    setLoading(true);

    try {
      const provider = new ethers.JsonRpcProvider(BSC_TESTNET_RPC, 97);
      const receipt = await provider.getTransactionReceipt(clean);
      if (!receipt) {
        throw new Error('Transaction not found on BSC Testnet RPC.');
      }
      if (receipt.status !== 1) {
        throw new Error('Transaction reverted on-chain.');
      }
      if (!receipt.to) {
        throw new Error('Transaction has no target contract.');
      }
      if (
        LIVE_PROOF_RECORD.vaultAddress &&
        receipt.to.toLowerCase() !== LIVE_PROOF_RECORD.vaultAddress.toLowerCase()
      ) {
        throw new Error(
          `Target contract ${receipt.to} does not match canonical ZecFuelCreditVault ${LIVE_PROOF_RECORD.vaultAddress}.`
        );
      }

      const code = await provider.getCode(receipt.to);
      if (!code || code === '0x') {
        throw new Error('Target address has no deployed bytecode.');
      }

      const iface = new ethers.Interface(ZECFUEL_VAULT_ABI);
      let matched: ethers.LogDescription | null = null;
      for (const log of receipt.logs) {
        if (log.address.toLowerCase() !== receipt.to.toLowerCase()) continue;
        try {
          const parsed = iface.parseLog({ topics: log.topics, data: log.data });
          if (
            parsed &&
            (parsed.name === 'GasRefueled' ||
              parsed.name === 'CreditLineOpened' ||
              parsed.name === 'CollateralReleaseRequested')
          ) {
            matched = parsed;
            break;
          }
        } catch {
          // Ignore unrelated events
        }
      }

      if (!matched) {
        throw new Error('No ZecFuel settlement or repayment event found in receipt logs.');
      }

      const vault = new ethers.Contract(receipt.to, ZECFUEL_VAULT_ABI, provider);
      const zUsdAddress = String(await vault.zUSD());
      const zUsd = new ethers.Contract(zUsdAddress, ZEC_USD_ABI, provider);

      if (matched.name === 'CollateralReleaseRequested') {
        const user = String(matched.args.user);
        const repaidZusd = matched.args.repaidZusd as bigint;
        const unlockedZat = matched.args.unlockedZat as bigint;
        const releaseId = String(matched.args.releaseId);
        const releaseAddressHash = String(matched.args.zcashReleaseAddressHash);

        const [bnbBal, zUsdBal, pos] = await Promise.all([
          provider.getBalance(user),
          zUsd.balanceOf(user),
          vault.getPosition(user),
        ]);

        const healthBps = Number(pos.healthFactorBps);
        const healthLabel = pos.debtZusd === 0n
          ? 'Debt cleared (0 zUSD remaining)'
          : `${(healthBps / 10000).toFixed(2)}x (${pos.isHealthy ? 'Healthy' : 'At risk'})`;

        setResult({
          kind: 'repay',
          txHash: clean,
          vaultAddress: receipt.to,
          eventName: matched.name,
          recipient: user,
          payoutFormatted: `${ethers.formatEther(repaidZusd)} zUSD burned`,
          unlockedTazFormatted: `${(Number(unlockedZat) / 1e8).toFixed(4)} TAZ unlocked`,
          releaseId: `#${releaseId}`,
          releaseAddressHash,
          positionHealthFormatted: healthLabel,
          recipientBnb: ethers.formatEther(bnbBal),
          recipientZusd: ethers.formatEther(zUsdBal),
        });
        return;
      }

      const nullifier = String(matched.args.nullifier);
      const signerCount = Number(matched.args.signerCount);
      if (signerCount < 2) {
        throw new Error(`Quorum check failed: signerCount=${signerCount} < 2`);
      }
      const isSettled = Boolean(await vault.settledNullifiers(nullifier));
      if (!isSettled) {
        throw new Error(`Nullifier ${nullifier} is not marked settled on-chain`);
      }
      const recipient = String(matched.args.recipient);

      const [bnbBal, zUsdBal] = await Promise.all([
        provider.getBalance(recipient),
        zUsd.balanceOf(recipient),
      ]);

      const rawPayout =
        matched.name === 'GasRefueled' ? matched.args.gasWei : matched.args.mintedZusd;
      const unit = matched.name === 'GasRefueled' ? 'tBNB' : 'zUSD';

      setResult({
        kind: 'settlement',
        txHash: clean,
        vaultAddress: receipt.to,
        eventName: matched.name,
        zcashTxid: String(matched.args.zcashTxid),
        nullifier,
        nullifierSettledOnChain: isSettled,
        recipient,
        signerCount,
        payoutFormatted: `${ethers.formatEther(rawPayout)} ${unit}`,
        recipientBnb: ethers.formatEther(bnbBal),
        recipientZusd: ethers.formatEther(zUsdBal),
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'RPC inspection failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="panel panel-stack">
      <h2>Live Proof Inspector</h2>
      <p>
        Verify any ZecFuel settlement or zUSD repayment directly against BSC Testnet RPC: bytecode
        check, 2-of-3 quorum signer count, immutable nullifier state, collateral release status,
        and live balances.
      </p>

      {LIVE_PROOF_RECORD.status === 'pending_funding_checkpoint' ? (
        <div className="notice notice-accent">{LIVE_PROOF_RECORD.note}</div>
      ) : (
        <div className="notice notice-verified">
          Live NU8 + BSC Testnet settlements:{' '}
          <a
            href={`${ZCASH_NU8_EXPLORER}/tx/${LIVE_PROOF_RECORD.zcashTxid}`}
            target="_blank"
            rel="noreferrer"
          >
            Zcash NU8 Tx 1
          </a>
          {' | '}
          <a
            href={`${BSC_TESTNET_EXPLORER}/tx/${LIVE_PROOF_RECORD.bscGasTxHash}`}
            target="_blank"
            rel="noreferrer"
          >
            Mode 0 Gas Refuel Tx
          </a>
          {' | '}
          <a
            href={`${ZCASH_NU8_EXPLORER}/tx/${LIVE_PROOF_RECORD.creditZcashTxid}`}
            target="_blank"
            rel="noreferrer"
          >
            Zcash NU8 Tx 2
          </a>
          {' | '}
          <a
            href={`${BSC_TESTNET_EXPLORER}/tx/${LIVE_PROOF_RECORD.bscCreditTxHash}`}
            target="_blank"
            rel="noreferrer"
          >
            Mode 1 zUSD Credit Tx
          </a>
          {' | '}
          <a
            href={`${BSC_TESTNET_EXPLORER}/tx/${LIVE_PROOF_RECORD.bscRepayTxHash}`}
            target="_blank"
            rel="noreferrer"
          >
            Repay &amp; Release Tx
          </a>
        </div>
      )}

      <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
        <button
          type="button"
          className="btn-secondary"
          disabled={loading}
          onClick={() => {
            setTxHashInput(LIVE_PROOF_RECORD.bscGasTxHash);
            void inspectTransaction(LIVE_PROOF_RECORD.bscGasTxHash);
          }}
        >
          Load Mode 0: Gas Refuel (0.005 tBNB)
        </button>
        <button
          type="button"
          className="btn-secondary"
          disabled={loading || !LIVE_PROOF_RECORD.bscCreditTxHash}
          onClick={() => {
            setTxHashInput(LIVE_PROOF_RECORD.bscCreditTxHash);
            void inspectTransaction(LIVE_PROOF_RECORD.bscCreditTxHash);
          }}
        >
          Load Mode 1: zUSD Credit Line
        </button>
        <button
          type="button"
          className="btn-secondary"
          disabled={loading || !LIVE_PROOF_RECORD.bscRepayTxHash}
          onClick={() => {
            setTxHashInput(LIVE_PROOF_RECORD.bscRepayTxHash);
            void inspectTransaction(LIVE_PROOF_RECORD.bscRepayTxHash);
          }}
        >
          Load Repay &amp; Release (0.252 zUSD)
        </button>
      </div>

      <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
        <input
          className="input mono"
          style={{ flex: '1 1 360px' }}
          placeholder="0x... BSC Testnet settlement tx hash"
          value={txHashInput}
          onChange={(e) => setTxHashInput(e.target.value)}
        />
        <button
          type="button"
          className="btn-primary"
          disabled={loading}
          onClick={() => inspectTransaction(txHashInput)}
        >
          {loading ? 'Querying RPC...' : 'Verify On-Chain Proof'}
        </button>
      </div>

      {errorMsg && <div className="notice notice-danger">{errorMsg}</div>}

      {result && (
        <div>
          <div className="kv-row">
            <span className="kv-key">Vault contract</span>
            <span className="kv-val mono">
              <a
                href={`${BSC_TESTNET_EXPLORER}/address/${result.vaultAddress}`}
                target="_blank"
                rel="noreferrer"
              >
                {result.vaultAddress}
              </a>
            </span>
          </div>
          <div className="kv-row">
            <span className="kv-key">On-chain event</span>
            <span className="kv-val">{result.eventName}</span>
          </div>
          {result.kind === 'settlement' ? (
            <>
              <div className="kv-row">
                <span className="kv-key">Watchtower quorum count</span>
                <span className="kv-val">{result.signerCount} of 3 verified</span>
              </div>
              <div className="kv-row">
                <span className="kv-key">Immutable nullifier recorded</span>
                <span className="kv-val">
                  {result.nullifierSettledOnChain ? 'True (replay blocked)' : 'False'}
                </span>
              </div>
              <div className="kv-row">
                <span className="kv-key">Zcash NU8 txid</span>
                <span className="kv-val mono">{result.zcashTxid}</span>
              </div>
            </>
          ) : (
            <>
              <div className="kv-row">
                <span className="kv-key">Collateral release ID</span>
                <span className="kv-val">{result.releaseId}</span>
              </div>
              <div className="kv-row">
                <span className="kv-key">Shielded TAZ unlocked</span>
                <span className="kv-val">{result.unlockedTazFormatted}</span>
              </div>
              <div className="kv-row">
                <span className="kv-key">Post-repay position health</span>
                <span className="kv-val">{result.positionHealthFormatted}</span>
              </div>
              <div className="kv-row">
                <span className="kv-key">Zcash release address hash</span>
                <span className="kv-val mono">{result.releaseAddressHash}</span>
              </div>
            </>
          )}
          <div className="kv-row">
            <span className="kv-key">
              {result.kind === 'settlement' ? 'Recipient address' : 'Borrower address'}
            </span>
            <span className="kv-val mono">
              <a
                href={`${BSC_TESTNET_EXPLORER}/address/${result.recipient}`}
                target="_blank"
                rel="noreferrer"
              >
                {result.recipient}
              </a>
            </span>
          </div>
          <div className="kv-row">
            <span className="kv-key">
              {result.kind === 'settlement' ? 'Settlement payout' : 'Repaid & burned'}
            </span>
            <span className="kv-val">{result.payoutFormatted}</span>
          </div>
          <div className="kv-row">
            <span className="kv-key">Current recipient balances</span>
            <span className="kv-val">
              {result.recipientBnb} tBNB / {result.recipientZusd} zUSD
            </span>
          </div>
        </div>
      )}

      <div className="divider" />
      <div>
        <span className="field-label">Judge CLI command (pinned canonical vault)</span>
        <div className="notice mono">
          node scripts/verify-receipt.mjs{' '}
          {result?.zcashTxid || LIVE_PROOF_RECORD.zcashTxid}{' '}
          {result?.txHash || LIVE_PROOF_RECORD.bscGasTxHash}{' '}
          --vault {LIVE_PROOF_RECORD.vaultAddress}
        </div>
      </div>
    </div>
  );
}
