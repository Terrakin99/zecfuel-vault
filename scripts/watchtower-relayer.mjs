import { ethers } from 'ethers';

export const EIP712_TYPES = {
  SettlementAttestation: [
    { name: 'zcashTxid', type: 'bytes32' },
    { name: 'recipient', type: 'address' },
    { name: 'amountZat', type: 'uint256' },
    { name: 'mode', type: 'uint8' },
    { name: 'memoHash', type: 'bytes32' },
    { name: 'nonce', type: 'uint256' },
    { name: 'deadline', type: 'uint256' },
  ],
};

export function normalizeZcashTxid(txid) {
  const clean = txid.trim().toLowerCase().replace(/^0x/, '');
  if (!/^[0-9a-f]{64}$/.test(clean)) {
    throw new Error(`Invalid 32-byte Zcash txid: ${txid}`);
  }
  return `0x${clean}`;
}

export function computeDerivedMemoHash({ recipient, derivedPubKey, derivedSignature }) {
  return ethers.keccak256(
    ethers.AbiCoder.defaultAbiCoder().encode(
      ['string', 'address', 'string', 'string'],
      ['ZECFUEL:', ethers.getAddress(recipient), derivedPubKey, derivedSignature]
    )
  );
}

export function buildDomain(chainId, verifyingContract) {
  return {
    name: 'ZecFuelCreditVault',
    version: '1',
    chainId: BigInt(chainId),
    verifyingContract: ethers.getAddress(verifyingContract),
  };
}

export async function signSettlementQuorum({
  chainId,
  verifyingContract,
  attestation,
  watchtowerWallets,
}) {
  const domain = buildDomain(chainId, verifyingContract);
  const signedPairs = await Promise.all(
    watchtowerWallets.map(async (wallet) => {
      const signature = await wallet.signTypedData(domain, EIP712_TYPES, attestation);
      return {
        address: ethers.getAddress(wallet.address),
        signature,
      };
    })
  );

  const seen = new Set();
  for (const p of signedPairs) {
    const key = p.address.toLowerCase();
    if (seen.has(key)) {
      throw new Error(`Duplicate watchtower signer: ${p.address}`);
    }
    seen.add(key);
  }

  // Contract enforces strictly ascending signer addresses to prevent duplicate signer replay.
  signedPairs.sort((a, b) => a.address.toLowerCase().localeCompare(b.address.toLowerCase()));
  return signedPairs.map((p) => p.signature);
}
