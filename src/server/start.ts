import { upkeep } from "./admin";
import { flushOutbox } from "./mail";
import { checkSettings } from "./site";

const run = (job: () => Promise<void>) => job().catch((e) => console.error("Background job failed", e));

/** Checks the settings, then retries failed emails every minute, so they do not wait for someone to use the site. */
export function start() {
  try {
    checkSettings();
  } catch (e) {
    console.error((e as Error).message);
    process.exit(1); // or Next would say "Ready" and answer every page with an error
  }
  setInterval(() => run(flushOutbox), 60_000).unref();
  setInterval(() => run(upkeep), 3_600_000).unref();
  void run(upkeep); // also now: a small host may stop the server before an hour is over
}
