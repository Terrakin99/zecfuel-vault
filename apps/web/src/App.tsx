import { useState } from 'react';
import { VaultConsole } from './components/VaultConsole';
import { ProofInspector } from './components/ProofInspector';
import { PrivacyDiff } from './components/PrivacyDiff';
import { MainnetRheaTab } from './components/MainnetRheaTab';
import { SecurityModelTab } from './components/SecurityModelTab';

type TabId = 'console' | 'proofs' | 'diff' | 'mainnet' | 'security';

const TABS: { id: TabId; label: string }[] = [
  { id: 'console', label: 'Vault Console' },
  { id: 'proofs', label: 'Live Proof Inspector' },
  { id: 'diff', label: 'Privacy Diff' },
  { id: 'mainnet', label: 'Mainnet RHEA' },
  { id: 'security', label: 'Security & Model' },
];

export function App() {
  const [activeTab, setActiveTab] = useState<TabId>('console');

  return (
    <div>
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <span className="brand-name">ZecFuel Vault</span>
            <span className="brand-net">Zcash NU8 + BSC Testnet (97)</span>
          </div>
          <nav className="nav-tabs" aria-label="Workspace views">
            {TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                className="nav-tab"
                aria-selected={activeTab === tab.id}
                onClick={() => setActiveTab(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </nav>
        </div>
      </header>

      <main className="container">
        <div className="workspace-header">
          <div>
            <h1>Private BNB Gas &amp; zUSD Credit from Shielded ZEC</h1>
            <p className="workspace-subtitle">
              Send shielded TAZ from Noir Wallet v2.3.0 to fund a zero-history BSC wallet or mint
              ZEC-backed zUSD via a 2-of-3 EIP-712 watchtower quorum.
            </p>
          </div>
        </div>

        {activeTab === 'console' && (
          <VaultConsole onOpenProofs={() => setActiveTab('proofs')} />
        )}
        {activeTab === 'proofs' && <ProofInspector />}
        {activeTab === 'diff' && <PrivacyDiff />}
        {activeTab === 'mainnet' && <MainnetRheaTab />}
        {activeTab === 'security' && <SecurityModelTab />}
      </main>
    </div>
  );
}

export default App;
