import { NoirZcashWalletAdapter } from '@rhea-finance/zcash-wallet-adapter/noir-wallet';
import {
  createNoirSwapClient,
  createNoirZcashExecutor,
  type NoirZcashSwapWallet,
} from '@rhea-finance/zcash-wallet-adapter/aggregation';
import {
  BSC_CHAIN_ID,
  BSC_USDT_ADDRESS,
  BSC_USDT_DECIMALS,
  createNoirCrossChainLendingBridge,
  getMultichainLendingConfig,
  type NoirZcashLendingWallet,
} from '@rhea-finance/zcash-wallet-adapter/lending';
import type { ZcashNetwork } from '@rhea-finance/zcash-wallet-adapter/core';

export const RHEA_BSC_PARAMS = {
  chainId: BSC_CHAIN_ID,
  usdtAddress: BSC_USDT_ADDRESS,
  usdtDecimals: BSC_USDT_DECIMALS,
};

export function createNoirAdapter(network: ZcashNetwork) {
  return new NoirZcashWalletAdapter({ network });
}

export function createMainnetRheaBridge(adapter: NoirZcashWalletAdapter) {
  const walletShim: NoirZcashSwapWallet & NoirZcashLendingWallet = {
    chainId: 'zcash:mainnet',
    get isConnected() {
      return adapter.isConnected;
    },
    signAndSendTransaction: (tx) => adapter.signAndSendTransaction(tx),
    getPublicKey: (opts) => adapter.getPublicKey(opts),
    signMessage: (msg, opts) => adapter.signMessage(msg, opts),
  };

  const zcashExecutor = createNoirZcashExecutor(walletShim, {
    fundingSource: 'shielded',
    signingMode: 'derived',
  });

  const swapClient = createNoirSwapClient({
    wallet: walletShim,
    zcash: {
      fundingSource: 'shielded',
      signingMode: 'derived',
    },
  });

  const lendingBridge = createNoirCrossChainLendingBridge(walletShim, {
    fundingSource: 'shielded',
    signingMode: 'derived',
  });

  return {
    zcashExecutor,
    swapClient,
    lendingBridge,
    loadLendingConfig: () => getMultichainLendingConfig(),
  };
}
