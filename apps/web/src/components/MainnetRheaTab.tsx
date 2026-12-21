import { useState } from 'react';
import {
  RHEA_BSC_PARAMS,
  createMainnetRheaBridge,
  createNoirAdapter,
} from '../lib/noirRhea';

export function MainnetRheaTab() {
  const [status, setStatus] = useState<string>('Ready to inspect Mainnet RHEA routing');
  const [lendingConfigInfo, setLendingConfigInfo] = useState<string>('');
  const [busy, setBusy] = useState<boolean>(false);

  async function inspectMainnetBridge() {
    setBusy(true);
    setStatus('Loading @rhea-finance/zcash-wallet-adapter/lending config...');
    try {
      const adapter = createNoirAdapter('mainnet');
      const bridge = createMainnetRheaBridge(adapter);
      const cfg = await bridge.loadLendingConfig();
      setLendingConfigInfo(
        `Loaded RHEA multichain lending config (${Object.keys(cfg || {}).length} top-level keys).`
      );
      setStatus('Mainnet RHEA SwapClient and CrossChainLendingBridge initialized cleanly.');
    } catch (err) {
      setStatus(
        err instanceof Error
          ? `RHEA config check note: ${err.message}`
          : 'Unable to reach RHEA mainnet API from browser'
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="panel panel-stack">
      <h2>Mainnet RHEA Routing &amp; Lending Mode</h2>
      <p>
        ZecFuel integrates all three @rhea-finance/zcash-wallet-adapter subpaths for production
        mainnet routing. Mainnet execution is kept strictly separate from Live NU8 Testnet proofs.
      </p>

      <div className="notice notice-accent">
        Mainnet RHEA Mode is a routing and configuration view. No mainnet transactions are faked or
        pre-populated here.
      </div>

      <div>
        <div className="kv-row">
          <span className="kv-key">Noir Wallet entrypoint</span>
          <span className="kv-val mono">@rhea-finance/zcash-wallet-adapter/noir-wallet</span>
        </div>
        <div className="kv-row">
          <span className="kv-key">Swap aggregation entrypoint</span>
          <span className="kv-val mono">
            @rhea-finance/zcash-wallet-adapter/aggregation (SwapClient)
          </span>
        </div>
        <div className="kv-row">
          <span className="kv-key">Cross-chain lending entrypoint</span>
          <span className="kv-val mono">
            @rhea-finance/zcash-wallet-adapter/lending (createNoirCrossChainLendingBridge)
          </span>
        </div>
        <div className="kv-row">
          <span className="kv-key">RHEA BSC Chain ID export</span>
          <span className="kv-val mono">{String(RHEA_BSC_PARAMS.chainId)}</span>
        </div>
        <div className="kv-row">
          <span className="kv-key">RHEA BSC USDT contract export</span>
          <span className="kv-val mono">{RHEA_BSC_PARAMS.usdtAddress}</span>
        </div>
        <div className="kv-row">
          <span className="kv-key">USDT decimals</span>
          <span className="kv-val">{String(RHEA_BSC_PARAMS.usdtDecimals)}</span>
        </div>
      </div>

      <div>
        <button
          type="button"
          className="btn-primary"
          disabled={busy}
          onClick={inspectMainnetBridge}
        >
          {busy ? 'Checking RHEA SDK...' : 'Initialize Mainnet RHEA Bridge'}
        </button>
      </div>

      <div className="notice">{status}</div>
      {lendingConfigInfo && <div className="notice notice-verified">{lendingConfigInfo}</div>}
    </div>
  );
}
