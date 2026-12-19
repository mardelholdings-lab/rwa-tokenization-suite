// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// @title AssetRegistry
/// @notice On-chain registry for a real-world asset (RWA): name, off-chain
///         identifier (deed number, VIN, ISIN, parcel ID, ...), current
///         valuation, and a hash of the legal documents that evidence it.
/// @dev Template only — NOT audited. The registry records claims about an
///      asset; it cannot by itself prove legal ownership off-chain.
contract AssetRegistry {
    address public owner;
    mapping(address => bool) public operators;

    struct Asset {
        string name;          // e.g. "Sunset Duplex, Austin TX"
        string identifier;    // e.g. deed / parcel / serial identifier
        uint256 valuation;    // latest appraised value (smallest currency unit, e.g. cents)
        bytes32 documentHash; // hash of the deed / appraisal / legal packet
        bool active;
        uint256 registeredAt;
        address registeredBy;
    }

    Asset[] private _assets;

    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);
    event OperatorUpdated(address indexed operator, bool enabled);
    event AssetRegistered(uint256 indexed assetId, string name, string identifier, uint256 valuation, bytes32 documentHash);
    event ValuationUpdated(uint256 indexed assetId, uint256 valuation);
    event DocumentHashUpdated(uint256 indexed assetId, bytes32 documentHash);
    event AssetActiveUpdated(uint256 indexed assetId, bool active);

    modifier onlyOwner() {
        require(msg.sender == owner, "Only owner");
        _;
    }

    modifier onlyOperator() {
        require(msg.sender == owner || operators[msg.sender], "Only owner/operator");
        _;
    }

    constructor() {
        owner = msg.sender;
        emit OwnershipTransferred(address(0), msg.sender);
    }

    // --- roles ------------------------------------------------------------

    function addOperator(address operator) external onlyOwner {
        require(operator != address(0), "Zero address");
        operators[operator] = true;
        emit OperatorUpdated(operator, true);
    }

    function removeOperator(address operator) external onlyOwner {
        operators[operator] = false;
        emit OperatorUpdated(operator, false);
    }

    function transferOwnership(address newOwner) external onlyOwner {
        require(newOwner != address(0), "New owner is zero address");
        emit OwnershipTransferred(owner, newOwner);
        owner = newOwner;
    }

    // --- assets -----------------------------------------------------------

    function registerAsset(
        string calldata name,
        string calldata identifier,
        uint256 valuation,
        bytes32 documentHash
    ) external onlyOperator returns (uint256 assetId) {
        require(bytes(name).length > 0, "Name required");
        require(bytes(identifier).length > 0, "Identifier required");
        assetId = _assets.length;
        _assets.push(Asset({
            name: name,
            identifier: identifier,
            valuation: valuation,
            documentHash: documentHash,
            active: true,
            registeredAt: block.timestamp,
            registeredBy: msg.sender
        }));
        emit AssetRegistered(assetId, name, identifier, valuation, documentHash);
    }

    function updateValuation(uint256 assetId, uint256 valuation) external onlyOperator {
        Asset storage a = _asset(assetId);
        a.valuation = valuation;
        emit ValuationUpdated(assetId, valuation);
    }

    function setDocumentHash(uint256 assetId, bytes32 documentHash) external onlyOperator {
        Asset storage a = _asset(assetId);
        a.documentHash = documentHash;
        emit DocumentHashUpdated(assetId, documentHash);
    }

    function setAssetActive(uint256 assetId, bool active) external onlyOperator {
        Asset storage a = _asset(assetId);
        a.active = active;
        emit AssetActiveUpdated(assetId, active);
    }

    function assetCount() external view returns (uint256) {
        return _assets.length;
    }

    function getAsset(uint256 assetId)
        external
        view
        returns (
            string memory name,
            string memory identifier,
            uint256 valuation,
            bytes32 documentHash,
            bool active,
            uint256 registeredAt,
            address registeredBy
        )
    {
        Asset storage a = _asset(assetId);
        return (a.name, a.identifier, a.valuation, a.documentHash, a.active, a.registeredAt, a.registeredBy);
    }

    function _asset(uint256 assetId) internal view returns (Asset storage) {
        require(assetId < _assets.length, "Unknown asset");
        return _assets[assetId];
    }
}
