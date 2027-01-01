/** Next.js runs this once when the server starts, before the first page. */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") (await import("./server/start")).start();
}
