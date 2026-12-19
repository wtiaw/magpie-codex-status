(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  const zh = (params.get("lang") || navigator.language).startsWith("zh");
  const desktop = location.hostname === "127.0.0.1" && location.pathname === "/";
  const token = document.querySelector('meta[name="page-token"]').content;
  document.documentElement.lang = zh ? "zh-CN" : "en";
  document.documentElement.dataset.theme = params.get("theme") === "dark" ? "dark" : "light";
  const t = (cn, en) => zh ? cn : en;
  const labels = {
    title: t("Codex 订阅", "Codex subscriptions"), refresh:t("刷新", "Refresh"),
    signin:t("登录 Codex", "Sign in to Codex"), cancel:t("取消", "Cancel"),
    continue:t("打开浏览器", "Open browser"),
    question:t("Magpie 将在本机浏览器打开 ChatGPT 登录页。选用已有账号可更新登录，选用其他账号会添加新订阅账号。", "Magpie will open ChatGPT in this computer’s browser. Choose an existing account to renew its sign-in or a different account to add it."),
    identity:t("账号与状态", "Account & status"), quota:t("剩余额度", "Quota remaining"),
    date:t("订阅到期时间", "Plan end date"),
    cached:t("显示 Magpie 最近读取的额度。时间按本地时区显示。", "Quotas use Magpie’s last reading. Times are local."),
    help:t("如何重新登录？", "How do I sign in again?"),
    guide:t("在 Magpie 的供应商页面选择 ChatGPT 账号并重新登录，或在运行 Magpie 的电脑上执行下方命令。在浏览器中完成验证后回到这里刷新。", "Use the ChatGPT account in Magpie’s Providers page, or run this command on the computer running Magpie. Finish verification in the browser, then refresh here.")
  };
  for (const [id, label] of Object.entries(labels)) $(id).textContent = label;
  $("sort").setAttribute("aria-label", t("排序", "Sort accounts"));
  [...$("sort").options].forEach((o, i) => o.textContent = [
    t("最早到期", "Soonest expiry"), t("剩余额度最少", "Lowest quota"), t("原始顺序", "Original order")
  ][i]);

  const D = 86400000;
  const pad = x => String(x).padStart(2, "0");
  function date(timestamp) {
    const d = new Date(timestamp);
    return [d.getFullYear(), pad(d.getMonth()+1), pad(d.getDate())].join("-") + " " + pad(d.getHours()) + ":" + pad(d.getMinutes());
  }
  function node(tag, text, cls) {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text != null) el.textContent = text;
    return el;
  }
  function message(id, value) {
    $(id).hidden = !value;
    $(id).textContent = value || "";
  }
  function remaining(w, now) {
    return w.stale || (w.reset && w.reset <= now) ? null : w.remaining;
  }
  function minimum(r, now) {
    return Math.min(Infinity, ...r.windows.map(w => remaining(w, now) ?? Infinity));
  }
  function state(r, now) {
    if (r.issue === "login") return [t("需检查登录", "Check sign-in"), "bad"];
    if (r.issue === "read") return [t("额度读取失败", "Quota read failed"), "warn"];
    if (r.enabled === false) return [t("已停用", "Disabled"), "quiet"];
    if (r.issue === "missing") return [t("暂无额度记录", "No quota reading"), "quiet"];
    if (minimum(r, now) === 0) return [t("部分额度已用完", "Quota exhausted"), "warn"];
    if (r.enabled === true) return [t("已启用", "Enabled"), "good"];
    return [t("状态未知", "Status unknown"), "quiet"];
  }
  function planEnd(r, now) {
    if (!r.until) return [t("到期时间未知", "Date unknown"), "quiet"];
    const left = r.until - now;
    if (left <= 0) return r.renew ? [t("待确认续订", "Check renewal"), "warn"] : [t("已到期", "Plan ended"), "bad"];
    const days = Math.ceil(left / D);
    const when = left < D ? t("24 小时内", "within 24h") : t(days + " 天后", "in " + days + (days === 1 ? " day" : " days"));
    return [zh ? when + (r.renew ? "续订" : "到期") : (r.renew ? "Renews " : "Ends ") + when, left <= 7 * D ? "warn" : ""];
  }
  function renderRow(r, now) {
    const line = node("div", null, "line");
    line.setAttribute("role", "row");
    function cell(cls) {
      const cell = node("div", null, cls);
      cell.setAttribute("role", "cell");
      line.append(cell);
      return cell;
    }
    const who = cell("who"), meters = cell("meters"), ends = cell("ends");
    const account = node("div", null, "account");
    account.append(node("strong", r.label));
    if (r.plan) account.append(node("span", r.plan, "plan"));
    const [status, tone] = state(r, now);
    const statusLabel = node("div", status, "secondary " + tone);
    statusLabel.append(node("span", " · #" + r.number, "quiet"));
    who.append(account, statusLabel);
    if (r.readAt) meters.title = t("上次读取 ", "Last read ") + date(r.readAt);
    if (!r.windows.length) meters.append(node("small", t("暂无额度数据", "No reading")));
    for (const w of r.windows) {
      const v = remaining(w, now);
      const bar = node("div", null, "meter");
      if (w.reset) bar.title = t("额度重置 ", "Resets ") + date(w.reset);
      const period = w.period || t("额度", "Quota");
      bar.append(node("span", zh ? period.replace(/h$/, " 小时").replace(/d$/, " 天").replace(/m$/, " 分").replace(/w$/, " 周") : period, "period"));
      if (v === null) {
        bar.append(node("small", w.unlimited ? t("不限", "Unlimited") :
          w.stale || (w.reset && w.reset <= now) ? t("等待更新", "Awaiting update") : t("未知", "Unknown")));
      } else {
        const track = node("span", null, "track");
        const ink = v === 0 ? "bad" : v <= 15 ? "warn" : "good";
        const fill = node("i", null, ink);
        fill.style.width = v + "%";
        track.append(fill);
        bar.append(track, node("span", (v > 0 && v < 1 ? "<1" : +v.toFixed(1)) + "%", "value " + ink));
      }
      meters.append(bar);
    }
    const [hint, color] = planEnd(r, now);
    ends.append(node("time", r.until ? date(r.until) : "—"), node("small", hint, color));
    return line;
  }

  let rows = [], filter = "all", busy = false, waiting = false, available = false;
  function render() {
    const now = Date.now();
    const sets = {
      all: rows,
      attention: rows.filter(r => ["bad", "warn"].includes(state(r, now)[1]) || (r.until && r.until <= now)),
      soon: rows.filter(r => r.until > now && r.until <= now + 7 * D)
    };
    const names = { all:t("全部", "All"), attention:t("需关注", "Needs attention"), soon:t("7 天内到期", "Next 7 days") };
    for (const b of $("filters").children) {
      const key = b.dataset.filter;
      b.replaceChildren(names[key], node("span", sets[key].length));
      b.setAttribute("aria-pressed", String(key === filter));
    }
    const view = sets[filter].slice();
    if ($("sort").value === "date") view.sort((a,b) => (a.until ?? Infinity) - (b.until ?? Infinity));
    if ($("sort").value === "remaining") view.sort((a,b) => minimum(a, now) - minimum(b, now));
    $("rows").replaceChildren(...view.map(r => renderRow(r, now)));
    $("table").hidden = !view.length;
    message("empty", view.length || (!rows.length && !$("failure").hidden) ? "" : rows.length
      ? t("没有符合此条件的账号。", "No accounts match this filter.")
      : t("还没有 Codex 账号。登录后刷新即可查看。", "No Codex accounts yet. Sign in, then refresh."));
  }
  $("sort").onchange = render;
  for (const b of $("filters").children) b.onclick = () => { filter = b.dataset.filter; render(); };

  async function api(path, data = {}) {
    const result = await fetch(path, {
      method:"POST", headers:{ "X-Page-Token":token, "Content-Type":"application/json" },
      body:JSON.stringify(data), credentials:"omit", redirect:"error", signal:AbortSignal.timeout(10000)
    });
    if (!result.ok) throw Error();
    return result.json();
  }
  function controls() {
    $("signin").disabled = waiting || !$("confirm").hidden;
    $("signin").textContent = waiting ? t("等待登录…", "Waiting…") : labels.signin;
  }
  async function refresh() {
    if (busy) return;
    busy = $("refresh").disabled = true;
    $("refresh").textContent = t("刷新中…", "Refreshing…");
    try {
      const result = await api("status");
      rows = result.rows;
      available = desktop && result.available;
      $("updated").textContent = t("读取缓存于 ", "Cache checked ") + date(Date.now());
      message("failure", result.partial ? t("额度缓存暂时无法读取，请稍后刷新。", "Could not read the quota cache. Refresh later.") : "");
      if (result.login === "waiting" && !waiting) track();
    } catch {
      message("failure", t("读取失败。请检查 Magpie 网关，重新打开插件后再试。", "Read failed. Check the Magpie gateway and reopen the plugin."));
    } finally {
      busy = $("refresh").disabled = false;
      $("refresh").textContent = labels.refresh;
      render();
      controls();
    }
  }
  async function track(start = false) {
    waiting = true;
    controls();
    message("notice", t("请在浏览器中完成登录。未打开浏览器时，请查看下方登录指引。", "Finish sign-in in the browser. If it did not open, see the instructions below."));
    let ok = false;
    try {
      let s = start ? await api("sign-in", {confirm:true}) : await api("progress");
      while (s.login === "waiting") {
        await new Promise(resolve => setTimeout(resolve, 1800));
        s = await api("progress");
      }
      ok = s.login === "done";
    } catch { /* A host restart invalidates this page. */ }
    waiting = false;
    controls();
    message("notice", ok ? t("Magpie 已完成登录。", "Sign-in completed.") :
      t("登录未完成。请在 Magpie 中重试，或查看下方指引。", "Sign-in did not finish. Retry in Magpie or follow the instructions below."));
    if (ok) { filter = "all"; await refresh(); }
  }
  $("refresh").onclick = refresh;
  $("signin").onclick = () => {
    if (!available) {
      $("help").parentElement.open = true;
      $("help").focus();
      return;
    }
    $("confirm").hidden = false;
    controls();
    $("cancel").focus();
  };
  $("cancel").onclick = () => { $("confirm").hidden = true; controls(); $("signin").focus(); };
  $("continue").onclick = () => { $("confirm").hidden = true; track(true); };
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("confirm").hidden) $("cancel").click(); });
  render();
  message("empty", t("正在读取 Magpie 缓存…", "Reading Magpie’s cache…"));
  refresh();
  setInterval(() => { if (!document.hidden && !waiting) refresh(); }, 60000);
})();
