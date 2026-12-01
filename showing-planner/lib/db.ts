import { Pool } from "pg";

// Server-only file. DATABASE_URL never reaches the browser because only API routes import this.
// We keep one pool on "globalThis" so hot-reload in dev doesn't open a new pool every time.
const globalForPg = globalThis as unknown as { pgPool?: Pool };

export const pool =
  globalForPg.pgPool ??
  new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false }, // Supabase requires SSL
    max: 3, // serverless functions: keep it small
  });

globalForPg.pgPool = pool;
