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
    add:t("添加账号", "Add account"), relogin:t("重新登录", "Sign in again"), cancel:t("取消", "Cancel"),
    continue:t("打开浏览器", "Open browser"),
    addQuestion:t("Magpie 将在本机浏览器打开 ChatGPT 登录页。请使用一个尚未添加到 Magpie 的账号。", "Magpie will open ChatGPT in this computer’s browser. Use a ChatGPT account that is not already in Magpie."),
    reloginQuestion:t("Magpie 将在本机浏览器打开 ChatGPT 登录页。请在账号选择页面选择需要恢复的原账号。", "Magpie will open ChatGPT in this computer’s browser. On the account picker, choose the existing account you want to sign in again."),
    identity:t("账号与状态", "Account & status"), quota:t("剩余额度", "Quota remaining"),
    date:t("订阅到期时间", "Plan end date"),
    cached:t("显示 Magpie 最近读取的额度。时间按本地时区显示。", "Quotas use Magpie’s last reading. Times are local."),
    help:t("如何重新登录？", "How do I sign in again?"),
    guide:t("添加新账号时选择尚未添加的 ChatGPT 账号。重新登录时选择列表中对应的原账号。也可以在运行 Magpie 的电脑上执行下方命令。完成验证后回到这里刷新。", "Choose a new ChatGPT account when adding one. Choose the matching existing account when signing in again. You can also run this command on the computer running Magpie, then refresh here.")
  };
  for (const [id, label] of Object.entries(labels)) if ($(id)) $(id).textContent = label;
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
  function resetDate(timestamp, now) {
    const d = new Date(timestamp), n = new Date(now);
    return d.toDateString() === n.toDateString() ? pad(d.getHours()) + ":" + pad(d.getMinutes()) : date(timestamp);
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
    const actions = node("div", null, "row-actions");
    const relogin = node("button", labels.relogin, "row-relogin");
    relogin.type = "button";
    relogin.disabled = !available || waiting;
    relogin.addEventListener("click", () => openConfirm("relogin", r.label));
    actions.append(relogin);
    who.append(account, statusLabel, actions);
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
    const resetCard = node("div", null, "reset-card");
    resetCard.append(node("span", t("重置时间", "Reset times"), "reset-title"));
    const resetItems = node("div", null, "reset-items");
    const resetWindows = r.windows.filter(w => w.reset || w.stale);
    if (!resetWindows.length) {
      resetItems.append(node("small", t("未知", "Unknown"), "quiet"));
    } else {
      for (const w of resetWindows) {
        const item = node("span", null, "reset-item");
        const period = w.period || t("额度", "Quota");
        const label = zh ? period.replace(/h$/, " 小时").replace(/d$/, " 天").replace(/m$/, " 分").replace(/w$/, " 周") : period;
        const value = w.reset && w.reset > now ? resetDate(w.reset, now) : t("等待更新", "Awaiting update");
        item.textContent = label + " · " + value;
        resetItems.append(item);
      }
    }
    resetCard.append(resetItems);
    meters.append(resetCard);
    const [hint, color] = planEnd(r, now);
    ends.append(node("time", r.until ? date(r.until) : "—"), node("small", hint, color));
    return line;
  }

  let rows = [], filter = "all", busy = false, waiting = false, available = false, loginMode = null;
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
    const dialogOpen = !$("confirm").hidden;
    $("relogin").disabled = waiting || dialogOpen || !available;
    $("add-account").disabled = waiting || dialogOpen || !available;
    $("relogin").textContent = waiting && loginMode === "relogin" ? t("等待登录…", "Waiting…") : labels.relogin;
    $("add-account").textContent = waiting && loginMode === "add" ? t("等待添加…", "Adding…") : labels.add;
  }
  async function refresh() {
    if (busy) return;
    busy = $("refresh").disabled = true;
    $("refresh").textContent = t("刷新中…", "Refreshing…");
    try {
      const result = await api("status");
      rows = result.rows;
      available = desktop && result.available;
      loginMode = result.loginMode || loginMode;
      $("updated").textContent = t("读取缓存于 ", "Cache checked ") + date(Date.now());
      message("failure", result.partial ? t("额度缓存暂时无法读取，请稍后刷新。", "Could not read the quota cache. Refresh later.") : "");
      if (result.login === "waiting" && !waiting) track(false, loginMode || "relogin");
    } catch {
      message("failure", t("读取失败。请检查 Magpie 网关，重新打开插件后再试。", "Read failed. Check the Magpie gateway and reopen the plugin."));
    } finally {
      busy = $("refresh").disabled = false;
      $("refresh").textContent = labels.refresh;
      render();
      controls();
    }
  }
  async function track(start = false, mode = "relogin") {
    waiting = true;
    loginMode = mode;
    controls();
    message("notice", t("请在浏览器中完成登录。未打开浏览器时，请查看下方登录指引。", "Finish sign-in in the browser. If it did not open, see the instructions below."));
    let ok = false;
    try {
      let s = start ? await api("sign-in", {confirm:true, mode}) : await api("progress");
      while (s.login === "waiting") {
        await new Promise(resolve => setTimeout(resolve, 1800));
        s = await api("progress");
      }
      ok = s.login === "done";
    } catch { /* A host restart invalidates this page. */ }
    waiting = false;
    controls();
    message("notice", ok ? (mode === "add" ? t("新账号已添加到 Magpie。", "The new account was added to Magpie.") : t("账号已重新登录。", "The account was signed in again.")) :
      t("登录未完成。请在 Magpie 中重试，或查看下方指引。", "Sign-in did not finish. Retry in Magpie or follow the instructions below."));
    loginMode = null;
    if (ok) { filter = "all"; await refresh(); }
  }
  $("refresh").onclick = refresh;
  function openConfirm(mode, label = null) {
    if (!available) {
      $("help").parentElement.open = true;
      $("help").focus();
      return;
    }
    $("question").textContent = mode === "add" ? labels.addQuestion :
      (label ? t(`将重新登录 ${label}。邮箱已脱敏，请在浏览器中选择对应的原账号。`, `Signing in again for ${label}. The email is masked here, so choose the matching existing account in the browser.`) : labels.reloginQuestion);
    $("question").dataset.mode = mode;
    $("confirm").hidden = false;
    controls();
    $("cancel").focus();
  }
  $("add-account").onclick = () => openConfirm("add");
  $("relogin").onclick = () => openConfirm("relogin");
  $("cancel").onclick = () => { $("confirm").hidden = true; controls(); $("relogin").focus(); };
  $("continue").onclick = () => { const mode = $("question").dataset.mode || "relogin"; $("confirm").hidden = true; track(true, mode); };
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("confirm").hidden) $("cancel").click(); });
  render();
  message("empty", t("正在读取 Magpie 缓存…", "Reading Magpie’s cache…"));
  refresh();
  setInterval(() => { if (!document.hidden && !waiting) refresh(); }, 60000);
})();
