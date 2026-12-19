# TEST-REPORT — RWA Tokenization Suite

Run: Dec 19, 2026 — `npm install && npm test` (solc 0.8.20, Ganache, ethers v6)

**RESULT: 53 passed, 0 failed**

```

> rwa-tokenization-suite@1.0.0 test
> node test/run-tests.js

This version of µWS is not compatible with your Node.js build:

Require stack:
- /home/hatch/workspace/solidity/builds/rwa-tokenization-suite/node_modules/ganache/dist/node/core.js
- /home/hatch/workspace/solidity/builds/rwa-tokenization-suite/test/run-tests.js


Compiled: AssetRegistry, DividendDistributor, RWAToken

AssetRegistry
  PASS stranger cannot register asset (reverts)
  PASS non-owner cannot add operator (reverts)
  PASS asset count is 1
  PASS asset name stored
  PASS asset identifier stored
  PASS asset valuation stored
  PASS asset document hash stored
  PASS asset active
  PASS asset registered by operator
  PASS operator updated valuation
  PASS stranger cannot update valuation (reverts)
  PASS unknown asset id (reverts)

RWAToken (compliance / fractional shares)
  PASS share cap is 1000 tokens
  PASS linked to registry + asset
  PASS non-owner cannot edit allowlist (reverts)
  PASS mint to non-allowlisted investor (reverts)
  PASS non-owner cannot mint (reverts)
  PASS alice holds 600 shares
  PASS bob holds 400 shares
  PASS supply equals full issuance
  PASS mint above share cap (reverts)
  PASS transfer to non-allowlisted recipient (reverts)
  PASS allowlisted transfer landed (alice 500)
  PASS allowlisted transfer landed (bob 500)
  PASS transferFrom to non-allowlisted recipient (reverts)
  PASS transferFrom between allowlisted landed
  PASS balances restored to 600 / 400
  PASS de-allowlisted holder cannot transfer (reverts)
  PASS redeem burns shares (bob 300)
  PASS redeem reduces supply (900)
  PASS re-issue after redeem restores 1000 supply

DividendDistributor (ETH, snapshot pro-rata)
  PASS non-depositor cannot deposit (reverts)
  PASS stranger cannot snapshot token (reverts)
  PASS one distribution recorded
  PASS distribution 0 is ETH, 10 ETH, snapshot 1
  PASS alice claimable exactly 6 ETH
  PASS bob claimable exactly 4 ETH
  PASS non-holder claimable is 0
  PASS non-holder cannot claim (reverts)
  PASS post-snapshot transfer: alice claimable still 6 ETH
  PASS post-snapshot transfer: bob claimable still 4 ETH
  PASS alice claimed ~6 ETH (minus gas)
  PASS claimable is 0 after claim
  PASS double claim (reverts)
  PASS bob claimed ~4 ETH (minus gas)
  PASS distributor ETH drained to 0

DividendDistributor (ERC-20 payout)
  PASS two distributions recorded
  PASS alice claimable exactly 600 DUSD
  PASS bob claimable exactly 400 DUSD
  PASS alice received exactly 600 DUSD
  PASS double claim (ERC-20) (reverts)
  PASS bob received exactly 400 DUSD
  PASS distributor payout balance drained

RESULT: 53 passed, 0 failed
```
