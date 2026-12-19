import { createServer } from "node:http";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { readSnapshot } from "./accounts.mjs";
import { browserSignIn } from "./signin.mjs";

const random = () => randomBytes(32).toString("hex");
const asset = name => readFile(new URL("../ui/" + name, import.meta.url), "utf8");

export async function listen({ port, snapshot = readSnapshot, signIn = browserSignIn,
  executable = process.env.MAGPIE_EXE }) {
  const [template, css, js] = await Promise.all(["index.html", "style.css", "app.js"].map(asset));
  const token = random();
  const controller = new AbortController();
  let login = "idle", loginMode = null, lastTry = 0, loading;
  const server = createServer(async (req, res) => {
    const { origin, host } = req.headers;
    const own = "http://127.0.0.1:" + server.address().port;
    const send = (code, body = "", type = "text/plain") => {
      res.writeHead(code, { "Content-Type": type + "; charset=utf-8" });
      res.end(body);
    };
    const json = value => send(200, JSON.stringify(value), "application/json");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Content-Type-Options", "nosniff");
    try {
      if (host !== own.slice(7) || (origin && origin !== "null" && origin !== own)) return send(403);
      const path = req.url.split("?")[0];
      if (req.method === "GET" && path === "/") {
        const nonce = random();
        res.setHeader("Content-Security-Policy", [
          "default-src 'none'", "script-src 'nonce-" + nonce + "'",
          "style-src 'unsafe-inline'", "connect-src 'self' " + own,
          "frame-ancestors 'self' http://wails.localhost https://wails.localhost wails://localhost",
          "base-uri 'none'", "form-action 'none'"
        ].join("; "));
        // The HTML is never CORS readable, even by another opaque frame.
        return send(200, template.replace("{{TOKEN}}", token).replace("{{NONCE}}", nonce)
          .replace("{{STYLE}}", () => css).replace("{{SCRIPT}}", () => js), "text/html");
      }
      if (!["/status", "/sign-in", "/progress"].includes(path)) return send(404);
      if (req.method === "OPTIONS") {
        if (origin !== "null" && origin !== own) return send(403);
        res.setHeader("Access-Control-Allow-Origin", origin);
        res.setHeader("Access-Control-Allow-Methods", "POST");
        res.setHeader("Access-Control-Allow-Headers", "X-Page-Token, Content-Type");
        return send(204);
      }
      const provided = req.headers["x-page-token"] || "";
      if (req.method !== "POST" || !origin || !/^[a-f0-9]{64}$/.test(provided) ||
          !timingSafeEqual(Buffer.from(provided), Buffer.from(token)) ||
          req.headers["content-type"] !== "application/json" ||
          req.headers["transfer-encoding"] || Number(req.headers["content-length"] || 0) > 128) return send(403);
      res.setHeader("Access-Control-Allow-Origin", origin);
      if (path === "/status") {
        loading ??= snapshot().finally(() => { loading = null; });
        return json({ ...await loading, login, loginMode, available: !!executable });
      }
      if (path === "/sign-in") {
        if (!executable) return send(409);
        let body = "";
        for await (const chunk of req) body += chunk;
        let request;
        try { request = JSON.parse(body); } catch { return send(400); }
        const mode = request?.mode === "add" || request?.mode === "relogin" ? request.mode : null;
        if (request?.confirm !== true || !mode || Object.keys(request).some(key => !["confirm", "mode"].includes(key))) return send(400);
        if (login === "waiting" || Date.now() - lastTry < 5000) return send(409);
        lastTry = Date.now();
        login = "waiting";
        loginMode = mode;
        Promise.resolve().then(() => signIn(executable, controller.signal, mode))
          .then(ok => { login = ok ? "done" : "failed"; }, () => { login = "failed"; });
      }
      return json({ login });
    } catch {
      return send(502);
    }
  });
  server.requestTimeout = 10_000;
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
  return {
    ok: true, port: server.address().port,
    close() {
      controller.abort();
      return new Promise(resolve => {
        server.close(resolve);
        server.closeAllConnections?.();
      });
    }
  };
}
