import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { readFile, access } from "node:fs/promises";
import { resolve } from "node:path";
import { localGateway, projectAccounts, readSnapshot } from "../lib/accounts.mjs";
import { listen } from "../lib/server.mjs";
import { browserSignIn } from "../lib/signin.mjs";
import plugin from "../index.mjs";

const a = { provider:"codex", kind:"account", user:"alice@example.org", pin:"codex/test-id", on:true };
const q = { provider:"codex", kind:"subscription", pin:a.pin, until:"2027-01-03T00:00:00Z", plan:"plus",
  windows:[{ name:"5 hours", remaining:0 }, { name:"7 days", remaining:70 }] };

test("package has standalone page and runtime", async () => {
  const p = JSON.parse(await readFile(new URL("../package.json", import.meta.url)));
  assert.ok(p.keywords.includes("magpie-page"));
  assert.equal(p.name, plugin.id);
  assert.deepEqual(p.magpie.permissions, []);
  for (const f of [p.main, p.magpie.page.file, p.magpie.page.icon, "page/boot.js"]) {
    await access(new URL("../" + f, import.meta.url));
  }
  await assert.rejects(plugin.server({}, {port:70000}), /port/);
});

test("match by pin and omit keys, unrelated subscriptions and remote results", () => {
  const rows = projectAccounts([a, {...a, kind:"key"}, {...a, provider:"other"}, {...a, pin:"codex/other", on:false}],
    [{...q, pin:"x"}, q, {...q, from:"remote", until:null}]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].until, Date.parse(q.until));
  assert.equal(rows[0].label, "a•••@e•••.org");
  assert.deepEqual(rows[0].windows.map(w => w.remaining), [0,70]);
  assert.equal(rows[1].enabled, false);
  assert.equal(rows[1].issue, "missing");
  assert.equal(rows[1].until, null);
});

test("raw errors, aliases and unexpected labels do not cross into the UI", () => {
  for (const [error, issue] of [["401 detail", "login"], ["network detail", "read"]]) {
    const [row] = projectAccounts([{...a, label:"detail", secret:"detail"}],
      [{...q, error, alias:"detail", plan:"detail", windows:[{name:"detail", display:"detail", text:true}]}]);
    assert.equal(row.issue, issue);
    assert.doesNotMatch(JSON.stringify(row), /detail|alice|example|test-id/);
  }
});

test("stale, text-only, invalid and unlimited windows never show 100% estimates", () => {
  const windows = [{notReadSince:"yesterday"}, {unlimited:true}, {text:true}, {remaining:101}, {remaining:-1}];
  const [row] = projectAccounts([a],[{...q, until:"bad", windows:windows.map(w=>({remaining:100,...w}))}]);
  assert.equal(row.until, null);
  assert.ok(row.windows.every(w=>w.remaining===null));
});

test("only a loopback gateway can be used", () => {
  assert.equal(localGateway("localhost:4000"),"http://127.0.0.1:4000");
  for (const address of ["example.org:3425","127.0.0.1:9@remote","127.0.0.1:65536","127.0.0.1:1/a","192.168.1.5:80"]) {
    assert.throws(()=>localGateway(address));
  }
});

test("reads the two official cached endpoints without following redirects", async () => {
  const seen = [];
  const result = await readSnapshot({MAGPIE_ADDR:"127.0.0.1:3425"},async (url,opts) => {
    seen.push(url);
    assert.equal(opts.redirect, "error");
    return Response.json({data:url.includes("accounts") ? [a] : [q]});
  });
  assert.deepEqual(seen, ["http://127.0.0.1:3425/v1/magpie/accounts?provider=codex",
    "http://127.0.0.1:3425/v1/magpie/quotas?kept=1&holds=0"]);
  assert.equal(result.rows[0].plan, "plus");
  assert.equal(result.partial,false);
});

test("partial quota outage and unavailable gateway are distinct", async () => {
  const r = await readSnapshot({},async url=>url.includes("accounts") ? Response.json({data:[a]}) : Response.error());
  assert.equal(r.partial,true);
  assert.equal(r.rows[0].issue, "missing");
  await assert.rejects(readSnapshot({},async()=>Response.error()));
});

test("Magpie alone handles add and re-login flows, with no shell or captured output",async () => {
  let calls=0;
  let mode = null;
  function mock(exe,args,options) {
    calls++;
    assert.equal(exe,resolve("mock-magpie"));
    assert.deepEqual(args,["accounts","add","codex"]);
    assert.equal(options.shell,false);
    assert.equal(options.stdio,"ignore");
    const child = new EventEmitter();
    queueMicrotask(()=>child.emit("close",0));
    return child;
  }
  assert.equal(await browserSignIn("magpie",undefined,"add",mock),false);
  mode = "relogin";
  assert.equal(await browserSignIn(resolve("mock-magpie"),undefined,mode,mock),true);
  assert.equal(calls,1);
});

async function fixture(t, opt = {}) {
  const s = await listen({port:0, snapshot:async()=>({rows:[],partial:false}), ...opt});
  t.after(()=>s.close());
  const base = "http://127.0.0.1:" + s.port;
  const res = await fetch(base);
  assert.equal(res.headers.get("access-control-allow-origin"),null);
  assert.equal(res.headers.get("cache-control"),"no-store");
  assert.match(res.headers.get("content-security-policy"), /frame-ancestors/);
  const token = (await res.text()).match(/name="page-token" content="([a-f0-9]{64})"/)[1];
  const post = (path,headers={},body="{}") => fetch(base+path,{method:"POST",body,headers:{
    Origin:"null","Content-Type":"application/json","X-Page-Token":token,...headers
  }});
  return {base,post,token};
}

test("only the plugin page can read its snapshot with its per-start token", async t => {
  const {post,base} = await fixture(t);
  const second = await fixture(t);
  for (const h of [{Origin:"https://example.org"},{"X-Page-Token":""},{"X-Page-Token":second.token},{"Content-Type":"text/plain"}]) {
    assert.equal((await post("/status",h)).status,403);
  }
  assert.equal((await fetch(base+"/status")).status,403);
  assert.equal((await post("/other")).status,404);
  const result = await post("/status");
  assert.equal(result.headers.get("access-control-allow-origin"),"null");
  assert.deepEqual((await result.json()).rows,[]);
});

test("requires explicit confirmation and suppresses concurrent sign-in launches",async t => {
  let count=0;
  const modes=[];
  const {post} = await fixture(t,{executable:"fixture",signIn:async(_exe,_signal,mode)=>{count++;modes.push(mode);return true;}});
  assert.equal((await post("/sign-in")).status,400);
  assert.equal(count,0);
  const submit = ()=>post("/sign-in",{},'{"confirm":true,"mode":"add"}');
  const results = await Promise.all([submit(),submit()]);
  assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
  assert.equal(count,1);
  assert.deepEqual(modes,["add"]);
  assert.equal((await (await post("/progress")).json()).login,"done");
});

test("failed loads and failed sign-ins never return the upstream exception", async t => {
  const fail = async()=>{throw Error("fixture-only detail");};
  const {post}=await fixture(t,{snapshot:fail,signIn:fail,executable:"fixture"});
  const r=await post("/status");
  assert.equal(r.status,502);
  assert.equal(await r.text(),"");
  await post("/sign-in",{},'{"confirm":true,"mode":"relogin"}');
  assert.deepEqual(await (await post("/progress")).json(),{login:"failed"});
});
