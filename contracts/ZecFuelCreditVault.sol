// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title ZecUSD
/// @notice Minimal testnet USD credit token minted and burned exclusively by ZecFuelCreditVault.
contract ZecUSD {
    string public constant name = "ZecFuel USD";
    string public constant symbol = "zUSD";
    uint8 public constant decimals = 18;

    address public immutable vault;
    uint256 public totalSupply;

    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    error OnlyVault();
    error InsufficientBalance();
    error InsufficientAllowance();
    error ZeroAddress();

    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);

    constructor(address _vault) {
        if (_vault == address(0)) revert ZeroAddress();
        vault = _vault;
    }

    modifier onlyVault() {
        if (msg.sender != vault) revert OnlyVault();
        _;
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        allowance[msg.sender][spender] = amount;
        emit Approval(msg.sender, spender, amount);
        return true;
    }

    function transfer(address to, uint256 amount) external returns (bool) {
        _transfer(msg.sender, to, amount);
        return true;
    }

    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        uint256 allowed = allowance[from][msg.sender];
        if (allowed != type(uint256).max) {
            if (allowed < amount) revert InsufficientAllowance();
            unchecked {
                allowance[from][msg.sender] = allowed - amount;
            }
        }
        _transfer(from, to, amount);
        return true;
    }

    function mint(address to, uint256 amount) external onlyVault {
        if (to == address(0)) revert ZeroAddress();
        totalSupply += amount;
        balanceOf[to] += amount;
        emit Transfer(address(0), to, amount);
    }

    function burnFromVault(address from, uint256 amount) external onlyVault {
        uint256 bal = balanceOf[from];
        if (bal < amount) revert InsufficientBalance();
        unchecked {
            balanceOf[from] = bal - amount;
            totalSupply -= amount;
        }
        emit Transfer(from, address(0), amount);
    }

    function _transfer(address from, address to, uint256 amount) internal {
        if (to == address(0)) revert ZeroAddress();
        uint256 bal = balanceOf[from];
        if (bal < amount) revert InsufficientBalance();
        unchecked {
            balanceOf[from] = bal - amount;
            balanceOf[to] += amount;
        }
        emit Transfer(from, to, amount);
    }
}

