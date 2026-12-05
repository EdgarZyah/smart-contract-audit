#!/usr/bin/env node
// Smart contract recon: maps a codebase for audit scoping.
// Usage: node recon.js <path> [--include-tests] [--max-hits N]
// Output: markdown on stdout (files + nSLOC, entry points, risky-pattern leads).
// Zero dependencies. Supports .sol, .vy, .rs (Solana), .move.

const fs = require("fs");
const path = require("path");

const args = process.argv.slice(2);
if (!args.length || args.includes("-h") || args.includes("--help")) {
  console.error("Usage: node recon.js <path> [--include-tests] [--max-hits N]");
  process.exit(1);
}
const root = path.resolve(args[0]);
const includeTests = args.includes("--include-tests");
const maxHitsIdx = args.indexOf("--max-hits");
const MAX_HITS = maxHitsIdx >= 0 ? parseInt(args[maxHitsIdx + 1], 10) : 15;

const SKIP_DIRS = new Set(["node_modules", ".git", "lib", "out", "cache", "artifacts", "target", "build",
  "typechain", "typechain-types", "broadcast", ".anchor", "coverage", "deps", "dependencies"]);
const TEST_RE = /(^|[\/\\])(test|tests|mocks?|script|scripts)([\/\\]|$)|\.t\.sol$|\.s\.sol$|_test\.move$|Mock/i;
const EXT = { ".sol": "solidity", ".vy": "vyper", ".rs": "rust", ".move": "move" };

function walk(dir, out) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) walk(p, out); }
    else if (EXT[path.extname(e.name)]) {
      const rel = path.relative(root, p) || e.name;
      if (!includeTests && TEST_RE.test(rel)) continue;
      out.push(p);
    }
  }
}

// Replace comments with spaces (preserving newlines and offsets), respecting string literals.
function stripComments(src, lang) {
  const out = src.split("");
  const blank = (a, b) => { for (let k = a; k < b; k++) if (out[k] !== "\n") out[k] = " "; };
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i], d = src[i + 1];
    if (lang === "vyper") {
      if (c === "#") { const e = src.indexOf("\n", i); const end = e < 0 ? n : e; blank(i, end); i = end; continue; }
      if ((c === '"' || c === "'") && src.startsWith(c.repeat(3), i)) {
        const e = src.indexOf(c.repeat(3), i + 3); const end = e < 0 ? n : e + 3; blank(i, end); i = end; continue;
      }
    } else {
      if (c === "/" && d === "/") { const e = src.indexOf("\n", i); const end = e < 0 ? n : e; blank(i, end); i = end; continue; }
      if (c === "/" && d === "*") { const e = src.indexOf("*/", i + 2); const end = e < 0 ? n : e + 2; blank(i, end); i = end; continue; }
    }
    if (c === '"' || (c === "'" && lang !== "rust")) { // rust ' is lifetimes/chars; skip
      let j = i + 1;
      while (j < n && src[j] !== c && src[j] !== "\n") { if (src[j] === "\\") j++; j++; }
      blank(i + 1, Math.min(j, n)); // blank string contents so patterns do not match inside strings
      i = j + 1; continue;
    }
    i++;
  }
  return out.join("");
}

const lineOf = (text, idx) => text.slice(0, idx).split("\n").length;

