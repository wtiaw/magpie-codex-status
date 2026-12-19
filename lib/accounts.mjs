// Only these fields can cross from the gateway into the page.
const plans = new Set(["free", "plus", "pro", "team", "business", "enterprise", "edu", "go", "prolite", "pro_light"]);
const time = value => typeof value === "string" && Number.isFinite(Date.parse(value)) ? Date.parse(value) : null;

function masked(value, index) {
  const match = /^([a-z0-9])[^@\s]*@([a-z0-9])[^@\s]*\.([a-z]{2,8})$/i.exec(String(value || ""));
  return match ? match[1] + "•••@" + match[2] + "•••." + match[3] : "#" + (index + 1);
}

function allowance(w) {
  const match = /^(\d{1,4})\s*(hours?|h|days?|d|minutes?|m|weeks?|w)$/i.exec(w.name);
  const stale = !!w.notReadSince;
  const valid = !stale && !w.unlimited && !w.text && Number.isFinite(w.remaining)
    && w.remaining >= 0 && w.remaining <= 100;
  return {
    period: match ? match[1] + match[2][0].toLowerCase() : null,
    remaining: valid ? w.remaining : null, reset: time(w.resetsAt),
    unlimited: !!w.unlimited && !stale, stale
  };
}

export function projectAccounts(accounts, quotas) {
  const index = new Map();
  for (const q of quotas) {
    if (q?.provider === "codex" && q.kind === "subscription" && q.pin && !q.from) index.set(q.pin, q);
  }
  return accounts.filter(a => a?.provider === "codex" && a.kind === "account").map((a, i) => {
    const q = index.get(a.pin);
    const plan = String(q?.plan || a.plan || "").toLowerCase();
    const issue = String(q?.error || q?.readError || "");
    const auth = /\b(?:401|invalid_grant|unauthorized|sign in again|login required|reauthentication required|session expired)\b|重新登录/i.test(issue);
    return {
      number: i + 1, label: masked(a.user, i), plan: plans.has(plan) ? plan : null,
      enabled: typeof a.on === "boolean" ? a.on : null,
      until: time(q?.until), renew: q?.renew === "auto", readAt: time(q?.readAt || q?.asOf),
      issue: auth ? "login" : issue ? "read" : !q ? "missing" : null,
      windows: Array.isArray(q?.windows) ? q.windows.filter(w => w && !w.lane).map(allowance) : []
    };
  });
}

export function localGateway(address = "127.0.0.1:3425") {
  const parts = /^(?:127\.0\.0\.1|localhost|0\.0\.0\.0|\[::1\]|\[::\]|):([0-9]{1,5})$/i.exec(address);
  if (!parts || +parts[1] < 1 || +parts[1] > 65535) throw Error("gateway");
  return "http://" + (address.startsWith("[::1]") ? "[::1]" : "127.0.0.1") + ":" + Number(parts[1]);
}

export async function readSnapshot(env = process.env, request = fetch) {
  const base = localGateway(env.MAGPIE_ADDR || undefined);
  const key = env.MAGPIE_LOCAL_KEY;
  async function read(path) {
    const res = await request(base + "/v1/magpie/" + path, {
      headers: key ? { Authorization: "Bearer " + key } : {},
      redirect: "error", signal: AbortSignal.timeout(6000), proxy: false
    });
    if (!res.ok) throw Error("gateway");
    const payload = await res.json();
    if (!Array.isArray(payload?.data)) throw Error("format");
    return payload.data;
  }
  const [accounts, quotas] = await Promise.all([
    read("accounts?provider=codex"),
    read("quotas?kept=1&holds=0").catch(() => null)
  ]);
  return { rows: projectAccounts(accounts, quotas || []), partial: !quotas };
}
