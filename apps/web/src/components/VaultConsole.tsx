import { useEffect, useState } from 'react';
import { ethers } from 'ethers';
import {
  BSC_TESTNET_RPC,
  LIVE_PROOF_RECORD,
  NU8_LIGHTWALLETD,
  VALAR_FAUCET_URL,
  VAULT_SHIELDED_TAZ_ADDRESS,
} from '../data/liveProofs';
import { ZECFUEL_VAULT_ABI, ZEC_USD_ABI } from '../contracts/vaultAbi';
import { createNoirAdapter } from '../lib/noirRhea';

type VaultMode = 'gas' | 'credit';

interface LiveVaultTelemetry {
  zecPriceUsd: number;
  vaultBnb: string;
  zUsdSupply: string;
  epochGasRemaining: string;
  releaseCount: number;
  paused: boolean;
  source: 'rpc' | 'fallback';
}

interface VaultConsoleProps {
  onOpenProofs?: () => void;
}

interface FreshWalletState {
  address: string;
  privateKey: string;
  txCount: number | null;
  balanceBnb: string | null;
  checking: boolean;
  rpcError: string | null;
}

export function VaultConsole({ onOpenProofs }: VaultConsoleProps) {
  const [mode, setMode] = useState<VaultMode>('gas');
  const [amountTaz, setAmountTaz] = useState<string>('0.05');
  const ltvPercent = 60;
  const [freshWallet, setFreshWallet] = useState<FreshWalletState | null>(null);
  const [showKey, setShowKey] = useState<boolean>(false);
  const [telemetry, setTelemetry] = useState<LiveVaultTelemetry>({
    zecPriceUsd: 42,
    vaultBnb: '...',
    zUsdSupply: '...',
    epochGasRemaining: '...',
    releaseCount: 0,
    paused: false,
    source: 'fallback',
  });

  useEffect(() => {
    let active = true;
    async function loadVaultTelemetry() {
      try {
        const provider = new ethers.JsonRpcProvider(BSC_TESTNET_RPC, 97);
        const vault = new ethers.Contract(LIVE_PROOF_RECORD.vaultAddress, ZECFUEL_VAULT_ABI, provider);
        const zUsd = new ethers.Contract(LIVE_PROOF_RECORD.zUsdAddress, ZEC_USD_ABI, provider);
        const [price8, vaultBal, totalSupply, gasCap, epochDur, relCount, isPaused] =
          await Promise.all([
            vault.zecPriceUsd8(),
            provider.getBalance(LIVE_PROOF_RECORD.vaultAddress),
            zUsd.totalSupply(),
            vault.epochGasCap(),
            vault.EPOCH_DURATION(),
            vault.releaseCounter(),
            vault.paused(),
          ]);
        const currentEpoch = BigInt(Math.floor(Date.now() / 1000)) / BigInt(epochDur);
        const spent = BigInt(await vault.epochGasSpent(currentEpoch));
        const cap = BigInt(gasCap);
        const remaining = cap > spent ? cap - spent : 0n;
        if (!active) return;
        setTelemetry({
          zecPriceUsd: Number(price8) / 1e8,
          vaultBnb: `${Number(ethers.formatEther(vaultBal)).toFixed(4)} tBNB`,
          zUsdSupply: `${Number(ethers.formatEther(totalSupply)).toFixed(3)} zUSD`,
          epochGasRemaining: `${Number(ethers.formatEther(remaining)).toFixed(4)} / ${Number(ethers.formatEther(cap)).toFixed(2)} tBNB`,
          releaseCount: Number(relCount),
          paused: Boolean(isPaused),
          source: 'rpc',
        });
      } catch {
        // Keep safe fallback if public testnet RPC throttles
      }
    }
    void loadVaultTelemetry();
    return () => {
      active = false;
    };
  }, []);

  const [noirStatus, setNoirStatus] = useState<string>('Not connected');
  const [shieldedBalance, setShieldedBalance] = useState<string>('0.0000');
  const [transparentBalance, setTransparentBalance] = useState<string>('0.0000');
  const [derivedBinding, setDerivedBinding] = useState<{
    signature: string;
    publicKey: string;
    memoHash: string;
  } | null>(null);
  const [txResult, setTxResult] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [busy, setBusy] = useState<boolean>(false);

  const parsedTaz = Math.max(0, Number.parseFloat(amountTaz) || 0);
  // Contract gasDripWeiPerZat = 1 gwei/zat => 0.01 TAZ = 0.001 tBNB (0.1x), capped at 0.05 tBNB
  const estimatedGasBnb = Math.min(parsedTaz * 0.1, 0.05).toFixed(4);
  const zecUsdPrice = telemetry.zecPriceUsd;
  const estimatedZusd = ((parsedTaz * zecUsdPrice * ltvPercent) / 100).toFixed(2);
  const healthFactor = ltvPercent > 0 ? ((75 / ltvPercent) * 1.0).toFixed(2) : '0.00';

  async function generateZeroHistoryWallet() {
    setErrorMsg('');
    const wallet = ethers.Wallet.createRandom();
    setFreshWallet({
      address: wallet.address,
      privateKey: wallet.privateKey,
      txCount: null,
      balanceBnb: null,
      checking: true,
      rpcError: null,
    });
    setDerivedBinding(null);

    try {
      const provider = new ethers.JsonRpcProvider(BSC_TESTNET_RPC, 97);
      const [txCount, bal] = await Promise.all([
        provider.getTransactionCount(wallet.address),
        provider.getBalance(wallet.address),
      ]);
      setFreshWallet({
        address: wallet.address,
        privateKey: wallet.privateKey,
        txCount,
        balanceBnb: ethers.formatEther(bal),
        checking: false,
        rpcError: null,
      });
    } catch {
      setFreshWallet({
        address: wallet.address,
        privateKey: wallet.privateKey,
        txCount: null,
        balanceBnb: null,
        checking: false,
        rpcError: 'BSC Testnet RPC unavailable',
      });
    }
  }

  async function connectNoirWallet() {
    setErrorMsg('');
    setBusy(true);
    try {
      const adapter = createNoirAdapter('testnet');
      const detected = await adapter.detect();
      if (!detected) {
        setNoirStatus('Noir Wallet v2.3.0 extension not detected in this browser');
        return;
      }
      await adapter.connect();
      const bal = await adapter.getBalance();
      setShieldedBalance(bal.shielded || '0.0000');
      setTransparentBalance(bal.transparent || '0.0000');
      setNoirStatus(`Connected (NU8 Testnet via ${NU8_LIGHTWALLETD})`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to connect Noir Wallet');
    } finally {
      setBusy(false);
    }
  }

  async function bindFreshAddressWithDerivedKey() {
    if (!freshWallet) {
      setErrorMsg('Generate a fresh BSC wallet first.');
      return;
    }
    setErrorMsg('');
    setBusy(true);
    try {
      const adapter = createNoirAdapter('testnet');
      const detected = await adapter.detect();
      if (!detected) {
        setErrorMsg('Load Noir Wallet v2.3.0 in Edge to sign with derived mode.');
        return;
      }
      await adapter.connect();
      const payload = `ZECFUEL_BIND:${freshWallet.address}:${mode}:${amountTaz}`;
      const signed = await adapter.signMessage(payload, { signingMode: 'derived' });
      const memoHash = ethers.keccak256(
        ethers.AbiCoder.defaultAbiCoder().encode(
          ['string', 'address', 'string', 'string'],
          ['ZECFUEL:', ethers.getAddress(freshWallet.address), signed.publicKey, signed.signature]
        )
      );
      setDerivedBinding({
        signature: signed.signature,
        publicKey: signed.publicKey,
        memoHash,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Derived signing failed');
    } finally {
      setBusy(false);
    }
  }

  async function sendShieldedTaz() {
    if (!freshWallet || !derivedBinding) {
      setErrorMsg('Generate a zero-history wallet and sign the derived binding first.');
      return;
    }
    setErrorMsg('');
    setBusy(true);
    try {
      const adapter = createNoirAdapter('testnet');
      await adapter.connect();
      const memo = JSON.stringify({
        v: 1,
        mode,
        recipient: freshWallet.address,
        memoHash: derivedBinding.memoHash,
      });
      const txid = await adapter.signAndSendTransaction({
        to: VAULT_SHIELDED_TAZ_ADDRESS,
        amount: amountTaz,
        memo,
        fundingSource: 'shielded',
      });
      setTxResult(txid);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Shielded transaction failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid-2">
      <section className="panel panel-stack">
        <h2>Shielded ZEC to BSC Settlement</h2>
        <p>
          Fund a fresh BNB Smart Chain address from your Orchard shielded balance without linking
          your transparent Zcash address or CEX history.
        </p>

        <div>
          <span className="field-label">Settlement flow</span>
          <div className="segmented" role="group" aria-label="Settlement flow">
            <button
              type="button"
              aria-pressed={mode === 'gas'}
              onClick={() => {
                setMode('gas');
                setDerivedBinding(null);
              }}
            >
              Zero-History Gas Refuel (tBNB)
            </button>
            <button
              type="button"
              aria-pressed={mode === 'credit'}
              onClick={() => {
                setMode('credit');
                setDerivedBinding(null);
              }}
            >
              ZEC-Backed zUSD Credit Line
            </button>
          </div>
        </div>

        <div>
          <label className="field-label" htmlFor="taz-amount">
            Shielded TAZ deposit amount (NU8 Testnet)
          </label>
          <input
            id="taz-amount"
            className="input"
            type="number"
            step="0.01"
            min="0.005"
            max="1"
            value={amountTaz}
            onChange={(e) => {
              setAmountTaz(e.target.value);
              setDerivedBinding(null);
            }}
          />
        </div>

        {mode === 'credit' && (
          <div className="notice">
            Fixed contract LTV: {ltvPercent}% of ${zecUsdPrice.toFixed(2)} on-chain reference ZEC
            price (75% liquidation threshold, 1.25x initial health factor).
          </div>
        )}

        <div className="divider" />

        <div>
          <div className="kv-row">
            <span className="kv-key">Funding source</span>
            <span className="kv-val">Orchard shielded pool (fundingSource: shielded)</span>
          </div>
          <div className="kv-row">
            <span className="kv-key">Destination chain</span>
            <span className="kv-val">BSC Testnet (Chain ID 97)</span>
          </div>
          {mode === 'gas' ? (
            <div className="kv-row">
              <span className="kv-key">Estimated tBNB gas drip</span>
              <span className="kv-val">{estimatedGasBnb} tBNB</span>
            </div>
          ) : (
            <>
              <div className="kv-row">
                <span className="kv-key">Estimated zUSD credit minted</span>
                <span className="kv-val">{estimatedZusd} zUSD</span>
              </div>
              <div className="kv-row">
                <span className="kv-key">Projected health factor (75% liq.)</span>
                <span className="kv-val">{healthFactor}x</span>
              </div>
            </>
          )}
        </div>

        <div className="notice notice-accent">
          NU8 Testnet rule: drip TAZ from{' '}
          <a href={VALAR_FAUCET_URL} target="_blank" rel="noreferrer">
            Valar Faucet
          </a>{' '}
          and sync Noir Wallet v2.3.0 against <span className="mono">{NU8_LIGHTWALLETD}</span>.
        </div>

        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn-secondary"
            disabled={busy}
            onClick={connectNoirWallet}
          >
            Connect Noir Wallet
          </button>
          <button
            type="button"
            className="btn-secondary"
            disabled={busy || !freshWallet}
            onClick={bindFreshAddressWithDerivedKey}
          >
            Sign Derived Binding
          </button>
          <button
            type="button"
            className="btn-primary"
            disabled={busy || !freshWallet || !derivedBinding}
            onClick={sendShieldedTaz}
          >
            Send Shielded TAZ
          </button>
          {onOpenProofs && (
            <button
              type="button"
              className="btn-secondary"
              onClick={onOpenProofs}
            >
              No Noir Extension? Verify Live Proofs -&gt;
            </button>
          )}
        </div>

        <div className="divider" />

        <div>
          <span className="field-label">
            Live BSC Testnet Vault State ({telemetry.source === 'rpc' ? 'RPC verified' : 'loading'})
          </span>
          <div className="kv-row">
            <span className="kv-key">Vault status / releases</span>
            <span className="kv-val">
              {telemetry.paused ? 'Paused' : 'Active'} ({telemetry.releaseCount} release
              {telemetry.releaseCount === 1 ? '' : 's'})
            </span>
          </div>
          <div className="kv-row">
            <span className="kv-key">On-chain ZEC reference price</span>
            <span className="kv-val">${telemetry.zecPriceUsd.toFixed(2)} USD</span>
          </div>
          <div className="kv-row">
            <span className="kv-key">Vault gas liquidity / zUSD supply</span>
            <span className="kv-val">
              {telemetry.vaultBnb} / {telemetry.zUsdSupply}
            </span>
          </div>
          <div className="kv-row">
            <span className="kv-key">Hourly epoch gas cap remaining</span>
            <span className="kv-val">{telemetry.epochGasRemaining}</span>
          </div>
        </div>

        {errorMsg && <div className="notice notice-danger">{errorMsg}</div>}
        {txResult && (
          <div className="notice notice-verified">
            Shielded NU8 transaction submitted: <span className="mono">{txResult}</span>
          </div>
        )}
      </section>

      <section className="panel panel-stack">
        <h2>Zero-History BSC Burner Wallet</h2>
        <p>
          Create a fresh EVM keypair in your browser and verify on BSC Testnet RPC that it has zero
          prior transactions before receiving shielded gas or credit.
        </p>

        <div>
          <button
            type="button"
            className="btn-secondary"
            onClick={generateZeroHistoryWallet}
          >
            Generate Fresh BSC Wallet
          </button>
        </div>

        {freshWallet ? (
          <div>
            <div className="kv-row">
              <span className="kv-key">Recipient address</span>
              <span className="kv-val mono">{freshWallet.address}</span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Live BSC Testnet nonce (txCount)</span>
              <span className="kv-val">
                {freshWallet.checking
                  ? 'Checking RPC...'
                  : freshWallet.rpcError
                    ? freshWallet.rpcError
                    : String(freshWallet.txCount)}
              </span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Live tBNB balance</span>
              <span className="kv-val">
                {freshWallet.checking
                  ? 'Checking RPC...'
                  : freshWallet.rpcError
                    ? freshWallet.rpcError
                    : `${freshWallet.balanceBnb} tBNB`}
              </span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Ephemeral private key (local only)</span>
              <span className="kv-val">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setShowKey((prev) => !prev)}
                >
                  {showKey ? 'Hide key' : 'Reveal key'}
                </button>
              </span>
            </div>
            {showKey && (
              <div className="notice mono" style={{ marginTop: '8px' }}>
                {freshWallet.privateKey}
              </div>
            )}
          </div>
        ) : (
          <div className="notice">
            No burner address generated yet. Click Generate Fresh BSC Wallet to create one locally.
          </div>
        )}

        <div className="divider" />

        <h3>Noir Wallet Session</h3>
        <div>
          <div className="kv-row">
            <span className="kv-key">Wallet status</span>
            <span className="kv-val">{noirStatus}</span>
          </div>
          <div className="kv-row">
            <span className="kv-key">Shielded TAZ</span>
            <span className="kv-val">{shieldedBalance} TAZ</span>
          </div>
          <div className="kv-row">
            <span className="kv-key">Transparent TAZ</span>
            <span className="kv-val">{transparentBalance} TAZ</span>
          </div>
          <div className="kv-row">
            <span className="kv-key">Derived binding hash</span>
            <span className="kv-val mono">
              {derivedBinding ? derivedBinding.memoHash : 'Not signed yet'}
            </span>
          </div>
        </div>
      </section>
    </div>
  );
}
