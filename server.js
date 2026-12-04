// Product search API with Redis cache-aside. Every response says hit/miss and how long each part took.
const express = require("express");
const { createClient } = require("redis");
const Database = require("better-sqlite3");

const PORT = process.env.PORT || 3000;
const TTL_SECONDS = Number(process.env.TTL_SECONDS || 30);
const db = new Database("shop.db", { readonly: true });
const redis = createClient({ url: process.env.REDIS_URL || "redis://localhost:6379" });

const ms = (start) => +(Number(process.hrtime.bigint() - start) / 1e6).toFixed(2);

const app = express();
app.use(express.static("public"));

// GET /api/search?q=headphones
app.get("/api/search", async (req, res) => {
  const total = process.hrtime.bigint();
  const q = String(req.query.q || "").trim().toLowerCase();
  if (!q) return res.status(400).json({ error: "Query parameter q is required" });

  const cacheKey = `search:${q}`;
  const timings = {};

  // 1. Ask Redis
  let t = process.hrtime.bigint();
  const cached = await redis.get(cacheKey);
  timings.redisLookupMs = ms(t);

  let results, cacheHit, ttlRemaining = null;

  if (cached) {
    // HIT: parse and return, database never touched
    cacheHit = true;
    results = JSON.parse(cached);
    ttlRemaining = await redis.ttl(cacheKey);
    timings.databaseMs = 0;
  } else {
    // MISS: query SQL (full scan with LIKE), then store in Redis with a TTL
    cacheHit = false;
    t = process.hrtime.bigint();
    results = db
      .prepare("SELECT id, name, category, price FROM products WHERE name LIKE ? LIMIT 10")
      .all(`%${q}%`);
    timings.databaseMs = ms(t);

    t = process.hrtime.bigint();
    await redis.set(cacheKey, JSON.stringify(results), { EX: TTL_SECONDS });
    timings.redisWriteMs = ms(t);
    ttlRemaining = TTL_SECONDS;
  }

  timings.totalMs = ms(total);

  res.json({
    query: q,
    cache: { hit: cacheHit, source: cacheHit ? "redis" : "database", key: cacheKey, ttlRemaining, ttlSeconds: TTL_SECONDS },
    timings,
    count: results.length,
    results,
  });
});

// DELETE /api/cache  -> clears everything (also simulates "invalidate")
app.delete("/api/cache", async (_req, res) => {
  await redis.flushDb();
  res.json({ cleared: true });
});

// GET /api/cache  -> list keys currently in Redis with their TTL
app.get("/api/cache", async (_req, res) => {
  const keys = await redis.keys("search:*");
  const entries = await Promise.all(keys.map(async (key) => ({ key, ttl: await redis.ttl(key) })));
  res.json({ entries });
});

redis.connect().then(() => {
  app.listen(PORT, () => console.log(`Open http://localhost:${PORT}  (cache TTL ${TTL_SECONDS}s)`));
});