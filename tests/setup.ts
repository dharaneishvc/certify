import { inject } from "vitest";
import { SAMPLE_MASTER_KEY } from "../src/lib/crypto.ts";

process.env.DATABASE_URL = inject("dbUrl");
process.env.AUTH_SECRET = "only-for-the-tests-0123456789-0123456789";
process.env.MASTER_KEY = SAMPLE_MASTER_KEY;
process.env.APP_URL = "http://localhost:3102";
delete process.env.SSO_ISSUER;
delete process.env.SMTP_HOST;
