export const BSC_TESTNET_RPC = 'https://data-seed-prebsc-1-s1.bnbchain.org:8545';
export const BSC_TESTNET_EXPLORER = 'https://testnet.bscscan.com';
export const ZCASH_NU8_EXPLORER = 'https://testnet.zcashblockexplorer.com';
export const NU8_LIGHTWALLETD = 'testnet.zec.rocks:443';
export const VALAR_FAUCET_URL = 'https://faucet.testnet.valargroup.dev';

// Live NU8 Testnet shielded address from Noir Wallet v2.3.0
export const VAULT_SHIELDED_TAZ_ADDRESS =
  'utest13kcwcn4pymnd59n8wn6w2wqrm27rs4u2pq2gq5lwuyl0m8mgzg0escpudeeulh8ggs5n059rd0l9cv8xslaqkyxsctlts9hek8qr5s84dq8g84tejjhd23ecxu04qz3amspscpn3xxucs2cvs97l6k04kspkqpdc28mq02cla5ead9r4';

export interface LiveProofRecord {
  status: 'pending_funding_checkpoint' | 'settled_live';
  network: string;
  chainId: number;
  vaultAddress: string;
  zUsdAddress: string;
  zcashTxid: string;
  creditZcashTxid: string;
  bscGasTxHash: string;
  bscCreditTxHash: string;
  bscRepayTxHash: string;
  recipientAddress: string;
  note: string;
}

export const LIVE_PROOF_RECORD: LiveProofRecord = {
  status: 'settled_live',
  network: 'Zcash NU8 Testnet (branch 0x42e13092) -> BSC Testnet (Chain ID 97)',
  chainId: 97,
  vaultAddress: '0xdF776Ba54702C630a0D5Ef2d243Bf7D2C449d9c6',
  zUsdAddress: '0x989a630F70a91636e8c6FA7D53ef47bAC8fD18FF',
  zcashTxid: '454e1ca986611084b1d75ac91d7a0a209d9d4b0146d5955c9e05a744434bf8f0',
  creditZcashTxid: '380da67d371ebf9d6b218a487bfc0e0a125d0baff2f5244089226cda501e5ed5',
  bscGasTxHash: '0x2ad7bbad5515436da63bbaf9ac612eaeb76535137b4f492d09b07ce1b5a46db8',
  bscCreditTxHash: '0x648f64c7748a5607403d3ef8c14310d5eb9218795b38fc70d45c22d6cf439231',
  bscRepayTxHash: '0x8965d58aafba31747e188cc80f0bcf4bda6bd0debd4bd1e84e85867692e0f18e',
  recipientAddress: '0xcdABbdC8f981B04F5cd8ff0D0AE23f6E8d1E5267',
  note: 'Both Mode 0 Gas Refuel (0.005 tBNB to txCount 0) and Mode 1 zUSD Credit Line (0.504 zUSD minted, 0.252 zUSD repaid with CollateralReleaseRequested) are settled live via 2-of-3 EIP-712 watchtower quorum on BSC Testnet.',
};
