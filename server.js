require("dotenv").config();

const express = require("express");
const cors = require("cors");
const path = require("path");
const jwt = require("jsonwebtoken");
const bcrypt = require("bcryptjs");
const Database = require("better-sqlite3");

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || "dev-secret-change-me";

const db = new Database(path.join(__dirname, "data", "bookstore.sqlite"));
db.pragma("journal_mode = WAL");

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

function initDb() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      format TEXT NOT NULL,
      description TEXT NOT NULL,
      price_cents INTEGER NOT NULL,
      currency TEXT NOT NULL DEFAULT 'EUR',
      cover_badge TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      total_cents INTEGER NOT NULL,
      currency TEXT NOT NULL DEFAULT 'EUR',
      status TEXT NOT NULL DEFAULT 'paid_demo',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(user_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      price_cents INTEGER NOT NULL,
      FOREIGN KEY(order_id) REFERENCES orders(id),
      FOREIGN KEY(product_id) REFERENCES products(id)
    );
  `);

  const count = db.prepare("SELECT COUNT(*) AS count FROM products").get().count;
  if (count === 0) {
    const insert = db.prepare(`
      INSERT INTO products (slug, title, format, description, price_cents, currency, cover_badge)
      VALUES (@slug, @title, @format, @description, @price_cents, @currency, @cover_badge)
    `);

    const products = [
      {
        slug: "obsession-ebook",
        title: "Obsession",
        format: "E-book",
        description: "Цифровая версия романа. Мгновенный доступ в личной библиотеке после покупки.",
        price_cents: 599,
        currency: "EUR",
        cover_badge: "PDF / EPUB"
      },
      {
        slug: "obsession-deluxe",
        title: "Obsession — Deluxe Edition",
        format: "Deluxe digital",
        description: "Книга + бонусная сцена + заметки автора + эстетичный character dossier.",
        price_cents: 1199,
        currency: "EUR",
        cover_badge: "Bonus pack"
      },
      {
        slug: "obsession-print-preorder",
        title: "Obsession — Print Pre-order",
        format: "Paperback",
        description: "Предзаказ печатной версии. Демо-товар для будущей интеграции доставки.",
        price_cents: 1899,
        currency: "EUR",
        cover_badge: "Pre-order"
      }
    ];

    const tx = db.transaction((items) => items.forEach((item) => insert.run(item)));
    tx(products);
  }
}

initDb();

function money(cents, currency = "EUR") {
  return new Intl.NumberFormat("en-IE", {
    style: "currency",
    currency
  }).format(cents / 100);
}

function createToken(user) {
  return jwt.sign(
    { id: user.id, email: user.email, name: user.name },
    JWT_SECRET,
    { expiresIn: "7d" }
  );
}

function authRequired(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;

  if (!token) {
    return res.status(401).json({ error: "Authorization token is required." });
  }

  try {
    req.user = jwt.verify(token, JWT_SECRET);
    return next();
  } catch {
    return res.status(401).json({ error: "Invalid or expired token." });
  }
}

app.get("/api/health", (req, res) => {
  res.json({ ok: true, service: "dark-romance-bookstore" });
});

app.get("/api/products", (req, res) => {
  const products = db.prepare("SELECT * FROM products ORDER BY price_cents ASC").all();
  res.json({
    products: products.map((p) => ({
      ...p,
      price: money(p.price_cents, p.currency)
    }))
  });
});

app.post("/api/auth/register", (req, res) => {
  const { name, email, password } = req.body || {};

  if (!name || !email || !password) {
    return res.status(400).json({ error: "Name, email and password are required." });
  }

  if (password.length < 6) {
    return res.status(400).json({ error: "Password must be at least 6 characters." });
  }

  const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(email.toLowerCase());
  if (existing) {
    return res.status(409).json({ error: "This email is already registered." });
  }

  const passwordHash = bcrypt.hashSync(password, 12);
  const result = db.prepare(`
    INSERT INTO users (name, email, password_hash)
    VALUES (?, ?, ?)
  `).run(name.trim(), email.toLowerCase().trim(), passwordHash);

  const user = db.prepare("SELECT id, name, email, created_at FROM users WHERE id = ?").get(result.lastInsertRowid);
  const token = createToken(user);

  res.status(201).json({ user, token });
});

app.post("/api/auth/login", (req, res) => {
  const { email, password } = req.body || {};

  if (!email || !password) {
    return res.status(400).json({ error: "Email and password are required." });
  }

  const user = db.prepare("SELECT * FROM users WHERE email = ?").get(email.toLowerCase().trim());
  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    return res.status(401).json({ error: "Incorrect email or password." });
  }

  const safeUser = {
    id: user.id,
    name: user.name,
    email: user.email,
    created_at: user.created_at
  };

  res.json({ user: safeUser, token: createToken(safeUser) });
});

app.get("/api/me", authRequired, (req, res) => {
  const user = db.prepare("SELECT id, name, email, created_at FROM users WHERE id = ?").get(req.user.id);
  if (!user) return res.status(404).json({ error: "User not found." });

  res.json({ user });
});

app.post("/api/checkout/demo", authRequired, (req, res) => {
  const { productIds } = req.body || {};

  if (!Array.isArray(productIds) || productIds.length === 0) {
    return res.status(400).json({ error: "productIds must be a non-empty array." });
  }

  const uniqueIds = [...new Set(productIds.map(Number).filter(Boolean))];
  const placeholders = uniqueIds.map(() => "?").join(",");
  const products = db.prepare(`SELECT * FROM products WHERE id IN (${placeholders})`).all(...uniqueIds);

  if (products.length !== uniqueIds.length) {
    return res.status(400).json({ error: "One or more products do not exist." });
  }

  const total = products.reduce((sum, p) => sum + p.price_cents, 0);
  const currency = products[0].currency || "EUR";

  const tx = db.transaction(() => {
    const order = db.prepare(`
      INSERT INTO orders (user_id, total_cents, currency, status)
      VALUES (?, ?, ?, 'paid_demo')
    `).run(req.user.id, total, currency);

    const insertItem = db.prepare(`
      INSERT INTO order_items (order_id, product_id, price_cents)
      VALUES (?, ?, ?)
    `);

    products.forEach((p) => insertItem.run(order.lastInsertRowid, p.id, p.price_cents));
    return order.lastInsertRowid;
  });

  const orderId = tx();

  res.status(201).json({
    message: "Demo purchase completed.",
    order: {
      id: orderId,
      total_cents: total,
      total: money(total, currency),
      currency,
      status: "paid_demo"
    }
  });
});

app.get("/api/library", authRequired, (req, res) => {
  const items = db.prepare(`
    SELECT
      p.id,
      p.slug,
      p.title,
      p.format,
      p.description,
      p.cover_badge,
      o.created_at AS purchased_at,
      o.status AS order_status
    FROM order_items oi
    JOIN orders o ON o.id = oi.order_id
    JOIN products p ON p.id = oi.product_id
    WHERE o.user_id = ?
    ORDER BY o.created_at DESC
  `).all(req.user.id);

  const unique = [];
  const seen = new Set();
  for (const item of items) {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      unique.push(item);
    }
  }

  res.json({ library: unique });
});

app.get("*", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.listen(PORT, () => {
  console.log(`Bookstore running at http://localhost:${PORT}`);
});
