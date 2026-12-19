// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

interface IERC20Minimal {
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function balanceOf(address account) external view returns (uint256);
}

interface IRWAToken {
    function snapshot() external returns (uint256);
    function balanceOfAt(address account, uint256 snapshotId) external view returns (uint256);
    function totalSupplyAt(uint256 snapshotId) external view returns (uint256);
}

/// @title DividendDistributor
/// @notice The asset owner deposits revenue (ETH or any ERC-20). Each deposit
///         snapshots RWAToken balances; holders then pull-claim their exact
///         pro-rata share: amount * balanceOfAt(holder, snapshot) / totalSupplyAt(snapshot).
///         Transfers after the snapshot do NOT change a distribution's shares.
/// @dev Pull payments only — the contract never pushes funds to holders.
///      Template only — NOT audited.
contract DividendDistributor {
    address public owner;
    IRWAToken public immutable shareToken;
    mapping(address => bool) public depositors;

    struct Distribution {
        address payoutToken; // address(0) = ETH
        uint256 amount;
        uint256 snapshotId;
        uint256 totalSupply; // supply at the snapshot
    }

    Distribution[] private _distributions;
    mapping(uint256 => mapping(address => bool)) public claimed;

    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);
    event DepositorUpdated(address indexed account, bool enabled);
    event Deposited(uint256 indexed distributionId, address indexed payoutToken, uint256 amount, uint256 snapshotId);
    event Claimed(uint256 indexed distributionId, address indexed account, uint256 amount);

    modifier onlyOwner() {
        require(msg.sender == owner, "Only owner");
        _;
    }

    modifier onlyDepositor() {
        require(msg.sender == owner || depositors[msg.sender], "Only depositor");
        _;
    }

    constructor(address shareToken_) {
        require(shareToken_ != address(0), "Zero address");
        shareToken = IRWAToken(shareToken_);
        owner = msg.sender;
        emit OwnershipTransferred(address(0), msg.sender);
    }

    function addDepositor(address account) external onlyOwner {
        depositors[account] = true;
        emit DepositorUpdated(account, true);
    }

    function removeDepositor(address account) external onlyOwner {
        depositors[account] = false;
        emit DepositorUpdated(account, false);
    }

    function transferOwnership(address newOwner) external onlyOwner {
        require(newOwner != address(0), "New owner is zero address");
        emit OwnershipTransferred(owner, newOwner);
        owner = newOwner;
    }

    // --- deposits -------------------------------------------------------------

    /// @notice Deposit ETH revenue for distribution to current holders.
    function depositETH() external payable onlyDepositor returns (uint256 distributionId) {
        require(msg.value > 0, "No ETH sent");
        distributionId = _recordDistribution(address(0), msg.value);
        emit Deposited(distributionId, address(0), msg.value, _distributions[distributionId].snapshotId);
    }

    /// @notice Deposit ERC-20 revenue (approve this contract first).
    function depositERC20(address payoutToken, uint256 amount) external onlyDepositor returns (uint256 distributionId) {
        require(payoutToken != address(0), "Use depositETH for ETH");
        require(amount > 0, "Amount is 0");
        require(
            IERC20Minimal(payoutToken).transferFrom(msg.sender, address(this), amount),
            "Transfer failed"
        );
        distributionId = _recordDistribution(payoutToken, amount);
        emit Deposited(distributionId, payoutToken, amount, _distributions[distributionId].snapshotId);
    }

    function _recordDistribution(address payoutToken, uint256 amount) internal returns (uint256) {
        uint256 snapshotId = shareToken.snapshot();
        uint256 supply = shareToken.totalSupplyAt(snapshotId);
        require(supply > 0, "No shares outstanding");
        _distributions.push(Distribution({
            payoutToken: payoutToken,
            amount: amount,
            snapshotId: snapshotId,
            totalSupply: supply
        }));
        return _distributions.length - 1;
    }

    // --- claims -----------------------------------------------------------------

    function distributionCount() external view returns (uint256) {
        return _distributions.length;
    }

    function getDistribution(uint256 distributionId)
        external
        view
        returns (address payoutToken, uint256 amount, uint256 snapshotId, uint256 totalSupply)
    {
        require(distributionId < _distributions.length, "Unknown distribution");
        Distribution storage d = _distributions[distributionId];
        return (d.payoutToken, d.amount, d.snapshotId, d.totalSupply);
    }

    /// @notice Exact amount `account` can claim from a distribution (0 after claiming).
    function claimable(uint256 distributionId, address account) public view returns (uint256) {
        require(distributionId < _distributions.length, "Unknown distribution");
        if (claimed[distributionId][account]) return 0;
        Distribution storage d = _distributions[distributionId];
        uint256 shares = shareToken.balanceOfAt(account, d.snapshotId);
        if (shares == 0) return 0;
        return (d.amount * shares) / d.totalSupply;
    }

    /// @notice Claim your pro-rata share. Pays the caller only; each
    ///         distribution can be claimed exactly once per holder.
    function claim(uint256 distributionId) external {
        uint256 share = claimable(distributionId, msg.sender);
        require(share > 0, "Nothing to claim");
        claimed[distributionId][msg.sender] = true; // effects before interaction
        Distribution storage d = _distributions[distributionId];
        if (d.payoutToken == address(0)) {
            (bool ok, ) = payable(msg.sender).call{value: share}("");
            require(ok, "ETH payout failed");
        } else {
            require(IERC20Minimal(d.payoutToken).transfer(msg.sender, share), "Token payout failed");
        }
        emit Claimed(distributionId, msg.sender, share);
    }
}
