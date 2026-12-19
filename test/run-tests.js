// RWA Tokenization Suite — executable test suite
// Compiles all three contracts with solc 0.8.20, deploys them to a local
// Ganache chain, and exercises: registry roles, compliance (allowlist)
// transfers, fractional minting under the share cap, snapshot-based
// pro-rata dividend claims (exact), and double-claim prevention.
// Run: npm install && npm test
const fs = require("fs");
const path = require("path");
const solc = require("solc");
const ganache = require("ganache");
const { ethers } = require("ethers");

const ROOT = path.join(__dirname, "..");
let passed = 0, failed = 0;
function check(name, cond) {
  if (cond) { passed++; console.log("  PASS", name); }
  else { failed++; console.log("  FAIL", name); }
}
async function expectRevert(name, promise) {
  try { await promise; check(name + " (reverts)", false); }
  catch { check(name + " (reverts)", true); }
}

function compile() {
  const files = ["AssetRegistry.sol", "RWAToken.sol", "DividendDistributor.sol"];
  const sources = {};
  for (const f of files) sources[f] = { content: fs.readFileSync(path.join(ROOT, "contracts", f), "utf8") };
  const input = { language: "Solidity", sources,
    settings: { outputSelection: { "*": { "*": ["abi", "evm.bytecode"] } } } };
  const out = JSON.parse(solc.compile(JSON.stringify(input)));
  const errors = (out.errors || []).filter(e => e.severity === "error");
  if (errors.length) throw new Error(errors.map(e => e.formattedMessage).join("\n"));
  const artifacts = {};
  for (const f in out.contracts) for (const c in out.contracts[f])
    if (out.contracts[f][c].evm.bytecode.object) artifacts[c] = out.contracts[f][c];
  return artifacts;
}

