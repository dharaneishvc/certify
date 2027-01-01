// A throwaway Postgres with the tables, on a free port in a temp folder. stop() removes it.
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrate, startLocalDb } from "../db/tools.ts";

function freePort() {
  return new Promise<number>((resolve, reject) => {
    const s = createServer();
    s.once("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address() as AddressInfo;
      s.close(() => resolve(port));
    });
  });
}

export async function tempDb() {
  const dir = mkdtempSync(join(tmpdir(), "certify-test-"));
  const { server, url } = await startLocalDb(await freePort(), dir);
  await migrate(url, () => {});
  return {
    url,
    stop: async () => {
      await server.stop().catch(() => {});
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    },
  };
}
