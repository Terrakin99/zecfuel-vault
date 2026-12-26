export function SecurityModelTab() {
  return (
    <div className="panel panel-stack">
      <h2>Security &amp; Threat Model</h2>
      <p>
        Candid trust boundaries for the ZecFuel Vault hackathon architecture, covering what stays
        shielded, what watchtowers observe, and how the bridge upgrades to trustless ZK proofs.
      </p>

      <table className="data-table">
        <thead>
          <tr>
            <th>Layer</th>
            <th>Current Guarantee</th>
            <th>Trust Assumption / Upgrade Path</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Zcash Shielded Pool (Orchard)</td>
            <td>Sender address, total balance, and note graph stay completely hidden on Zcash.</td>
            <td>Uses Noir Wallet v2.3.0 with fundingSource: shielded and derived key binding.</td>
          </tr>
          <tr>
            <td>Watchtower UFVK Visibility</td>
            <td>
              Watchtowers hold the vault Unified Full Viewing Key to detect incoming deposits and
              read the destination 0x memo.
            </td>
            <td>
              Watchtowers cannot spend vault ZEC. They see incoming deposit amounts and target 0x
              addresses.
            </td>
          </tr>
          <tr>
            <td>2-of-3 EIP-712 Quorum</td>
            <td>
              Contract requires at least 2 distinct watchtower signatures sorted strictly by address
              over domain-separated typed data.
            </td>
            <td>
              Testnet MVP note: CLI settlement scripts load the 2-of-3 testnet keys from one
              operator environment with a CLI-supplied Zcash txid (no standalone lightwalletd daemon
              yet; Noir Wallet derived key binding runs in-browser). Mainnet separates operators and
              upgrades to a Halo2 or Ironwood ZK light-client proof verified on BNB Chain.
            </td>
          </tr>
          <tr>
            <td>Replay, Rate Caps &amp; Admin Scope</td>
            <td>
              settledNullifiers[bytes32] and settledZcashTxids[bytes32] permanently block duplicate
              or cross-mode claims; epochGasCap and epochMintCap cap hourly outflow.
            </td>
            <td>
              Testnet single-EOA owner controls setPaused, updateWatchtowers, withdrawExcessGas, and
              manual setZecPriceUsd8. LIQUIDATION_THRESHOLD_BPS (75% LTV) is view-only in
              getPosition() on testnet; mainnet adds an oracle feed, timelocked multisig, and
              on-chain liquidation/auction settlement.
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