async function main() {
  const art = compile();
  console.log("Compiled:", Object.keys(art).join(", "));
  const server = ganache.server({ logging: { quiet: true } });
  await server.listen(0);
  const port = server.address().port;
  const provider = new ethers.JsonRpcProvider(`http://127.0.0.1:${port}`, undefined, { cacheTimeout: -1 });
  const [owner, operator, alice, bob, carol, dave] = await Promise.all(
    [0, 1, 2, 3, 4, 5].map(i => provider.getSigner(i)));
  const ETH = n => ethers.parseEther(String(n));
  const bal = async a => BigInt(await provider.send("eth_getBalance", [await a.getAddress(), "latest"]));
  const A = async s => await s.getAddress();

  async function deploy(name, signer, args = []) {
    const f = new ethers.ContractFactory(art[name].abi, art[name].evm.bytecode.object, signer);
    const c = await f.deploy(...args); await c.waitForDeployment(); return c;
  }

  console.log("\nAssetRegistry");
  let registry, assetId;
  {
    registry = await deploy("AssetRegistry", owner);
    const docHash = ethers.keccak256(ethers.toUtf8Bytes("deed-packet-v1"));
    await expectRevert("stranger cannot register asset",
      registry.connect(alice).registerAsset("Sunset Duplex", "DEED-2026-001", 45000000, docHash));
    await expectRevert("non-owner cannot add operator", registry.connect(alice).addOperator(await A(operator)));
    await (await registry.connect(owner).addOperator(await A(operator))).wait();
    const tx = await registry.connect(operator).registerAsset("Sunset Duplex", "DEED-2026-001", 45000000, docHash);
    await tx.wait();
    check("asset count is 1", (await registry.assetCount()) === 1n);
    assetId = 0n;
    const a = await registry.getAsset(assetId);
    check("asset name stored", a[0] === "Sunset Duplex");
    check("asset identifier stored", a[1] === "DEED-2026-001");
    check("asset valuation stored", a[2] === 45000000n);
    check("asset document hash stored", a[3] === docHash);
    check("asset active", a[4] === true);
    check("asset registered by operator", a[6] === (await A(operator)));
    await (await registry.connect(operator).updateValuation(assetId, 47500000)).wait();
    check("operator updated valuation", (await registry.getAsset(assetId))[2] === 47500000n);
    await expectRevert("stranger cannot update valuation", registry.connect(bob).updateValuation(assetId, 1));
    await expectRevert("unknown asset id", registry.getAsset(99));
  }

  console.log("\nRWAToken (compliance / fractional shares)");
  let token;
  {
    token = await deploy("RWAToken", owner,
      ["Sunset Duplex Shares", "SUNSET", 1000, await registry.getAddress(), assetId]);
    check("share cap is 1000 tokens", (await token.totalShares()) === ETH(1000));
    check("linked to registry + asset", (await token.registry()) === (await registry.getAddress()) && (await token.assetId()) === 0n);
    // carol is never allowlisted; alice + bob are.
    await (await token.connect(owner).setAllowlisted(await A(alice), true)).wait();
    await (await token.connect(owner).setAllowlisted(await A(bob), true)).wait();
    await expectRevert("non-owner cannot edit allowlist", token.connect(alice).setAllowlisted(await A(carol), true));
    await expectRevert("mint to non-allowlisted investor", token.connect(owner).mint(await A(carol), ETH(10)));
    await expectRevert("non-owner cannot mint", token.connect(alice).mint(await A(alice), ETH(10)));
    // fractional issuance: 600 / 400 of the 1000 shares
    await (await token.connect(owner).mint(await A(alice), ETH(600))).wait();
    await (await token.connect(owner).mint(await A(bob), ETH(400))).wait();
    check("alice holds 600 shares", (await token.balanceOf(await A(alice))) === ETH(600));
    check("bob holds 400 shares", (await token.balanceOf(await A(bob))) === ETH(400));
    check("supply equals full issuance", (await token.totalSupply()) === ETH(1000));
    await expectRevert("mint above share cap", token.connect(owner).mint(await A(alice), ETH(1)));
    // compliance transfers
    await expectRevert("transfer to non-allowlisted recipient", token.connect(alice).transfer(await A(carol), ETH(1)));
    await (await token.connect(alice).transfer(await A(bob), ETH(100))).wait();
    check("allowlisted transfer landed (alice 500)", (await token.balanceOf(await A(alice))) === ETH(500));
    check("allowlisted transfer landed (bob 500)", (await token.balanceOf(await A(bob))) === ETH(500));
    await (await token.connect(bob).approve(await A(dave), ETH(50))).wait();
    await expectRevert("transferFrom to non-allowlisted recipient",
      token.connect(dave).transferFrom(await A(bob), await A(carol), ETH(50)));
    await (await token.connect(bob).approve(await A(alice), ETH(50))).wait();
    await (await token.connect(alice).transferFrom(await A(bob), await A(alice), ETH(50))).wait();
    check("transferFrom between allowlisted landed", (await token.balanceOf(await A(alice))) === ETH(550));
    // put balances back to a clean 600 / 400 for the dividend math below
    // (currently alice 550 / bob 450 after the transferFrom above)
    await (await token.connect(bob).transfer(await A(alice), ETH(50))).wait();
    check("balances restored to 600 / 400",
      (await token.balanceOf(await A(alice))) === ETH(600) && (await token.balanceOf(await A(bob))) === ETH(400));
    // freeze: removing bob from the allowlist blocks his transfers
    await (await token.connect(owner).setAllowlisted(await A(bob), false)).wait();
    await expectRevert("de-allowlisted holder cannot transfer", token.connect(bob).transfer(await A(alice), ETH(1)));
    await (await token.connect(owner).setAllowlisted(await A(bob), true)).wait();
    // redeem / burn path
    await (await token.connect(bob).redeem(ETH(100))).wait();
    check("redeem burns shares (bob 300)", (await token.balanceOf(await A(bob))) === ETH(300));
    check("redeem reduces supply (900)", (await token.totalSupply()) === ETH(900));
    await (await token.connect(owner).mint(await A(bob), ETH(100))).wait();
    check("re-issue after redeem restores 1000 supply", (await token.totalSupply()) === ETH(1000));
  }

  console.log("\nDividendDistributor (ETH, snapshot pro-rata)");
  let distributor;
  {
    distributor = await deploy("DividendDistributor", owner, [await token.getAddress()]);
    await (await token.connect(owner).setSnapshotter(await distributor.getAddress(), true)).wait();
    await expectRevert("non-depositor cannot deposit", distributor.connect(alice).depositETH({ value: ETH(1) }));
    await expectRevert("stranger cannot snapshot token", token.connect(carol).snapshot());
    // balances at snapshot: alice 600 / bob 400 of 1000
    await (await distributor.connect(owner).depositETH({ value: ETH(10) })).wait();
    check("one distribution recorded", (await distributor.distributionCount()) === 1n);
    const d0 = await distributor.getDistribution(0);
    check("distribution 0 is ETH, 10 ETH, snapshot 1", d0[0] === ethers.ZeroAddress && d0[1] === ETH(10) && d0[2] === 1n);
    check("alice claimable exactly 6 ETH", (await distributor.claimable(0, await A(alice))) === ETH(6));
    check("bob claimable exactly 4 ETH", (await distributor.claimable(0, await A(bob))) === ETH(4));
    check("non-holder claimable is 0", (await distributor.claimable(0, await A(carol))) === 0n);
    await expectRevert("non-holder cannot claim", distributor.connect(carol).claim(0));
    // transfers AFTER the snapshot must not move the distribution
    await (await token.connect(alice).transfer(await A(bob), ETH(100))).wait();
    check("post-snapshot transfer: alice claimable still 6 ETH", (await distributor.claimable(0, await A(alice))) === ETH(6));
    check("post-snapshot transfer: bob claimable still 4 ETH", (await distributor.claimable(0, await A(bob))) === ETH(4));
    const beforeA = await bal(alice);
    await (await distributor.connect(alice).claim(0)).wait();
    const gainedA = (await bal(alice)) - beforeA;
    check("alice claimed ~6 ETH (minus gas)", gainedA < ETH(6) && gainedA > ETH(5.99));
    check("claimable is 0 after claim", (await distributor.claimable(0, await A(alice))) === 0n);
    await expectRevert("double claim", distributor.connect(alice).claim(0));
    const beforeB = await bal(bob);
    await (await distributor.connect(bob).claim(0)).wait();
    const gainedB = (await bal(bob)) - beforeB;
    check("bob claimed ~4 ETH (minus gas)", gainedB < ETH(4) && gainedB > ETH(3.99));
    check("distributor ETH drained to 0", (await bal(distributor)) === 0n);
    // restore balances to 600 / 400 for the ERC-20 distribution
    await (await token.connect(bob).transfer(await A(alice), ETH(100))).wait();
  }

  console.log("\nDividendDistributor (ERC-20 payout)");
  {
    // A second RWAToken instance acts as the (compliance) payout token.
    const payout = await deploy("RWAToken", owner,
      ["Dividend USD", "DUSD", 1000000, ethers.ZeroAddress, 0]);
    for (const s of [owner, alice, bob]) await (await payout.connect(owner).setAllowlisted(await A(s), true)).wait();
    await (await payout.connect(owner).setAllowlisted(await distributor.getAddress(), true)).wait();
    await (await payout.connect(owner).mint(await A(owner), ETH(1000))).wait();
    await (await payout.connect(owner).approve(await distributor.getAddress(), ETH(1000))).wait();
    await (await distributor.connect(owner).depositERC20(await payout.getAddress(), ETH(1000))).wait();
    check("two distributions recorded", (await distributor.distributionCount()) === 2n);
    check("alice claimable exactly 600 DUSD", (await distributor.claimable(1, await A(alice))) === ETH(600));
    check("bob claimable exactly 400 DUSD", (await distributor.claimable(1, await A(bob))) === ETH(400));
    await (await distributor.connect(alice).claim(1)).wait();
    check("alice received exactly 600 DUSD", (await payout.balanceOf(await A(alice))) === ETH(600));
    await expectRevert("double claim (ERC-20)", distributor.connect(alice).claim(1));
    await (await distributor.connect(bob).claim(1)).wait();
    check("bob received exactly 400 DUSD", (await payout.balanceOf(await A(bob))) === ETH(400));
    check("distributor payout balance drained", (await payout.balanceOf(await distributor.getAddress())) === 0n);
  }

  await server.close();
  console.log(`\nRESULT: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
main().catch(e => { console.error(e); process.exit(1); });
