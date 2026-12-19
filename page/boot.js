(async () => {
  const bridge = window.magpie;
  let zh = /^zh/i.test(navigator.language);
  try {
    const theme = await bridge.ready;
    zh = /^zh/i.test(theme.lang || navigator.language);
    const port = Number((await bridge.options.get())?.port ?? 37416);
    if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error();
    const url = new URL(bridge.service || "http://127.0.0.1:" + port + "/", location.href);
    if (bridge.service && (url.origin !== location.origin || !/^https?:$/.test(url.protocol))) throw Error();
    if (!url.pathname.endsWith("/")) url.pathname += "/";
    url.searchParams.set("theme", theme.dark ? "dark" : "light");
    url.searchParams.set("lang", zh ? "zh" : "en");
    location.replace(url.href);
  } catch {
    document.getElementById("loading").textContent = zh
      ? "打开失败。请检查插件端口设置，并从 Magpie 侧栏重新打开。"
      : "Check the plugin port and reopen Codex Status from the Magpie sidebar.";
  }
})();