function entryPoints(code, lang) {
  const eps = [];
  let m;
  if (lang === "solidity") {
    const re = /\bfunction\s+(\w+)\s*\(([^)]*)\)([^{;]*)([{;])/g;
    while ((m = re.exec(code))) {
      if (m[4] === ";") continue; // interface / abstract declaration, no body
      const tail = m[3].replace(/\s+/g, " ").trim();
      if (!/\b(external|public)\b/.test(tail)) continue;
      const view = /\b(view|pure)\b/.test(tail);
      const mods = tail.replace(/\b(external|public|view|pure|virtual|override(\([^)]*\))?|returns\s*\(.*\))/g, "")
        .replace(/\s+/g, " ").trim();
      eps.push({ line: lineOf(code, m.index), name: m[1], view, payable: /\bpayable\b/.test(tail), mods });
    }
    const re2 = /\b(receive|fallback)\s*\(\s*\)\s*external([^{]*)\{/g;
    while ((m = re2.exec(code))) eps.push({ line: lineOf(code, m.index), name: m[1], view: false, payable: /payable/.test(m[2]), mods: m[2].trim() });
  } else if (lang === "vyper") {
    const re = /((?:^@\w+(?:\([^)]*\))?\s*\n)+)def\s+(\w+)\s*\(/gm;
    while ((m = re.exec(code))) {
      const decos = m[1];
      if (!/@external/.test(decos)) continue;
      eps.push({ line: lineOf(code, m.index + m[1].length), name: m[2], view: /@(view|pure)/.test(decos),
        payable: /@payable/.test(decos), mods: (decos.match(/@nonreentrant[^\n]*/) || [""])[0] });
    }
  } else if (lang === "rust") {
    const re = /\bpub\s+fn\s+(\w+)\s*(?:<[^>]*>)?\s*\(\s*(\w+)\s*:\s*Context\s*<\s*(?:'\w+\s*,\s*)*(\w+)/g;
    while ((m = re.exec(code))) eps.push({ line: lineOf(code, m.index), name: m[1], view: false, payable: false, mods: `accounts: ${m[3]}` });
    const re2 = /\bfn\s+(process_instruction)\s*\(/g;
    while ((m = re2.exec(code))) eps.push({ line: lineOf(code, m.index), name: m[1], view: false, payable: false, mods: "native entrypoint" });
  } else if (lang === "move") {
    const re = /\b(public(?:\s*\(\s*(?:package|friend)\s*\))?\s+(?:entry\s+)?fun|entry\s+fun|public\s+entry\s+fun)\s+(\w+)/g;
    while ((m = re.exec(code))) {
      const vis = m[1].replace(/\s+/g, " ");
      eps.push({ line: lineOf(code, m.index), name: m[2], view: false, payable: false, mods: vis });
    }
  }
  return eps;
}

// Risky-pattern leads per language: [label, regex]. Leads, not findings.
const PATTERNS = {
  solidity: [
    ["delegatecall", /\.delegatecall\s*\(|\bdelegatecall\s*\(/],
    ["low-level call", /\.call\s*[({]/],
    ["selfdestruct", /\bselfdestruct\s*\(/],
    ["tx.origin", /\btx\.origin\b/],
    ["unchecked block", /\bunchecked\s*\{/],
    ["inline assembly", /\bassembly\s*(\(".*"\)\s*)?\{/],
    ["ecrecover / signature", /\becrecover\s*\(|ECDSA\.recover|SignatureChecker|\bpermit\s*\(/],
    ["abi.encodePacked", /abi\.encodePacked\s*\(/],
    ["spot price / reserves", /getReserves\s*\(|\.slot0\s*\(|balanceOf\s*\(\s*address\s*\(\s*this\s*\)\s*\)/],
    ["share-price read (donation-manipulable?)", /pricePerShare|convertToAssets|exchangeRate\w*\s*\(|getPricePerFullShare/],
    ["oracle read", /latestRoundData|latestAnswer|getPrice\w*\s*\(|consult\s*\(|observe\s*\(|getPriceUnsafe|get_virtual_price|getRate\s*\(/],
    ["raw ERC20 transfer (not safe*)", /(?<!safe)\b(transfer|transferFrom|approve)\s*\(\s*[^)]*,/i],
    ["ETH transfer", /\.(transfer|send)\s*\(\s*[^,)]*\)\s*;|\.call\s*\{\s*value/],
    ["msg.value", /\bmsg\.value\b/],
    ["external callback hooks (ERC721/1155/777)", /_safeMint|onERC721Received|onERC1155Received|tokensReceived|IERC721|IERC1155|ERC777/],
    ["flash loan callback", /onFlashLoan|executeOperation|receiveFlashLoan|uniswapV[23]\w*Callback|\w+Callback\s*\(/],
    ["initializer", /\binitializ(e|er)\b|_disableInitializers/],
    ["upgrade", /_authorizeUpgrade|upgradeTo|ERC1967|StorageSlot/],
    ["block.timestamp / randomness", /block\.(timestamp|prevrandao|difficulty)|blockhash\s*\(/],
    ["downcast", /\buint(8|16|32|64|96|112|128|160|192|224)\s*\(/],
    ["division", /[^\/*]\/[^\/*=]/],
    ["loop", /\bfor\s*\(|\bwhile\s*\(/],
  ],
  vyper: [
    ["raw_call", /\braw_call\s*\(/],
    ["send()", /\bsend\s*\(/],
    ["unsafe math", /\bunsafe_(add|sub|mul|div)\s*\(/],
    ["create proxy/forwarder", /create_(forwarder_to|minimal_proxy_to|copy_of|from_blueprint)/],
    ["nonreentrant", /@nonreentrant/],
    ["convert()", /\bconvert\s*\(/],
    ["ecrecover", /\becrecover\s*\(/],
    ["oracle / price read", /price_oracle|get_virtual_price|latestRoundData|get_p\s*\(/],
    ["block.timestamp", /block\.timestamp/],
    ["selfdestruct", /\bselfdestruct\s*\(/],
  ],
  rust: [
    ["UncheckedAccount / AccountInfo", /UncheckedAccount<|AccountInfo</],
    ["/// CHECK comment (verify claim)", /CHECK:/],
    ["remaining_accounts", /remaining_accounts/],
    ["invoke / invoke_signed", /\binvoke(_signed)?\s*\(/],
    ["init_if_needed", /init_if_needed/],
    ["close / realloc", /\bclose\s*=|realloc/],
    ["create_program_address (bump)", /create_program_address|bump\s*=\s*\w+\.bump|bump\s*:\s*u8/],
    ["raw arithmetic (check overflow-checks)", /[^=!<>]\s[+\-*]\s[^=]/],
    ["as-cast", /\bas\s+(u8|u16|u32|u64|u128|i64|i128|usize)\b/],
    ["unwrap / expect", /\.unwrap\(\)|\.expect\(/],
    ["try_from_slice / unchecked deser", /try_from_slice|unpack_unchecked|try_deserialize_unchecked/],
    ["sysvar from account", /Sysvar|sysvar::/],
    ["oracle", /pyth|switchboard|price_update|get_price/i],
    ["token-2022", /token_2022|Token2022|token_interface|transfer_checked/],
    ["f64 / float", /\bf(32|64)\b/],
  ],
  move: [
    ["public (non-entry) fun: callable by any module", /\bpublic\s+fun\b/],
    ["public(package|friend)", /public\s*\(\s*(package|friend)\s*\)/],
    ["capability type", /\w+Cap\b/],
    ["struct with copy/drop/store", /struct\s+\w+[^{]*has\s+[^{]*(copy|drop|store)/],
    ["shared object", /share_object|public_share_object/],
    ["transfer", /public_transfer|transfer::transfer|primary_fungible_store::transfer|coin::transfer/],
    ["shift (no overflow abort!)", /<<|>>/],
    ["custom checked math", /checked_\w+|mul_div|full_mul|mul_shr|shlw/],
    ["randomness", /sui::random|randomness|#\[randomness\]/],
    ["SignerCapability / refs", /SignerCapability|ExtendRef|TransferRef|DeleteRef|create_signer/],
    ["type_name / generics check", /type_name::get|type_info::type_of/],
    ["dynamic fields", /dynamic_field|dynamic_object_field|Table<|Bag</],
    ["version field", /\bversion\b/],
    ["oracle", /pyth|switchboard|supra|price/i],
  ],
};

// OWASP Smart Contract Top 10 (2026) tag per lead label (first matching rule wins).
const OWASP_TAGS = [
  [/CHECK comment/, "SC01"], // case-sensitive: must not match "check"
  [/delegatecall|upgrade|initializ|create proxy|version field|SignerCapability/i, "SC10"],
  [/tx\.origin|signature|ecrecover|capability|public \(non-entry\)|public\(package|signer|UncheckedAccount|remaining_accounts|sysvar|create_program_address|struct with/i, "SC01"],
  [/spot price|oracle|share-price|price/i, "SC03"],
  [/flash loan/i, "SC04+SC06"],
  [/callback hooks|nonreentrant/i, "SC08"],
  [/low-level call|raw_call|send\(\)|ETH transfer|raw ERC20|invoke|transfer|token-2022/i, "SC06"],
  [/unchecked|unsafe math|raw arithmetic|shift|downcast|as-cast|convert\(\)|custom checked/i, "SC09"],
  [/division|f64/i, "SC07"],
  [/msg\.value|abi\.encodePacked|try_from_slice|type_name|init_if_needed|close \/ realloc|dynamic fields|generics/i, "SC05"],
  [/timestamp|randomness/i, "legacy:randomness"],
  [/loop|selfdestruct|unwrap/i, "legacy:DoS"],
  [/assembly|shared object/i, "SC02"],
];
const owaspTag = (label) => { for (const [re, t] of OWASP_TAGS) if (re.test(label)) return t; return ""; };

const files = [];
if (!fs.existsSync(root)) { console.error(`Path not found: ${root}`); process.exit(1); }
const stat = fs.statSync(root);
if (stat.isFile()) files.push(root); else walk(root, files);
if (!files.length) { console.log(`No .sol/.vy/.rs/.move files found under ${root}`); process.exit(0); }

const report = [];
let totalNsloc = 0;
const langs = {};
for (const f of files) {
  const lang = EXT[path.extname(f)];
  const src = fs.readFileSync(f, "utf8");
  const code = stripComments(src, lang);
  const lines = code.split("\n");
  const nsloc = lines.filter((l) => l.trim().length && !/^[\s{}();]*$/.test(l)).length;
  totalNsloc += nsloc;
  langs[lang] = (langs[lang] || 0) + nsloc;
  const eps = entryPoints(code, lang);
  const hits = {};
  const rawLines = src.split("\n");
  for (const [label, re] of PATTERNS[lang]) {
    const scan = /CHECK/.test(label) ? rawLines : lines; // doc-comment patterns need raw text
    scan.forEach((l, idx) => {
      if (re.test(l)) (hits[label] = hits[label] || []).push(idx + 1);
    });
  }
  report.push({ f: path.relative(process.cwd(), f), lang, nsloc, eps, hits, overflowChecks: null });
}

// Solana: check overflow-checks in Cargo.toml files
const overflowNotes = [];
if (langs.rust) {
  const cargo = [];
  (function find(dir) {
    let es; try { es = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of es) {
      const p = path.join(dir, e.name);
      if (e.isDirectory() && !SKIP_DIRS.has(e.name)) find(p);
      else if (e.name === "Cargo.toml") cargo.push(p);
    }
  })(stat.isFile() ? path.dirname(root) : root);
  for (const c of cargo) {
    const t = fs.readFileSync(c, "utf8");
    if (/\[profile\.release\][^\[]*overflow-checks\s*=\s*true/.test(t)) overflowNotes.push(`${path.relative(process.cwd(), c)}: overflow-checks = true`);
    else if (/\[profile\.release\]/.test(t)) overflowNotes.push(`${path.relative(process.cwd(), c)}: [profile.release] WITHOUT overflow-checks = true (arithmetic wraps!)`);
  }
}

// Version pragmas
const pragmas = new Set();
for (const r of report) {
  const src = fs.readFileSync(path.resolve(process.cwd(), r.f), "utf8");
  const m = src.match(/pragma\s+solidity\s+([^;]+);|#\s*@version\s+(\S+)|#\s*pragma\s+version\s+(\S+)/);
  if (m) pragmas.add(`${r.lang}: ${(m[1] || m[2] || m[3]).trim()}`);
}

const out = [];
out.push(`# Recon: ${path.relative(process.cwd(), root) || "."}`);
out.push("");
out.push(`Total nSLOC: **${totalNsloc}** across ${report.length} files (${Object.entries(langs).map(([k, v]) => `${k}: ${v}`).join(", ")})`);
if (!includeTests) out.push("Tests, mocks, scripts excluded (use --include-tests to include).");
if (pragmas.size) out.push(`Compiler versions: ${[...pragmas].join("; ")}`);
if (overflowNotes.length) { out.push(""); out.push("**Rust overflow checks:**"); overflowNotes.forEach((n) => out.push(`- ${n}`)); }
out.push("");
out.push("## Files (by nSLOC)");
out.push("| File | Lang | nSLOC | Entry points | State-changing |");
out.push("|---|---|---|---|---|");
for (const r of [...report].sort((a, b) => b.nsloc - a.nsloc)) {
  out.push(`| ${r.f} | ${r.lang} | ${r.nsloc} | ${r.eps.length} | ${r.eps.filter((e) => !e.view).length} |`);
}
out.push("");
out.push("## Entry points");
out.push("State-changing functions without an obvious auth modifier are marked ⚠️. Verify each one: auth may be enforced inside the body.");
for (const r of report) {
  if (!r.eps.length) continue;
  out.push(`\n### ${r.f}`);
  for (const e of r.eps) {
    const authLike = /only|auth|admin|owner|role|guard|whenNotPaused|Signer|has_one|Cap|signer|nonReentrant|nonreentrant/i.test(e.mods);
    const flag = !e.view && !authLike && r.lang === "solidity" ? " ⚠️" : "";
    const tags = [e.view ? "view" : "", e.payable ? "payable" : ""].filter(Boolean).join(",");
    out.push(`- L${e.line} \`${e.name}\`${tags ? ` [${tags}]` : ""}${e.mods ? `: ${e.mods.slice(0, 120)}` : ""}${flag}`);
  }
}
out.push("");
out.push("## Risky-pattern leads");
out.push("Grep-level hits; most are benign. Use them to prioritize reading, not as findings. Tags are OWASP SC Top 10 (2026) categories; see references/owasp-sc-top10.md.");
for (const r of report) {
  const keys = Object.keys(r.hits);
  if (!keys.length) continue;
  out.push(`\n### ${r.f}`);
  for (const k of keys) {
    const ls = r.hits[k];
    const tag = owaspTag(k);
    out.push(`- **${k}**${tag ? ` \`${tag}\`` : ""} (${ls.length}): L${ls.slice(0, MAX_HITS).join(", L")}${ls.length > MAX_HITS ? ", …" : ""}`);
  }
}
console.log(out.join("\n"));
