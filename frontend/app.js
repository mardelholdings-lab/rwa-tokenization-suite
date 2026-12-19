// RWA Tokenization Suite investor dashboard — ethers v6, MetaMask, testnet only.
// Contracts: AssetRegistry + RWAToken + DividendDistributor (see ../contracts).
const REGISTRY_ABI = [
  "function owner() view returns (address)",
  "function assetCount() view returns (uint256)",
  "function getAsset(uint256 assetId) view returns (string name, string identifier, uint256 valuation, bytes32 documentHash, bool active, uint256 registeredAt, address registeredBy)"
];
const RWA_TOKEN_ABI = [
  "function name() view returns (string)",
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
  "function totalSupply() view returns (uint256)",
  "function totalShares() view returns (uint256)",
  "function balanceOf(address account) view returns (uint256)",
  "function allowlisted(address account) view returns (bool)",
  "function owner() view returns (address)",
  "function registry() view returns (address)",
  "function assetId() view returns (uint256)",
  "function transfer(address to, uint256 amount) returns (bool)",
  "function setAllowlisted(address account, bool approved)"
];
const DISTRIBUTOR_ABI = [
  "function owner() view returns (address)",
  "function distributionCount() view returns (uint256)",
  "function getDistribution(uint256 distributionId) view returns (address payoutToken, uint256 amount, uint256 snapshotId, uint256 totalSupply)",
  "function claimable(uint256 distributionId, address account) view returns (uint256)",
  "function claimed(uint256 distributionId, address account) view returns (bool)",
  "function claim(uint256 distributionId)"
];
const ERC20_META_ABI = [
  "function decimals() view returns (uint8)",
  "function symbol() view returns (string)"
];

let provider, signer, account;
const $ = (id) => document.getElementById(id);
const status = (m) => { $("status").textContent = m; };
const ZERO = "0x0000000000000000000000000000000000000000";

async function connect() {
  if (!window.ethereum) { status("MetaMask not detected. Install MetaMask to use this demo."); return; }
  provider = new ethers.BrowserProvider(window.ethereum);
  await provider.send("eth_requestAccounts", []);
  signer = await provider.getSigner();
  account = await signer.getAddress();
  $("account").textContent = "Connected: " + account;
  status("Wallet connected. Paste the three contract addresses and load the dashboard.");
  refresh();
}

function contracts() {
  const registryAddr = $("registryAddr").value.trim();
  const tokenAddr = $("tokenAddr").value.trim();
  const distAddr = $("distAddr").value.trim();
  if (!ethers.isAddress(registryAddr) || !ethers.isAddress(tokenAddr) || !ethers.isAddress(distAddr)) {
    status("Enter valid AssetRegistry, RWAToken and DividendDistributor addresses first.");
    return null;
  }
  return {
    registry: new ethers.Contract(registryAddr, REGISTRY_ABI, signer),
    token: new ethers.Contract(tokenAddr, RWA_TOKEN_ABI, signer),
    distributor: new ethers.Contract(distAddr, DISTRIBUTOR_ABI, signer),
    registryAddr, tokenAddr, distAddr
  };
}

// Payout amounts are denominated in ETH (payoutToken == address(0)) or in an
// arbitrary ERC-20; resolve decimals/symbol per payout token.
const payoutMetaCache = {};
async function payoutMeta(payoutToken) {
  if (payoutToken === ZERO) return { dec: 18, sym: "ETH" };
  if (!payoutMetaCache[payoutToken]) {
    const t = new ethers.Contract(payoutToken, ERC20_META_ABI, signer);
    const dec = await t.decimals().catch(() => 18);
    const sym = await t.symbol().catch(() => "TKN");
    payoutMetaCache[payoutToken] = { dec, sym };
  }
  return payoutMetaCache[payoutToken];
}

