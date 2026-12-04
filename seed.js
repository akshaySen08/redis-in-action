// Creates a SQL database (SQLite file) with sample products.
const Database = require("better-sqlite3");
const db = new Database("shop.db");

db.exec(`
  DROP TABLE IF EXISTS products;
  CREATE TABLE products (
    id INTEGER PRIMARY KEY,
    name TEXT,
    category TEXT,
    price REAL
  );
`);

const adjectives = ["Wireless", "Gaming", "Portable", "Smart", "Ultra", "Pro", "Mini", "Classic"];
const items = [
  ["Headphones", "Audio"], ["Keyboard", "Computers"], ["Mouse", "Computers"],
  ["Monitor", "Computers"], ["Speaker", "Audio"], ["Webcam", "Computers"],
  ["Charger", "Phones"], ["Phone Case", "Phones"], ["Smartwatch", "Wearables"],
  ["Earbuds", "Audio"],
];

const insert = db.prepare("INSERT INTO products (name, category, price) VALUES (?, ?, ?)");
const seed = db.transaction(() => {
  // A few hand-written rows so results are easy to read
  insert.run("Wireless Headphones X1", "Audio", 79.99);
  insert.run("Gaming Keyboard K500", "Computers", 59.5);
  insert.run("Smartwatch Fit 3", "Wearables", 129.0);
  // 200,000 generated rows so the search is actually slow without a cache
  for (let i = 0; i < 200000; i++) {
    const [item, cat] = items[i % items.length];
    const adj = adjectives[i % adjectives.length];
    insert.run(`${adj} ${item} ${i}`, cat, +(10 + (i % 300)).toFixed(2));
  }
});
seed();

console.log("Products in DB:", db.prepare("SELECT COUNT(*) AS n FROM products").get().n);