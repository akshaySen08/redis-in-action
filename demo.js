// Cache-aside product search: check Redis first, fall back to SQL, then store in Redis with a TTL.
const { createClient } = require("redis");
const Database = require("better-sqlite3");

const db = new Database("shop.db", { readonly: true });
const TTL_SECONDS = 10; // short so you can watch it expire

async function searchProducts(redis, term) {
  const key = `search:${term.toLowerCase()}`;

  // 1. Ask Redis first
  const cached = await redis.get(key);
  if (cached) {
    return { source: "REDIS (cache hit)", rows: JSON.parse(cached) };
  }

  // 2. Cache miss -> ask the database (slow: LIKE '%term%' scans the whole table)
  const rows = db
    .prepare("SELECT id, name, category, price FROM products WHERE name LIKE ? LIMIT 5")
    .all(`%${term}%`);

  // 3. Save the answer in Redis, expiring after TTL_SECONDS
  await redis.set(key, JSON.stringify(rows), { EX: TTL_SECONDS });
  return { source: "DATABASE (cache miss)", rows };
}

async function timed(redis, term) {
  const start = process.hrtime.bigint();
  const result = await searchProducts(redis, term);
  const ms = Number(process.hrtime.bigint() - start) / 1e6;
  console.log(`search "${term}" -> ${result.source.padEnd(22)} ${ms.toFixed(2)} ms  (${result.rows.length} rows)`);
  return result;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const redis = createClient({ url: "redis://localhost:6379" });
  await redis.connect();
  await redis.flushDb(); // start clean

  console.log("--- 1. First search: nothing cached yet ---");
  const first = await timed(redis, "Wireless Headphones X1");
  console.log("   first row:", first.rows[0]);

  console.log("\n--- 2. Same search again, 3 times ---");
  for (let i = 0; i < 3; i++) await timed(redis, "Wireless Headphones X1");

  console.log("\n--- 3. What Redis is holding right now ---");
  const keys = await redis.keys("*");
  console.log("keys:", keys);
  console.log("TTL left:", await redis.ttl(keys[0]), "seconds");

  console.log("\n--- 4. Price changes -> invalidate the cache key ---");
  await redis.del("search:wireless headphones x1");
  console.log("deleted key; next search must hit the database again");
  await timed(redis, "Wireless Headphones X1");

  console.log(`\n--- 5. Wait ${TTL_SECONDS + 1}s for the TTL to expire ---`);
  await sleep((TTL_SECONDS + 1) * 1000);
  console.log("keys after expiry:", await redis.keys("*"));
  await timed(redis, "Wireless Headphones X1");

  await redis.quit();
})();