async function refresh() {
  const c = contracts(); if (!c || !signer) return;
  try {
    // --- registered asset (asset id comes from the token's registry link) ---
    const linkedRegistry = await c.token.registry();
    const assetId = await c.token.assetId();
    if (linkedRegistry.toLowerCase() !== c.registryAddr.toLowerCase()) {
      status("Note: the RWAToken is linked to registry " + linkedRegistry + " — showing the asset from the registry address you entered anyway.");
    }
    const a = await c.registry.getAsset(assetId);
    $("assetName").textContent = a.name;
    $("assetId").textContent = a.identifier;
    $("assetVal").textContent = Number(a.valuation).toLocaleString("en-US");
    $("assetDoc").textContent = a.documentHash;
    $("assetActive").textContent = a.active ? "Yes" : "No";
    $("assetReg").textContent = new Date(Number(a.registeredAt) * 1000).toLocaleString() + " by " + a.registeredBy;

    // --- your position ---
    const dec = await c.token.decimals();
    const sym = await c.token.symbol().catch(() => "SHARES");
    const f = (v) => ethers.formatUnits(v, dec) + " " + sym;
    $("shareBal").textContent = f(await c.token.balanceOf(account));
    const supply = await c.token.totalSupply();
    const cap = await c.token.totalShares();
    $("supply").textContent = f(supply) + " / " + f(cap);
    const allowed = await c.token.allowlisted(account);
    $("allowStatus").innerHTML = allowed
      ? '<span class="ok">Allowlisted — you can hold, send and receive shares</span>'
      : '<span class="no">NOT allowlisted — your shares are frozen until the owner approves this address</span>';

    // --- owner panel (allowlist administration lives on RWAToken) ---
    const tokenOwner = await c.token.owner();
    $("ownerPanel").style.display =
      tokenOwner.toLowerCase() === account.toLowerCase() ? "block" : "none";

    // --- dividends: one row per distribution, each with its own claim ---
    const count = Number(await c.distributor.distributionCount());
    const list = $("distList");
    list.innerHTML = "";
    let totalByToken = {};
    if (count === 0) {
      list.innerHTML = '<p class="sub" style="margin:0;">No dividend distributions yet.</p>';
      $("totalClaimable").textContent = "—";
    }
    for (let i = 0; i < count; i++) {
      const d = await c.distributor.getDistribution(i);
      const meta = await payoutMeta(d.payoutToken);
      const due = await c.distributor.claimable(i, account);
      const done = await c.distributor.claimed(i, account);
      if (due > 0n) {
        totalByToken[meta.sym] = (totalByToken[meta.sym] || 0n) + due;
        totalByToken[meta.sym + "|dec"] = meta.dec;
      }
      const row = document.createElement("div");
      row.className = "dist";
      const label = document.createElement("span");
      label.textContent = "Distribution #" + i + " — pool " +
        ethers.formatUnits(d.amount, meta.dec) + " " + meta.sym +
        (done ? " — claimed" : " — claimable " + ethers.formatUnits(due, meta.dec) + " " + meta.sym);
      row.appendChild(label);
      if (!done && due > 0n) {
        const btn = document.createElement("button");
        btn.className = "small";
        btn.textContent = "Claim";
        btn.onclick = () => claim(i);
        row.appendChild(btn);
      }
      list.appendChild(row);
    }
    const totals = Object.keys(totalByToken).filter((k) => !k.endsWith("|dec"));
    $("totalClaimable").textContent = totals.length
      ? totals.map((s) => ethers.formatUnits(totalByToken[s], totalByToken[s + "|dec"]) + " " + s).join("  +  ")
      : "0";
    status("Dashboard refreshed.");
  } catch (e) { status("Refresh failed: " + (e.shortMessage || e.message)); }
}

async function transfer() {
  const c = contracts(); if (!c) return;
  const to = $("transferTo").value.trim();
  if (!ethers.isAddress(to)) { status("Enter a valid recipient address."); return; }
  try {
    const dec = await c.token.decimals();
    const amount = ethers.parseUnits($("transferAmt").value || "0", dec);
    if (amount <= 0n) { status("Enter an amount of shares to transfer."); return; }
    if (!(await c.token.allowlisted(account))) { status("You are not allowlisted — transfers from this address revert on-chain."); return; }
    if (!(await c.token.allowlisted(to))) { status("Recipient is not allowlisted — the transfer would revert on-chain. The owner must approve them first."); return; }
    status("Transferring shares… confirm in MetaMask.");
    await (await c.token.transfer(to, amount)).wait();
    status("Shares transferred.");
    refresh();
  } catch (e) { status("Transfer failed: " + (e.shortMessage || e.message)); }
}

async function claim(distributionId) {
  const c = contracts(); if (!c) return;
  try {
    status("Claiming dividend from distribution #" + distributionId + "… confirm in MetaMask.");
    await (await c.distributor.claim(distributionId)).wait();
    status("Dividend claimed.");
    refresh();
  } catch (e) { status("Claim failed: " + (e.shortMessage || e.message)); }
}

async function setAllow(approved) {
  const c = contracts(); if (!c) return;
  const addr = $("allowAddr").value.trim();
  if (!ethers.isAddress(addr)) { status("Enter a valid investor address."); return; }
  try {
    status((approved ? "Approving " : "Removing ") + addr + "… confirm in MetaMask.");
    await (await c.token.setAllowlisted(addr, approved)).wait();
    status(approved ? "Address added to the allowlist." : "Address removed from the allowlist (its shares are frozen until re-approved).");
    refresh();
  } catch (e) { status("Allowlist update failed: " + (e.shortMessage || e.message)); }
}

$("connect").onclick = connect;
$("refresh").onclick = refresh;
$("transfer").onclick = transfer;
$("allowAdd").onclick = () => setAllow(true);
$("allowRemove").onclick = () => setAllow(false);
