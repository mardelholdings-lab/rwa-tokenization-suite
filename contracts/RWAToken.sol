// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// @title RWAToken
/// @notice Fractional-ownership token for one registered real-world asset,
///         with COMPLIANCE transfers: tokens can only move between
///         allowlisted (KYC-approved) addresses. Minting is capped at the
///         asset's total share count; holders can burn/redeem their shares.
/// @dev Self-contained ERC-20 implementation (no external imports), plus
///      balance checkpoints (ERC20Snapshot-style) so the DividendDistributor
///      can compute exact pro-rata payouts as of a snapshot.
///      Template only — NOT audited. See README for the securities-law note.
contract RWAToken {
    string public name;
    string public symbol;
    uint8 public constant decimals = 18;

    uint256 public totalSupply;
    /// @notice Maximum shares that can ever exist for this asset.
    uint256 public immutable totalShares;
    /// @notice AssetRegistry contract this token is linked to (address(0) if none).
    address public immutable registry;
    /// @notice Asset id inside the registry.
    uint256 public immutable assetId;

    address public owner;
    /// @notice Compliance allowlist: only these addresses may hold / receive tokens.
    mapping(address => bool) public allowlisted;
    /// @notice Addresses authorized to take balance snapshots (e.g. the distributor).
    mapping(address => bool) public snapshotters;

    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    // --- balance checkpoints (snapshot support) ----------------------------
    struct Checkpoint {
        uint256 id;
        uint256 value;
    }
    uint256 private _currentSnapshotId;
    mapping(address => Checkpoint[]) private _balanceCheckpoints;
    Checkpoint[] private _supplyCheckpoints;

    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);
    event AllowlistUpdated(address indexed account, bool approved);
    event SnapshotterUpdated(address indexed account, bool enabled);
    event Mint(address indexed to, uint256 value);
    event Redeem(address indexed from, uint256 value);
    event Snapshot(uint256 id);

    modifier onlyOwner() {
        require(msg.sender == owner, "Only owner");
        _;
    }

    /// @param name_       e.g. "Sunset Duplex Shares"
    /// @param symbol_     e.g. "SUNSET"
    /// @param totalShares_ Whole shares the asset is divided into (the hard cap)
    /// @param registry_   AssetRegistry address (or address(0))
    /// @param assetId_    Asset id in the registry
    constructor(
        string memory name_,
        string memory symbol_,
        uint256 totalShares_,
        address registry_,
        uint256 assetId_
    ) {
        require(totalShares_ > 0, "Shares is 0");
        name = name_;
        symbol = symbol_;
        totalShares = totalShares_ * 10 ** decimals;
        registry = registry_;
        assetId = assetId_;
        owner = msg.sender;
        allowlisted[msg.sender] = true; // issuer can hold/receive from day one
        emit OwnershipTransferred(address(0), msg.sender);
        emit AllowlistUpdated(msg.sender, true);
    }

    // --- compliance administration ----------------------------------------

    function setAllowlisted(address account, bool approved) external onlyOwner {
        require(account != address(0), "Zero address");
        allowlisted[account] = approved;
        emit AllowlistUpdated(account, approved);
    }

    function setSnapshotter(address account, bool enabled) external onlyOwner {
        snapshotters[account] = enabled;
        emit SnapshotterUpdated(account, enabled);
    }

    function transferOwnership(address newOwner) external onlyOwner {
        require(newOwner != address(0), "New owner is zero address");
        emit OwnershipTransferred(owner, newOwner);
        owner = newOwner;
    }

    // --- ERC-20 -------------------------------------------------------------

    function transfer(address to, uint256 amount) external returns (bool) {
        _transfer(msg.sender, to, amount);
        return true;
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        require(spender != address(0), "Approve to zero address");
        allowance[msg.sender][spender] = amount;
        emit Approval(msg.sender, spender, amount);
        return true;
    }

    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        uint256 allowed = allowance[from][msg.sender];
        require(allowed >= amount, "Insufficient allowance");
        if (allowed != type(uint256).max) {
            allowance[from][msg.sender] = allowed - amount;
        }
        _transfer(from, to, amount);
        return true;
    }

    function increaseAllowance(address spender, uint256 added) external returns (bool) {
        require(spender != address(0), "Approve to zero address");
        allowance[msg.sender][spender] += added;
        emit Approval(msg.sender, spender, allowance[msg.sender][spender]);
        return true;
    }

    function decreaseAllowance(address spender, uint256 subtracted) external returns (bool) {
        uint256 current = allowance[msg.sender][spender];
        require(current >= subtracted, "Allowance below zero");
        allowance[msg.sender][spender] = current - subtracted;
        emit Approval(msg.sender, spender, allowance[msg.sender][spender]);
        return true;
    }

    // --- issuance / redemption ----------------------------------------------

    /// @notice Issue new shares. Only the issuer, only to an allowlisted
    ///         investor, never above the asset's total share count.
    function mint(address to, uint256 amount) external onlyOwner {
        require(allowlisted[to], "Recipient not allowlisted");
        _mint(to, amount);
        emit Mint(to, amount);
    }

    /// @notice Redeem (burn) your own shares. The off-chain payout of the
    ///         redemption value is the issuer's obligation; this burn is the
    ///         on-chain record that the shares were surrendered.
    function redeem(uint256 amount) external {
        require(balanceOf[msg.sender] >= amount, "Insufficient balance");
        _updateAccountSnapshot(msg.sender);
        _updateSupplySnapshot();
        balanceOf[msg.sender] -= amount;
        totalSupply -= amount;
        emit Transfer(msg.sender, address(0), amount);
        emit Redeem(msg.sender, amount);
    }

    // --- snapshots ------------------------------------------------------------

    /// @notice Freeze current balances for a dividend distribution.
    function snapshot() external returns (uint256) {
        require(msg.sender == owner || snapshotters[msg.sender], "Not snapshotter");
        _currentSnapshotId++;
        emit Snapshot(_currentSnapshotId);
        return _currentSnapshotId;
    }

    function currentSnapshotId() external view returns (uint256) {
        return _currentSnapshotId;
    }

    function balanceOfAt(address account, uint256 snapshotId) external view returns (uint256) {
        require(snapshotId > 0 && snapshotId <= _currentSnapshotId, "Bad snapshot id");
        return _valueAt(_balanceCheckpoints[account], snapshotId, balanceOf[account]);
    }

    function totalSupplyAt(uint256 snapshotId) external view returns (uint256) {
        require(snapshotId > 0 && snapshotId <= _currentSnapshotId, "Bad snapshot id");
        return _valueAt(_supplyCheckpoints, snapshotId, totalSupply);
    }

    // --- internals --------------------------------------------------------------

    function _transfer(address from, address to, uint256 amount) internal {
        require(to != address(0), "Transfer to zero address");
        // COMPLIANCE: both sides must be KYC-approved. Removing an address
        // from the allowlist freezes its tokens until it is re-approved.
        require(allowlisted[from], "Sender not allowlisted");
        require(allowlisted[to], "Recipient not allowlisted");
        require(balanceOf[from] >= amount, "Insufficient balance");
        _updateAccountSnapshot(from);
        _updateAccountSnapshot(to);
        balanceOf[from] -= amount;
        balanceOf[to] += amount;
        emit Transfer(from, to, amount);
    }

    function _mint(address to, uint256 amount) internal {
        require(to != address(0), "Mint to zero address");
        require(totalSupply + amount <= totalShares, "Share cap exceeded");
        _updateAccountSnapshot(to);
        _updateSupplySnapshot();
        totalSupply += amount;
        balanceOf[to] += amount;
        emit Transfer(address(0), to, amount);
    }

    /// @dev Records the pre-change balance the first time an account changes
    ///      after a snapshot, so balanceOfAt can answer for that snapshot.
    function _updateAccountSnapshot(address account) internal {
        if (_currentSnapshotId == 0) return;
        Checkpoint[] storage cps = _balanceCheckpoints[account];
        if (cps.length == 0 || cps[cps.length - 1].id < _currentSnapshotId) {
            cps.push(Checkpoint({id: _currentSnapshotId, value: balanceOf[account]}));
        }
    }

    function _updateSupplySnapshot() internal {
        if (_currentSnapshotId == 0) return;
        if (_supplyCheckpoints.length == 0 ||
            _supplyCheckpoints[_supplyCheckpoints.length - 1].id < _currentSnapshotId) {
            _supplyCheckpoints.push(Checkpoint({id: _currentSnapshotId, value: totalSupply}));
        }
    }

    function _valueAt(Checkpoint[] storage cps, uint256 snapshotId, uint256 currentValue)
        internal
        view
        returns (uint256)
    {
        // First checkpoint taken at or after the snapshot holds the balance
        // as of that snapshot; if none exists, the balance never changed
        // after the snapshot, so the current value is the snapshot value.
        for (uint256 i = 0; i < cps.length; i++) {
            if (cps[i].id >= snapshotId) return cps[i].value;
        }
        return currentValue;
    }
}
