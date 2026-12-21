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
              Prevents single-relayer compromise. Upgrade path replaces quorum with a Halo2 or
              Ironwood ZK light-client proof verified on BNB Chain.
            </td>
          </tr>
          <tr>
            <td>Replay &amp; Rate Caps</td>
            <td>
              settledNullifiers[bytes32] blocks duplicate claims; epochGasCap and epochMintCap
              limit hourly outflow.
            </td>
            <td>
              Owner can pause or rotate watchtowers in emergencies; production deployment moves
              admin controls to a timelocked multisig.
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
