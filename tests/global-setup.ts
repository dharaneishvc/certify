// The database for `npm test`: a throwaway one, or your own empty database in TEST_DATABASE_URL.
import type { TestProject } from "vitest/node";
import { migrate } from "../db/tools.ts";
import { tempDb } from "./temp-db.ts";

declare module "vitest" {
  export interface ProvidedContext { dbUrl: string }
}

export default async function setup(project: TestProject) {
  const own = process.env.TEST_DATABASE_URL;
  if (own) {
    await migrate(own, () => {});
    project.provide("dbUrl", own);
    return;
  }
  const { url, stop } = await tempDb();
  project.provide("dbUrl", url);
  return stop;
}
