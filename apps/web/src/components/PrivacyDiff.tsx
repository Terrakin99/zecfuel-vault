export function PrivacyDiff() {
  return (
    <div className="panel panel-stack">
      <h2>CEX Funding vs. ZecFuel Privacy Graph</h2>
      <p>
        Side-by-side comparison of what a public chain observer and clustering analytics see when
        funding a brand-new BNB Smart Chain address.
      </p>

      <table className="data-table">
        <thead>
          <tr>
            <th>Observation Vector</th>
            <th>Standard CEX Withdrawal</th>
            <th>ZecFuel Shielded Settlement</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Source identity on public ledger</td>
            <td>
              <span className="status-cell status-bad">Exposed</span> Hot wallet tag links to KYC
              account withdrawal logs
            </td>
            <td>
              <span className="status-cell status-ok">Shielded</span> Orchard pool hides sender
              address, note value, and history
            </td>
          </tr>
          <tr>
            <td>Address binding proof</td>
            <td>
              <span className="status-cell status-bad">Off-chain</span> Exchange database maps
              identity directly to 0x address
            </td>
            <td>
              <span className="status-cell status-ok">Derived</span> NoirWallet signingMode:
              derived binds 0x without primary t1 key
            </td>
          </tr>
          <tr>
            <td>Initial BNB wallet txCount</td>
            <td>
              <span className="status-cell status-warn">Clustered</span> Immediately linked to
              known exchange withdrawal batch
            </td>
            <td>
              <span className="status-cell status-ok">Zero-History</span> Fresh 0x starts at
              txCount 0 funded by vault quorum
            </td>
          </tr>
          <tr>
            <td>Cross-chain credit collateral</td>
            <td>
              <span className="status-cell status-bad">Public</span> Bridging transparent tokens
              exposes full collateral balance
            </td>
            <td>
              <span className="status-cell status-ok">Private</span> Shielded ZEC collateral backs
              zUSD with replay-safe nullifiers
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
