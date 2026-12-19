# RWA Tokenization Suite

Fractional ownership of a real-world asset, on-chain: register the asset,
issue compliance-gated shares, and distribute its revenue pro-rata to holders.

Three self-contained Solidity ^0.8.20 contracts (no external imports):

## Contracts

### 1. AssetRegistry.sol
The asset's on-chain record: name, off-chain identifier (deed / parcel /
serial), current valuation, and a hash of the legal document packet.
- **Owner** administers the registry and appoints **operators**.
- **Owner/operators** register assets and update valuation / document hash.
- Anyone can read an asset's record.

### 2. RWAToken.sol
ERC-20-style fractional shares for one registry asset, with **compliance
transfers**:
- **Allowlist (KYC) enforcement** — `transfer` and `transferFrom` revert
  unless *both* sender and recipient are allowlisted. Removing an address
  from the allowlist freezes its tokens until re-approved.
- **Minting tied to shares** — only the issuer can mint, only to allowlisted
  investors, never above the asset's fixed `totalShares` cap.
- **Redeem path** — holders burn shares via `redeem()`, the on-chain record
  that shares were surrendered for redemption.
- **Balance checkpoints** (ERC20Snapshot-style `balanceOfAt` /
  `totalSupplyAt`) so distributions can be computed exactly as of a snapshot.

### 3. DividendDistributor.sol
Revenue distribution by pull payment:
- The asset owner (or an authorized depositor) deposits **ETH or any ERC-20**.
- Each deposit **snapshots** share balances; a holder's share of that deposit
  is `amount * balanceOfAt(holder, snapshot) / totalSupplyAt(snapshot)` —
  exact pro-rata, unaffected by transfers after the snapshot.
- Holders call `claim(id)` to collect. Each distribution pays each holder
  **exactly once** (double-claim reverts).

## Quick start

```bash
npm install
npm test   # compiles with solc 0.8.20, runs the full suite on local Ganache
```

Typical deployment flow:
1. Deploy `AssetRegistry`, register the asset → `assetId`.
2. Deploy `RWAToken(name, symbol, totalShares, registry, assetId)`.
3. Deploy `DividendDistributor(rwaToken)` and call
   `rwaToken.setSnapshotter(distributor, true)`.
4. Allowlist verified investors (`setAllowlisted`), mint their shares.
5. Deposit revenue (`depositETH` / `depositERC20`); holders claim.

## Demo front-end (`frontend/`)

An investor dashboard for the suite: MetaMask connect, live asset and
position view, compliant share transfers, and dividend claiming. Static
HTML + ethers v6 — open `frontend/index.html`, deploy the three contracts
on a testnet (Sepolia / BNB Testnet / Base Sepolia), paste the addresses,
connect, and load.

- **Registered asset** — name, identifier, valuation, document hash,
  active flag and registration record, read from `AssetRegistry` using the
  asset id the `RWAToken` is linked to.
- **Your position** — share balance, issued supply vs. the share cap, and
  your **allowlist status** (a non-allowlisted address's shares are frozen).
- **Transfer shares** — to another investor; the UI pre-checks the on-chain
  compliance rule (both sides must be allowlisted) before sending.
- **Dividends** — every distribution is listed with the exact amount you
  can claim from it (ETH or ERC-20 pools), each with its own Claim button,
  plus your total claimable across distributions.
- **Owner panel** — if the connected wallet owns the `RWAToken`, allowlist
  approve/remove controls appear.

Demo only, testnet only. The allowlist is a **technical control, not legal
compliance** — see the securities-law note below.

## Tests

**53/53 checks pass** — see [TEST-REPORT.md](TEST-REPORT.md). Coverage
includes: registry role access control, allowlist enforcement on
transfer/transferFrom/mint, share-cap enforcement, freeze on de-allowlisting,
redeem/burn accounting, exact pro-rata ETH and ERC-20 dividend claims
(600/400 split), snapshot isolation from later transfers, and double-claim
prevention. Functional tests — **not** a security audit.

## ⚠️ Honest framing — read before any real use

- **Template, NOT audited.** Do not hold real investor funds with these
  contracts until they have passed an independent security audit, and run
  admin keys through a multisig with a timelock.
- **Securities law:** a token that represents a share of an asset and is
  sold with an expectation of profit from the issuer's efforts can be a
  **security** (e.g. under the U.S. Howey test). A real offering generally
  needs registration or an exemption (Reg D / Reg S / Reg A+), transfer
  restrictions, and investor verification. **Get legal review before any
  real offering.** The allowlist in `RWAToken` is a technical control, not
  legal compliance by itself.
- **The registry records claims, it does not prove them.** A document hash
  on-chain does not establish legal title off-chain; the legal structure
  (SPV, trust, operating agreement) is what makes shares mean something.
- Dividend math uses integer division — sub-wei rounding dust from each
  distribution stays in the distributor contract.

## Status

- [x] Written, self-contained
- [x] Compile clean, solc 0.8.20
- [x] Tested Dec 19, 2026 — 53/53 pass
- [x] Published to GitHub Dec 19, 2026
- [x] Demo investor-dashboard front-end added Dec 19, 2026
- [ ] Testnet deployment — owner's wallet step
