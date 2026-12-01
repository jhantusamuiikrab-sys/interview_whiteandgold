import { Pool, types } from "pg";

// NUMERIC (OID 1700) comes back from pg as a string; the API exposes budget as a number.
types.setTypeParser(1700, (value) => parseFloat(value));
console.log(process.env.DATABASE_URL)
const connectionString = process.env.DATABASE_URL;
const isLocal = /@(localhost|127\.0\.0\.1)[:/]/.test(connectionString ?? "");

// Reuse one pool across hot reloads in dev and across warm serverless invocations.
const globalForPool = globalThis as unknown as { __leadsPool?: Pool };

const pool =
  globalForPool.__leadsPool ??
  new Pool({
    connectionString,
    ssl: isLocal ? false : { rejectUnauthorized: false },
    max: 5,
  });

globalForPool.__leadsPool = pool;

pool.on("error", (error) => {
  console.error("Unexpected PostgreSQL error:", error);
});

export default pool;