/// @title ZecFuelCreditVault
/// @notice Settles shielded ZEC (NU8 testnet TAZ) deposits via a 2-of-3 EIP-712 watchtower quorum
///         into either (0) zero-history tBNB gas refuels or (1) ZEC-backed zUSD credit lines.
contract ZecFuelCreditVault {
    uint8 public constant MODE_GAS_REFUEL = 0;
    uint8 public constant MODE_CREDIT_ZUSD = 1;
    uint256 public constant QUORUM_THRESHOLD = 2;
    uint256 public constant EPOCH_DURATION = 1 hours;
    uint256 public constant BPS_DENOMINATOR = 10_000;
    uint256 public constant MAX_LTV_BPS = 6_000; // 60% LTV
    uint256 public constant LIQUIDATION_THRESHOLD_BPS = 7_500; // 75%

    bytes32 public constant EIP712_DOMAIN_TYPEHASH =
        keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)");
    bytes32 public constant SETTLEMENT_TYPEHASH =
        keccak256(
            "SettlementAttestation(bytes32 zcashTxid,address recipient,uint256 amountZat,uint8 mode,bytes32 memoHash,uint256 nonce,uint256 deadline)"
        );

    struct SettlementAttestation {
        bytes32 zcashTxid;
        address recipient;
        uint256 amountZat;
        uint8 mode;
        bytes32 memoHash;
        uint256 nonce;
        uint256 deadline;
    }

    struct SettlementReceipt {
        bytes32 zcashTxid;
        address recipient;
        uint256 amountZat;
        uint8 mode;
        bytes32 memoHash;
        uint64 settledAt;
        uint256 payoutAmount;
        uint8 signerCount;
    }

    struct CreditPosition {
        uint256 collateralZat;
        uint256 debtZusd;
    }

    ZecUSD public immutable zUSD;
    address public owner;
    bool public paused;
    uint256 private _locked = 1;

    uint256 public zecPriceUsd8;
    uint256 public gasDripWeiPerZat = 1_000_000_000; // 1 gwei per zat (0.01 TAZ = 0.001 tBNB)
    uint256 public maxGasDripPerTx = 0.05 ether;
    uint256 public epochGasCap = 0.25 ether;
    uint256 public epochMintCap = 5_000 ether; // 5,000 zUSD per epoch
    uint256 public releaseCounter;

    address[3] public watchtowers;
    mapping(address => bool) public isWatchtower;
    mapping(bytes32 => bool) public settledNullifiers;
    mapping(bytes32 => bool) public settledZcashTxids;
    mapping(bytes32 => SettlementReceipt) public receipts;
    mapping(uint256 => uint256) public epochGasSpent;
    mapping(uint256 => uint256) public epochZusdMinted;
    mapping(address => CreditPosition) public positions;

    error OnlyOwner();
    error ContractPaused();
    error Reentrancy();
    error ZeroAddress();
    error InvalidWatchtowerSet();
    error InvalidMode();
    error InvalidAmount();
    error AttestationExpired();
    error NullifierAlreadySettled();
    error InsufficientQuorum();
    error InvalidSignatureOrder();
    error UnauthorizedWatchtower();
    error EpochCapExceeded();
    error InsufficientGasLiquidity();
    error GasTransferFailed();
    error InvalidRepayAmount();
    error InvalidPrice();

    event GasRefueled(
        bytes32 indexed nullifier,
        bytes32 indexed zcashTxid,
        address indexed recipient,
        uint256 amountZat,
        uint256 gasWei,
        bytes32 memoHash,
        uint8 signerCount
    );

    event CreditLineOpened(
        bytes32 indexed nullifier,
        bytes32 indexed zcashTxid,
        address indexed recipient,
        uint256 amountZat,
        uint256 mintedZusd,
        bytes32 memoHash,
        uint8 signerCount
    );

    event CollateralReleaseRequested(
        address indexed user,
        uint256 repaidZusd,
        uint256 unlockedZat,
        bytes32 indexed zcashReleaseAddressHash,
        uint256 indexed releaseId
    );

    event WatchtowersUpdated(address[3] newWatchtowers);
    event ZecPriceUpdated(uint256 newPriceUsd8);
    event CapsUpdated(uint256 newMaxGasDripPerTx, uint256 newEpochGasCap, uint256 newEpochMintCap);
    event PausedSet(bool isPaused);
    event GasLiquidityDeposited(address indexed sender, uint256 amountWei);

    modifier onlyOwner() {
        if (msg.sender != owner) revert OnlyOwner();
        _;
    }

    modifier whenNotPaused() {
        if (paused) revert ContractPaused();
        _;
    }

    modifier nonReentrant() {
        if (_locked != 1) revert Reentrancy();
        _locked = 2;
        _;
        _locked = 1;
    }

    constructor(address[3] memory initialWatchtowers, uint256 initialZecPriceUsd8) payable {
        if (initialZecPriceUsd8 == 0) revert InvalidPrice();
        owner = msg.sender;
        zecPriceUsd8 = initialZecPriceUsd8;
        _setWatchtowers(initialWatchtowers);
        zUSD = new ZecUSD(address(this));
        if (msg.value > 0) {
            emit GasLiquidityDeposited(msg.sender, msg.value);
        }
    }

    receive() external payable {
        emit GasLiquidityDeposited(msg.sender, msg.value);
    }

    function domainSeparator() public view returns (bytes32) {
        return keccak256(
            abi.encode(
                EIP712_DOMAIN_TYPEHASH,
                keccak256(bytes("ZecFuelCreditVault")),
                keccak256(bytes("1")),
                block.chainid,
                address(this)
            )
        );
    }

    function computeNullifier(bytes32 zcashTxid, uint256 nonce, uint8 mode) public pure returns (bytes32) {
        return keccak256(abi.encode(zcashTxid, nonce, mode));
    }

    function computeDigest(SettlementAttestation calldata att) public view returns (bytes32) {
        bytes32 structHash = keccak256(
            abi.encode(
                SETTLEMENT_TYPEHASH,
                att.zcashTxid,
                att.recipient,
                att.amountZat,
                att.mode,
                att.memoHash,
                att.nonce,
                att.deadline
            )
        );
        return keccak256(abi.encodePacked("\x19\x01", domainSeparator(), structHash));
    }

    function computeGasDrip(uint256 amountZat) public view returns (uint256) {
        uint256 raw = amountZat * gasDripWeiPerZat;
        return raw > maxGasDripPerTx ? maxGasDripPerTx : raw;
    }

    function computeMaxCredit(uint256 amountZat) public view returns (uint256) {
        uint256 collateralUsd18 = amountZat * zecPriceUsd8 * 100;
        return (collateralUsd18 * MAX_LTV_BPS) / BPS_DENOMINATOR;
    }

    function settleWithQuorum(
        SettlementAttestation calldata att,
        bytes[] calldata signatures
    ) external whenNotPaused nonReentrant returns (bytes32 nullifier) {
        if (att.recipient == address(0)) revert ZeroAddress();
        if (att.amountZat == 0) revert InvalidAmount();
        if (att.mode > MODE_CREDIT_ZUSD) revert InvalidMode();
        if (block.timestamp > att.deadline) revert AttestationExpired();
        if (signatures.length < QUORUM_THRESHOLD) revert InsufficientQuorum();

        nullifier = computeNullifier(att.zcashTxid, att.nonce, att.mode);
        if (settledNullifiers[nullifier] || settledZcashTxids[att.zcashTxid]) {
            revert NullifierAlreadySettled();
        }

        bytes32 digest = computeDigest(att);
        address lastSigner = address(0);
        uint256 validCount = 0;

        for (uint256 i = 0; i < signatures.length; i++) {
            address signer = _recoverSigner(digest, signatures[i]);
            if (signer <= lastSigner) revert InvalidSignatureOrder();
            if (!isWatchtower[signer]) revert UnauthorizedWatchtower();
            lastSigner = signer;
            unchecked {
                validCount++;
            }
        }

        if (validCount < QUORUM_THRESHOLD) revert InsufficientQuorum();

        settledNullifiers[nullifier] = true;
        settledZcashTxids[att.zcashTxid] = true;
        uint256 epoch = block.timestamp / EPOCH_DURATION;
        uint256 payoutAmount = 0;

        if (att.mode == MODE_GAS_REFUEL) {
            payoutAmount = computeGasDrip(att.amountZat);
            if (payoutAmount == 0) revert InvalidAmount();
            if (epochGasSpent[epoch] + payoutAmount > epochGasCap) revert EpochCapExceeded();
            if (address(this).balance < payoutAmount) revert InsufficientGasLiquidity();

            epochGasSpent[epoch] += payoutAmount;
            receipts[nullifier] = SettlementReceipt({
                zcashTxid: att.zcashTxid,
                recipient: att.recipient,
                amountZat: att.amountZat,
                mode: att.mode,
                memoHash: att.memoHash,
                settledAt: uint64(block.timestamp),
                payoutAmount: payoutAmount,
                signerCount: uint8(validCount)
            });

            (bool ok,) = att.recipient.call{value: payoutAmount}("");
            if (!ok) revert GasTransferFailed();

            emit GasRefueled(
                nullifier,
                att.zcashTxid,
                att.recipient,
                att.amountZat,
                payoutAmount,
                att.memoHash,
                uint8(validCount)
            );
        } else {
            payoutAmount = computeMaxCredit(att.amountZat);
            if (payoutAmount == 0) revert InvalidAmount();
            if (epochZusdMinted[epoch] + payoutAmount > epochMintCap) revert EpochCapExceeded();

            epochZusdMinted[epoch] += payoutAmount;
            positions[att.recipient].collateralZat += att.amountZat;
            positions[att.recipient].debtZusd += payoutAmount;

            receipts[nullifier] = SettlementReceipt({
                zcashTxid: att.zcashTxid,
                recipient: att.recipient,
                amountZat: att.amountZat,
                mode: att.mode,
                memoHash: att.memoHash,
                settledAt: uint64(block.timestamp),
                payoutAmount: payoutAmount,
                signerCount: uint8(validCount)
            });

            zUSD.mint(att.recipient, payoutAmount);

            emit CreditLineOpened(
                nullifier,
                att.zcashTxid,
                att.recipient,
                att.amountZat,
                payoutAmount,
                att.memoHash,
                uint8(validCount)
            );
        }
    }

    function repayCredit(uint256 repayAmountZusd, bytes32 zcashReleaseAddressHash) external whenNotPaused nonReentrant {
        CreditPosition storage pos = positions[msg.sender];
        if (repayAmountZusd == 0 || repayAmountZusd > pos.debtZusd) revert InvalidRepayAmount();

        uint256 unlockedZat = (pos.collateralZat * repayAmountZusd) / pos.debtZusd;
        pos.debtZusd -= repayAmountZusd;
        pos.collateralZat -= unlockedZat;

        zUSD.burnFromVault(msg.sender, repayAmountZusd);

        uint256 releaseId = ++releaseCounter;
        emit CollateralReleaseRequested(msg.sender, repayAmountZusd, unlockedZat, zcashReleaseAddressHash, releaseId);
    }

    function getPosition(
        address user
    )
        external
        view
        returns (
            uint256 collateralZat,
            uint256 debtZusd,
            uint256 ltvBps,
            uint256 healthFactorBps,
            bool isHealthy
        )
    {
        CreditPosition memory pos = positions[user];
        collateralZat = pos.collateralZat;
        debtZusd = pos.debtZusd;
        uint256 collateralUsd18 = collateralZat * zecPriceUsd8 * 100;

        if (debtZusd == 0) {
            ltvBps = 0;
            healthFactorBps = type(uint256).max;
            isHealthy = true;
            return (collateralZat, debtZusd, ltvBps, healthFactorBps, isHealthy);
        }

        if (collateralUsd18 == 0) {
            ltvBps = type(uint256).max;
            healthFactorBps = 0;
            isHealthy = false;
            return (collateralZat, debtZusd, ltvBps, healthFactorBps, isHealthy);
        }

        ltvBps = (debtZusd * BPS_DENOMINATOR) / collateralUsd18;
        healthFactorBps = (collateralUsd18 * LIQUIDATION_THRESHOLD_BPS) / debtZusd;
        isHealthy = healthFactorBps >= BPS_DENOMINATOR;
    }

    function setZecPriceUsd8(uint256 newPriceUsd8) external onlyOwner {
        if (newPriceUsd8 == 0) revert InvalidPrice();
        zecPriceUsd8 = newPriceUsd8;
        emit ZecPriceUpdated(newPriceUsd8);
    }

    function setCaps(uint256 newMaxGasDripPerTx, uint256 newEpochGasCap, uint256 newEpochMintCap) external onlyOwner {
        maxGasDripPerTx = newMaxGasDripPerTx;
        epochGasCap = newEpochGasCap;
        epochMintCap = newEpochMintCap;
        emit CapsUpdated(newMaxGasDripPerTx, newEpochGasCap, newEpochMintCap);
    }

    function setPaused(bool isPaused) external onlyOwner {
        paused = isPaused;
        emit PausedSet(isPaused);
    }

    function updateWatchtowers(address[3] memory newWatchtowers) external onlyOwner {
        for (uint256 i = 0; i < 3; i++) {
            isWatchtower[watchtowers[i]] = false;
        }
        _setWatchtowers(newWatchtowers);
        emit WatchtowersUpdated(newWatchtowers);
    }

    function withdrawExcessGas(address payable to, uint256 amountWei) external onlyOwner nonReentrant {
        if (to == address(0)) revert ZeroAddress();
        if (amountWei > address(this).balance) revert InsufficientGasLiquidity();
        (bool ok,) = to.call{value: amountWei}("");
        if (!ok) revert GasTransferFailed();
    }

    function _setWatchtowers(address[3] memory addrs) internal {
        for (uint256 i = 0; i < 3; i++) {
            if (addrs[i] == address(0)) revert ZeroAddress();
            for (uint256 j = 0; j < i; j++) {
                if (addrs[i] == addrs[j]) revert InvalidWatchtowerSet();
            }
            watchtowers[i] = addrs[i];
            isWatchtower[addrs[i]] = true;
        }
    }

    function _recoverSigner(bytes32 digest, bytes calldata signature) internal pure returns (address) {
        if (signature.length != 65) return address(0);
        bytes32 r;
        bytes32 s;
        uint8 v;
        assembly {
            r := calldataload(signature.offset)
            s := calldataload(add(signature.offset, 32))
            v := byte(0, calldataload(add(signature.offset, 64)))
        }
        if (v < 27) v += 27;
        if (v != 27 && v != 28) return address(0);
        if (uint256(s) > 0x7FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF5D576E7357A4501DDFE92F46681B20A0) {
            return address(0);
        }
        return ecrecover(digest, v, r, s);
    }
}
