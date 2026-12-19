import { listen } from "./lib/server.mjs";

let current;
let queue = Promise.resolve();

export default {
  id: "magpie-codex-status",
  async server(_input, options) {
    const port = Number(options?.port ?? 37416);
    if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error("Invalid Codex Status port");
    queue = queue.catch(() => {}).then(async () => {
      if (current?.port === port) return current;
      await current?.close();
      const service = await listen({ port });
      const handle = { ...service, close() {
        if (current === handle) current = null;
        return service.close();
      }};
      current = handle;
      return handle;
    });
    return queue;
  }
};
