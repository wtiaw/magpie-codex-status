import { spawn } from "node:child_process";
import { isAbsolute } from "node:path";

// Only Magpie gets the OAuth callback. Discard its console output, including URLs.
export function browserSignIn(exe, signal, mode = "relogin", start = spawn) {
  if (typeof mode === "function") {
    start = mode;
    mode = "relogin";
  }
  if (!exe || !isAbsolute(exe)) return Promise.resolve(false);
  return new Promise(resolve => {
    const child = start(exe, ["accounts", "add", "codex"], {
      shell: false, windowsHide: true, stdio: "ignore", timeout: 5 * 60_000, signal
    });
    child.once("error", () => resolve(false));
    child.once("close", code => resolve(code === 0));
  });
}
