// End-to-end check against `wrangler dev` (local simulation, sends no
// real email): `npm run test:local` in ask-worker. Needs .dev.vars (copy
// .dev.vars.example). It posts the form the way a browser does, then
// reads the simulated send_email output that wrangler prints.
import { spawn } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";

const PORT = 8799;
const BASE = `http://127.0.0.1:${PORT}`;
let log = "";

const dev = spawn("npx", ["wrangler", "dev", "--port", String(PORT), "--ip", "127.0.0.1"], {
  shell: true, env: { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "1" },
});
dev.stdout.on("data", (d) => { log += d; });
dev.stderr.on("data", (d) => { log += d; });

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function ready() {
  for (let i = 0; i < 120; i++) {
    if (/Ready on/i.test(log)) return;
    if (/runtime failed to start/i.test(log)) break;
    await wait(500);
  }
  throw new Error("wrangler dev did not start:\n" + log);
}

const sends = () => (log.match(/send_email binding called/g) || []).length;

async function post(pairs) {
  const res = await fetch(`${BASE}/send`, {
    method: "POST", redirect: "manual",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(pairs).toString(),
  });
  await wait(400); // let the simulated send print
  return res.headers.get("location");
}

const good = [
  ["topic", "ai"], ["name", "Test Person"], ["email", "test.person@example.org"],
  ["organisation", "Example Org"], ["tasks", "Sorting the weekly roster email.\nAbout 40 rows."],
  ["often", "Weekly"], ["roles", "Office manager"], ["tools", "Gmail and a spreadsheet"],
  ["sensitive", "Not sure"], ["more", ""], ["website", ""],
];

const results = [];
const check = (name, cond, detail = "") => { results.push([name, !!cond, detail]); };

try {
  await ready();

  const get = await fetch(`${BASE}/`, { redirect: "manual" });
  check("GET goes to the form", get.status === 303 && get.headers.get("location") === "https://aibhlinn.ai/ask.html");

  let before = sends();
  let loc = await post(good);
  check("1. a good post goes to the thank-you page", loc === "https://aibhlinn.ai/thanks.html", loc);
  check("1. ...and produces one email", sends() === before + 1, `${sends() - before} sent`);

  before = sends();
  loc = await post([...good.filter(([k]) => k !== "website"), ["website", "https://spam.example"]]);
  check("2. the honeypot is thanked", loc === "https://aibhlinn.ai/thanks.html", loc);
  check("2. ...and sends nothing", sends() === before, `${sends() - before} sent`);

  before = sends();
  loc = await post(good.filter(([k]) => k !== "tasks"));
  check("3. a missing answer goes to ask-again", loc === "https://aibhlinn.ai/ask-again.html", loc);
  check("3. ...and sends nothing", sends() === before);

  before = sends();
  loc = await post(good);
  check("4. a third post in the minute is still sent", loc === "https://aibhlinn.ai/thanks.html" && sends() === before + 1, loc);

  before = sends();
  loc = await post(good);
  check("5. a fourth post in the minute is held by the rate limit", loc === "https://aibhlinn.ai/ask-again.html", loc);
  check("5. ...and sends nothing", sends() === before);

  // The simulated message: wrangler prints where it saved the raw email.
  const m = log.match(/send_email binding called[\s\S]*?([A-Za-z]:[^\s'"]+?\.eml|\/[^\s'"]+?\.eml)/);
  if (m && existsSync(m[1])) {
    const raw = readFileSync(m[1], "utf8");
    const [head, b64] = raw.split(/\r?\n\r?\n/);
    const body = Buffer.from(b64.replace(/\s+/g, ""), "base64").toString("utf8");
    check("payload: subject carries the topic", /Subject: Ask us \| AI and automation \| Test Person/.test(head));
    check("payload: reply goes to the sender", /Reply-To: Test Person <test.person@example.org>/.test(head));
    console.log("\n----- simulated email -----\n" + head + "\n\n" + body + "---------------------------\n");
  } else {
    console.log("\n----- wrangler output about the send -----\n" + (log.match(/send_email binding called[\s\S]{0,600}/) || ["(none)"])[0]);
  }
} catch (e) {
  check("run", false, e.message);
} finally {
  dev.kill();
  if (process.platform === "win32") spawn("taskkill", ["/pid", String(dev.pid), "/t", "/f"]);
}

for (const [name, ok, detail] of results) console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail && !ok ? `  (${detail})` : ""}`);
const failed = results.filter(([, ok]) => !ok).length;
console.log(failed ? `\n${failed} failed` : `\nAll ${results.length} checks passed.`);
process.exit(failed ? 1 : 0);
