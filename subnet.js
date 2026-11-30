// Subnetting practice engine. Follows the methods in Jithin's notes:
// valid/invalid (AND, inverse mask, OR), 2^n - 2 for networks,
// block size = 256 - mask octet, hosts = 2^(32-n) - 2, VLSM biggest first.

export const rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
export const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

export function ipToInt(ip) {
  const p = String(ip).trim().split(".");
  if (p.length !== 4) return null;
  let n = 0;
  for (const x of p) {
    if (!/^\d{1,3}$/.test(x)) return null;
    const v = +x;
    if (v > 255) return null;
    n = n * 256 + v;
  }
  return n;
}
export function intToIp(n) {
  n = n >>> 0;
  return [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join(".");
}
export const prefixToMaskInt = (p) => (p === 0 ? 0 : (0xffffffff << (32 - p)) >>> 0);
export const prefixToMask = (p) => intToIp(prefixToMaskInt(p));
export const bin8 = (v) => v.toString(2).padStart(8, "0");
export const ipBin = (ip) => ip.split(".").map((o) => bin8(+o)).join(".");
export function classOf(first) {
  if (first <= 127) return "A";
  if (first <= 191) return "B";
  if (first <= 223) return "C";
  if (first <= 239) return "D";
  return "E";
}
export const defaultPrefix = { A: 8, B: 16, C: 24 };
export function isPrivate(ip) {
  const [a, b] = ip.split(".").map(Number);
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}
// smallest n with 2^n - 2 >= need
export function findN(need) {
  let n = 1;
  while (2 ** n - 2 < need) n++;
  return n;
}
const ordinal = (k) => {
  const s = ["th", "st", "nd", "rd"], v = k % 100;
  return k + (s[(v - 20) % 10] || s[v] || s[0]);
};
const octetName = ["1st", "2nd", "3rd", "4th"];
// block size and the octet it sits in (last octet that has ones)
export function blockInfo(prefix) {
  const idx = Math.floor((prefix - 1) / 8); // 0..3
  const maskOct = (prefixToMaskInt(prefix) >>> (24 - idx * 8)) & 255;
  return { block: 256 - maskOct, octet: idx, octetName: octetName[idx], maskOct };
}

// ---------- answer checking ----------
const clean = (s) => String(s ?? "").trim().replace(/\s+/g, "");
export function sameIp(a, b) {
  const x = ipToInt(clean(a));
  return x !== null && x === ipToInt(b);
}
export function sameNum(a, b) {
  const x = clean(a).replace(/,/g, "").replace(/^\//, "");
  return x !== "" && /^\d+$/.test(x) && +x === +b;
}
export function samePrefix(a, b) {
  return sameNum(clean(a).replace(/^\//, ""), b);
}
export const sameText = (a, b) => clean(a).toLowerCase() === clean(b).toLowerCase();

// ---------- random address helpers ----------
function randomIpInClass(cls) {
  let a;
  if (cls === "A") a = pick([10, 10, rnd(1, 126)]);
  else if (cls === "B") a = pick([172, rnd(128, 191)]);
  else a = pick([192, 192, rnd(192, 223)]);
  let b = rnd(0, 255);
  if (a === 172 && Math.random() < 0.7) b = rnd(16, 31);
  if (a === 192 && Math.random() < 0.8) b = 168;
  return intToIp(((a << 24) >>> 0) + (b << 16) + (rnd(0, 255) << 8) + rnd(0, 255));
}

// ---------- 1. Valid / invalid ----------
export function genValid() {
  const cls = pick(["A", "B", "C", "C"]);
  const useDefault = Math.random() < 0.3;
  const prefix = useDefault ? defaultPrefix[cls] : rnd(defaultPrefix[cls] + 1, 30);
  let ipInt = ipToInt(randomIpInClass(cls));
  const m = prefixToMaskInt(prefix);
  const net = (ipInt & m) >>> 0;
  const bc = (net | (~m >>> 0)) >>> 0;
  const r = Math.random();
  if (r < 0.18) ipInt = net; else if (r < 0.36) ipInt = bc;
  const ip = intToIp(ipInt);
  const inv = (~m) >>> 0;
  const valid = ipInt !== net && ipInt !== bc;
  return {
    type: "valid", cls, prefix, useDefault, ip,
    mask: intToIp(m), inverse: intToIp(inv), network: intToIp(net), broadcast: intToIp(bc),
    first: intToIp(net + 1), last: intToIp(bc - 1), valid,
    reason: valid ? "It is inside the assignable range, so it is VALID."
      : ipInt === net ? "It is the NETWORK address, so it is INVALID."
      : "It is the BROADCAST address, so it is INVALID.",
  };
}

// ---------- 2. Subnetting (given network + number of networks) ----------
export function genSubnet() {
  const cls = pick(["C", "C", "B", "A"]);
  const base = cls === "C" ? `192.168.${rnd(0, 255)}.0` : cls === "B" ? `172.${rnd(16, 31)}.0.0` : pick(["10.0.0.0", "100.0.0.0", "30.0.0.0", `${rnd(11, 126)}.0.0.0`]);
  const hostBits = 32 - defaultPrefix[cls];
  const maxN = cls === "C" ? 6 : cls === "B" ? 12 : 14;
  const N = rnd(2, maxN);
  const lo = Math.max(1, 2 ** (N - 1) - 2 + 1);
  const need = rnd(lo, 2 ** N - 2);
  const prefix = defaultPrefix[cls] + N;
  const { block, octetName: oct } = blockInfo(prefix);
  const k = rnd(0, Math.min(need - 1, 20));
  const size = 2 ** (hostBits - N);
  const netInt = ipToInt(base) + k * size;
  return {
    type: "subnet", cls, base, defMask: prefixToMask(defaultPrefix[cls]), need, N, prefix,
    mask: prefixToMask(prefix), block, blockOctet: oct, k, kName: ordinal(k),
    network: intToIp(netInt), first: intToIp(netInt + 1), last: intToIp(netInt + size - 2),
    broadcast: intToIp(netInt + size - 1),
  };
}

// ---------- 3. CIDR ----------
export function genCidr() {
  let n;
  do n = rnd(9, 30); while (n % 8 === 0);
  const b = blockInfo(n);
  return { type: "cidr", prefix: n, mask: prefixToMask(n), block: b.block, blockOctet: b.octetName, hostBits: 32 - n, hosts: 2 ** (32 - n) - 2 };
}

// ---------- 4. VLSM ----------
export function genVlsm() {
  const cls = pick(["C", "C", "B", "A"]);
  const base = cls === "C" ? `192.168.${rnd(0, 255)}.0` : cls === "B" ? `172.${rnd(16, 31)}.0.0` : "10.0.0.0";
  const count = rnd(3, 4);
  const hRange = cls === "C" ? [2, 6] : cls === "B" ? [2, 13] : [2, 15];
  const cap = 2 ** (32 - defaultPrefix[cls]);
  let hs;
  for (;;) {
    hs = Array.from({ length: count }, () => rnd(hRange[0], hRange[1]));
    if (hs.reduce((s, h) => s + 2 ** h, 0) <= cap) break;
  }
  const needs = hs.map((h) => rnd(h === 2 ? 1 : 2 ** (h - 1) - 1, 2 ** h - 2));
  const sorted = [...needs].sort((a, b) => b - a);
  let cur = ipToInt(base);
  const nets = sorted.map((need) => {
    const h = findN(need) < 2 ? 2 : findN(need);
    const size = 2 ** h;
    const r = { need, h, prefix: 32 - h, network: intToIp(cur), broadcast: intToIp(cur + size - 1) };
    cur += size;
    return r;
  });
  return { type: "vlsm", cls, base, needs, nets };
}

// ---------- 5. Class and private/public ----------
export function genClass() {
  let ip;
  if (Math.random() < 0.4) {
    ip = pick([
      () => `10.${rnd(0, 255)}.${rnd(0, 255)}.${rnd(1, 254)}`,
      () => `172.${rnd(16, 31)}.${rnd(0, 255)}.${rnd(1, 254)}`,
      () => `192.168.${rnd(0, 255)}.${rnd(1, 254)}`,
    ])();
  } else {
    let a;
    do a = rnd(1, 255); while (a === 127 || a === 10 || a === 0);
    let b = rnd(0, 255);
    if (a === 172) b = pick([rnd(0, 15), rnd(32, 255)]);
    if (a === 192 && b === 168) b = 169;
    ip = `${a}.${b}.${rnd(0, 255)}.${rnd(1, 254)}`;
  }
  const cls = classOf(+ip.split(".")[0]);
  return { type: "class", ip, cls, priv: ["A", "B", "C"].includes(cls) ? (isPrivate(ip) ? "Private" : "Public") : null };
}

export const TYPES = [
  { id: "valid", name: "Valid / invalid", gen: genValid, desc: "Find network, broadcast and range, then say valid or invalid" },
  { id: "subnet", name: "Subnetting", gen: genSubnet, desc: "Find N, new mask, block size and a network's range" },
  { id: "cidr", name: "CIDR (/n)", gen: genCidr, desc: "Find mask, block size and hosts" },
  { id: "vlsm", name: "VLSM", gen: genVlsm, desc: "Give each network its prefix, address and broadcast" },
  { id: "class", name: "Class & private/public", gen: genClass, desc: "Find the class and whether it is private" },
];

// Fields to fill for each type: {key, label, check(value) -> bool, answer}
export function fieldsFor(q) {
  const ipF = (key, label, ans) => ({ key, label, answer: ans, check: (v) => sameIp(v, ans), kind: "ip" });
  const numF = (key, label, ans) => ({ key, label, answer: String(ans), check: (v) => sameNum(v, ans), kind: "num" });
  switch (q.type) {
    case "valid": return [
      ...(q.useDefault ? [] : [ipF("mask", `Mask for /${q.prefix}`, q.mask)]),
      ipF("network", "Network address (IP AND mask)", q.network),
      ipF("inverse", "Inverse mask (255.255.255.255 − mask)", q.inverse),
      ipF("broadcast", "Broadcast address (IP OR inverse)", q.broadcast),
      ipF("first", "First usable", q.first),
      ipF("last", "Last usable", q.last),
      { key: "valid", label: "Valid or invalid?", answer: q.valid ? "Valid" : "Invalid", choices: ["Valid", "Invalid"], check: (v) => v === (q.valid ? "Valid" : "Invalid"), kind: "choice" },
    ];
    case "subnet": return [
      numF("N", "N (2^n − 2 ≥ needed)", q.N),
      ipF("mask", "New mask", q.mask),
      numF("block", `Block size (in the ${q.blockOctet} octet)`, q.block),
      ipF("network", `${q.kName} network address`, q.network),
      ipF("first", `${q.kName} network: first usable`, q.first),
      ipF("last", `${q.kName} network: last usable`, q.last),
      ipF("broadcast", `${q.kName} network: broadcast`, q.broadcast),
    ];
    case "cidr": return [
      ipF("mask", "Mask", q.mask),
      numF("block", `Block size (in the ${q.blockOctet} octet)`, q.block),
      numF("hosts", "Hosts per network", q.hosts),
    ];
    case "vlsm": return q.nets.flatMap((n, i) => [
      { key: `p${i}`, label: `${n.need} hosts: prefix`, answer: "/" + n.prefix, check: (v) => samePrefix(v, n.prefix), kind: "num", group: i },
      { key: `n${i}`, label: `${n.need} hosts: network address`, answer: n.network, check: (v) => sameIp(v, n.network), kind: "ip", group: i },
      { key: `b${i}`, label: `${n.need} hosts: broadcast`, answer: n.broadcast, check: (v) => sameIp(v, n.broadcast), kind: "ip", group: i },
    ]);
    case "class": return [
      { key: "cls", label: "Class", answer: q.cls, choices: ["A", "B", "C", "D", "E"], check: (v) => v === q.cls, kind: "choice" },
      ...(q.priv ? [{ key: "priv", label: "Private or public?", answer: q.priv, choices: ["Private", "Public"], check: (v) => v === q.priv, kind: "choice" }] : []),
    ];
  }
}

export function questionText(q) {
  switch (q.type) {
    case "valid": return `Is <b>${q.ip}</b> ${q.useDefault ? `(Class ${q.cls}, mask <b>${q.mask}</b>)` : `<b>/${q.prefix}</b>`} a valid IP for a device?`;
    case "subnet": return `Network <b>${q.base}</b> (Class ${q.cls}, mask ${q.defMask}). You need <b>${q.need}</b> networks. Find N, the new mask and block size, then the <b>${q.kName}</b> network (count from 0th).`;
    case "cidr": return `For <b>/${q.prefix}</b>, find the mask, block size and number of hosts.`;
    case "vlsm": return `Network <b>${q.base}</b>. Host needs: <b>${q.needs.join(", ")}</b>. Use VLSM (biggest first). Rows are already sorted biggest to smallest.`;
    case "class": return `IP address <b>${q.ip}</b>. Which class is it${q.priv ? ", and is it private or public" : ""}?`;
  }
}

// Detailed step-by-step working, in the teacher's method. Returns HTML.
export function working(q) {
  const code = (s) => `<pre class="code">${s}</pre>`;
  switch (q.type) {
    case "valid": {
      const ipb = ipBin(q.ip), mb = ipBin(q.mask), ib = ipBin(q.inverse);
      return [
        q.useDefault ? `<p><b>Mask:</b> Class ${q.cls} default mask = ${q.mask}.</p>` :
          `<p><b>Mask:</b> /${q.prefix} means the first ${q.prefix} bits are 1 → <b>${q.mask}</b>.</p>`,
        `<p><b>Step 1 – Network address (AND).</b> 1 AND 1 = 1, anything with 0 = 0.</p>`,
        code(`IP    : ${ipb}\nMask  : ${mb}\nAND   : ${ipBin(q.network)}  = ${q.network}`),
        `<p><b>Step 2 – Inverse mask</b> = 255.255.255.255 − ${q.mask} = <b>${q.inverse}</b>.</p>`,
        `<p><b>Step 3 – Broadcast (OR with the inverse mask).</b> 0 OR 0 = 0, anything with 1 = 1.</p>`,
        code(`IP      : ${ipb}\nInverse : ${ib}\nOR      : ${ipBin(q.broadcast)}  = ${q.broadcast}`),
        `<p><b>Step 4 – Assignable range</b> = network + 1 to broadcast − 1 = <b>${q.first} – ${q.last}</b>.</p>`,
        `<p><b>Step 5 – Check:</b> ${q.ip}. ${q.reason}</p>`,
      ].join("");
    }
    case "subnet": {
      const tries = [];
      for (let n = 1; n <= q.N; n++) tries.push(`2^${n} − 2 = ${2 ** n - 2} ${2 ** n - 2 >= q.need ? "≥ " + q.need + " ✔ (yes)" : "(no)"}`);
      const defP = defaultPrefix[q.cls];
      const newMaskBin = ipBin(q.mask);
      return [
        `<p><b>Step 1 – Find N</b> (2^n − 2 ≥ ${q.need}):</p>`, code(tries.join("\n")), `<p>So <b>N = ${q.N}</b>.</p>`,
        `<p><b>Step 2 – New mask.</b> Default ${q.defMask} (/${defP}). Add ${q.N} ones from the left into the host side${q.N > 8 ? " – fill 8 ones per octet, the leftover goes into the next octet" : ""}:</p>`,
        code(`${ipBin(q.defMask)}\n${newMaskBin}  = ${q.mask}  (/${q.prefix})`),
        `<p><b>Step 3 – Block size</b> = 256 − ${256 - q.block} = <b>${q.block}</b>, in the <b>${q.blockOctet} octet</b> (the last octet that has ones).</p>`,
        `<p><b>Step 4 – The ${q.kName} network.</b> Count from 0th. Each network moves by ${q.block} in the ${q.blockOctet} octet${q.blockOctet !== "4th" ? " (when it passes 255, carry 1 to the octet on the left)" : ""}.</p>`,
        code(`Network address : ${q.network}\nFirst usable    : ${q.first}   (network + 1)\nLast usable     : ${q.last}   (broadcast − 1)\nBroadcast       : ${q.broadcast}   (next network − 1)`),
      ].join("");
    }
    case "cidr":
      return [
        `<p><b>Mask:</b> /${q.prefix} = first ${q.prefix} bits are 1:</p>`,
        code(`${ipBin(q.mask)}  = ${q.mask}`),
        `<p><b>Block size</b> = 256 − ${256 - q.block} = <b>${q.block}</b> (in the ${q.blockOctet} octet, the last octet with ones).</p>`,
        `<p><b>Host bits</b> = 32 − ${q.prefix} = ${q.hostBits}. <b>Hosts</b> = 2^${q.hostBits} − 2 = <b>${q.hosts.toLocaleString("en-IN")}</b>.</p>`,
      ].join("");
    case "vlsm":
      return [
        `<p><b>Step 1 – Sort</b> biggest to smallest: ${q.nets.map((n) => n.need).join(", ")}.</p>`,
        `<p><b>Step 2 – For each, find h</b> where 2^h − 2 ≥ hosts. Prefix = 32 − h.</p>`,
        code(q.nets.map((n) => `${String(n.need).padStart(6)} hosts: 2^${n.h} − 2 = ${2 ** n.h - 2}  → h = ${n.h} → /${n.prefix}`).join("\n")),
        `<p><b>Step 3 – Place them.</b> The first starts at ${q.base}. Each next one starts right after the previous broadcast.</p>`,
        code(q.nets.map((n) => `/${n.prefix}  ${n.network.padEnd(15)} → broadcast ${n.broadcast}`).join("\n")),
      ].join("");
    case "class": {
      const a = +q.ip.split(".")[0];
      return `<p>Look at the <b>first number only</b>: ${a}. 0-127 A, 128-191 B, 192-223 C, 224-239 D, 240-255 E → <b>Class ${q.cls}</b>.</p>` +
        (q.priv ? `<p>Private ranges: 10.0.0.0 – 10.255.255.255, 172.16.0.0 – 172.31.255.255, 192.168.0.0 – 192.168.255.255 → <b>${q.priv}</b>.</p>` : "");
    }
  }
}

// Learn-mode hint shown before each field
export function hintFor(q, key) {
  const h = {
    valid: {
      mask: `/${q.prefix}: write ${q.prefix} ones from the left, then turn each octet into a number (8 ones = 255).`,
      network: "Write the IP and the mask in binary and AND them (1 only where both are 1). Shortcut: where the mask is 255 keep the IP number, where it is 0 write 0.",
      inverse: `255.255.255.255 minus the mask, octet by octet.`,
      broadcast: "OR the IP with the inverse mask (1 where either is 1). The host bits all become 1.",
      first: "Network address + 1 (on the last octet).",
      last: "Broadcast address − 1 (on the last octet).",
      valid: "If the IP is exactly the network or the broadcast address → invalid. Otherwise valid.",
    },
    subnet: {
      N: "Try n = 1, 2, 3… until 2^n − 2 is equal to or more than the networks needed.",
      mask: "Add N ones into the host side of the default mask. 8 ones per octet; the leftover goes to the next octet.",
      block: "256 − the mask value in the last octet that has ones.",
      network: `Network number × block size, counted from 0th. Here: ${q.k} × ${q.block}${q.blockOctet !== "4th" ? " in the " + q.blockOctet + " octet (carry over 255)" : ""}.`,
      first: "Network address + 1.",
      last: "Broadcast − 1.",
      broadcast: "Next network address − 1.",
    },
    cidr: {
      mask: "Write n ones from the left: 1=128, 2=192, 3=224, 4=240, 5=248, 6=252, 7=254, 8=255.",
      block: "256 − the mask value in the last octet that has ones.",
      hosts: "Host bits = 32 − n. Hosts = 2^(host bits) − 2.",
    },
    class: {
      cls: "First number only: 0-127 A, 128-191 B, 192-223 C, 224-239 D, 240-255 E.",
      priv: "Private: 10.x.x.x, 172.16-31.x.x, 192.168.x.x. Anything else in A, B, C is public.",
    },
  };
  if (q.type === "vlsm") {
    const i = +key.slice(1), n = q.nets[i];
    if (key[0] === "p") return `Find h where 2^h − 2 ≥ ${n.need}. Prefix = 32 − h.`;
    if (key[0] === "n") return i === 0 ? `The first network starts at the given address, ${q.base}.` : "Start right after the previous broadcast (previous broadcast + 1).";
    return `Network + 2^${n.h} − 1 (the block for /${n.prefix} is ${2 ** n.h} addresses).`;
  }
  return h[q.type][key] || "";
}
