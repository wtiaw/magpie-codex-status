// Optional UI test. Run with playwright-core installed, using a local Chrome.
import { strict as assert } from "node:assert";
import { chromium } from "playwright-core";
import { listen } from "../lib/server.mjs";
import { projectAccounts } from "../lib/accounts.mjs";
import { readFile } from "node:fs/promises";
import { createServer, request } from "node:http";

const now = Date.now();
const date = day => new Date(now + 86400000 * day).toISOString();
const sample = [
  ["alba", "plus", 4, 68, 42], ["ben", "pro", 8, 91, 76],
  ["cora", "plus", 14, 13, 51], ["dion", "plus", 22, 46, 28], ["emily", "team", null, 82, 63]
];
const accounts = sample.map(([name, plan], i) => ({
  user:name + "@example.org", provider:"codex", kind:"account", pin:"codex/" + i, on:true, plan
}));
const quotas = sample.map(([, , days, short, week], i) => ({
  provider:"codex", kind:"subscription", pin:accounts[i].pin,
  until:days && date(days), readAt:date(-0.01), renew:i === 1 ? "auto" : "",
  error:i === 2 ? "sign in again" : "",
  windows:[{ name:"5 hours", remaining:short, resetsAt:date(0.1) },{ name:"7 days", remaining:week, resetsAt:date(2) }]
}));
let state = "ok", launches = 0;
const service = await listen({
  port:0, executable:"fixture",
  signIn:async () => { launches++; return true; },
  snapshot:async () => {
    if (state === "error") throw Error("synthetic");
    return {rows:state === "empty" ? [] : projectAccounts(accounts, quotas), partial:false};
  }
});
const frame = createServer(async (req, res) => {
  if (req.url === "/frame") {
    res.setHeader("Content-Type","text/html");
    return res.end('<style>body{margin:0}iframe{width:100%;height:100%;border:0}</style><iframe sandbox="allow-scripts" src="/page/index.html"></iframe>');
  }
  if (req.url.startsWith("/page/")) {
    const f = req.url.split("/").at(-1);
    const boot = 'window.magpie={ready:Promise.resolve({lang:"zh",dark:false}),options:{get:async()=>({port:' + frame.address().port + '})}};';
    res.setHeader("Content-Type",f.endsWith("js")?"text/javascript":"text/html");
    return res.end(f==="bridge.js"?boot:await readFile(new URL("../page/" + f, import.meta.url)));
  }
  const host = "127.0.0.1:" + service.port;
  const proxy = request("http://" + host + req.url, {
    method:req.method, headers:{ ...req.headers,host }
  }, upstream => {
    res.writeHead(upstream.statusCode,upstream.headers);
    upstream.pipe(res);
  });
  req.pipe(proxy);
});
await new Promise(resolve => frame.listen(0,"127.0.0.1",resolve));
const base = "http://127.0.0.1:" + frame.address().port;
const browser = await chromium.launch({ channel:"chrome", headless:true });
try {
  const page = await browser.newPage({ viewport:{width:940,height:690} });
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("console", m => { if (/Content Security Policy|CORS policy/i.test(m.text())) errors.push(m.text()); });
  await page.goto(base + "/frame");
  const app = page.frameLocator("iframe");
  const find = selector => app.locator(selector);
  await find("#rows .line").first().waitFor({ timeout:5000 });
  assert.equal(await find("#rows .line").count(), 5);
  assert.equal(await find(".reset-card").count(), 5);
  assert.match(await find(".reset-card").first().innerText(), /重置/);
  assert.ok(!(await find("#rows").innerText()).includes("example.org"));
  assert.equal(await find("#add-account").isDisabled(), false);
  assert.equal(await find("#relogin").isDisabled(), false);
  assert.equal(await find("#title").innerText(),"Codex 订阅");
  await page.screenshot({path:"docs/preview.png"});
  await find('[data-filter="attention"]').click();
  assert.equal(await find("#rows .line").count(),1);
  await find('[data-filter="soon"]').click();
  assert.equal(await find("#rows .line").count(),1);
  await find('[data-filter="all"]').click();
  await find("#sort").selectOption("remaining");
  assert.match(await find(".account").first().textContent(), /^c/);
  await find("#add-account").click();
  await find("#cancel").click();
  assert.equal(launches, 0);
  await find("#relogin").click();
  await find("#continue").click();
  await find("#notice").filter({hasText:"重新登录"}).waitFor({timeout:5000});
  assert.equal(launches, 1);
  await find(".row-relogin").first().click();
  assert.match(await find("#question").innerText(), /重新登录|Signing in again/);
  await find("#cancel").click();
  await page.setViewportSize({width:375,height:812});
  await page.goto("http://127.0.0.1:" + service.port + "/?lang=en&theme=dark");
  await page.waitForSelector("#rows .line");
  assert.equal(await page.evaluate(() => document.body.scrollWidth <= innerWidth), true);
  await page.screenshot({path:"docs/mobile.png",fullPage:true});
  state = "empty";
  await page.click("#refresh");
  await page.waitForSelector("#empty");
  state = "error";
  await page.click("#refresh");
  await page.waitForSelector("#failure");
  assert.deepEqual(errors, []);
  console.log("Preview passed: sandbox, masks, filters, order, confirmation, dark, narrow, empty, error");
} finally {
  await browser.close();
  frame.close();
  await service.close();
}
