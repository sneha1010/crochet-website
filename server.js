require("dotenv").config();
const express = require("express");
const Razorpay = require("razorpay");
const crypto = require("crypto");
const path = require("path");

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

const products = new Map([
  ["sunflower-1", { id: "sunflower-1", name: "Single Crochet Sunflower", description: "One cheerful bloom, made by hand.", price: 199, stock: 50, active: true, image: "/images/sunflower-single.png" }],
  ["sunflower-2", { id: "sunflower-2", name: "Sunflower Pair", description: "Two little blooms to share the joy.", price: 299, stock: 50, active: true, image: "/images/sunflower-pair.png" }]
]);
const pendingOrders = new Map();
const orders = [];
const sessions = new Map();
const loginAttempts = new Map();

const safeProduct = p => ({ ...p });
const adminPassword = process.env.ADMIN_PASSWORD;

function requireAdmin(req, res, next) {
  const token = req.get("x-admin-session");
  if (!token || !sessions.has(token)) return res.status(401).json({ error: "Please sign in again." });
  next();
}

app.get("/api/products", (req, res) => {
  res.json([...products.values()].filter(p => p.active).map(safeProduct));
});

app.post("/api/create-order", async (req, res) => {
  try {
    const { items, customer } = req.body;
    if (!customer?.name || !customer?.email || !customer?.phone || !customer?.address) return res.status(400).json({ error: "Complete all delivery details." });
    if (!Array.isArray(items) || !items.length) return res.status(400).json({ error: "Cart is empty." });
    let amount = 0;
    const orderItems = items.map(item => {
      const p = products.get(item.id);
      const quantity = Math.max(1, Math.min(10, Number(item.quantity) || 1));
      if (!p || !p.active) throw new Error("A selected product is unavailable.");
      if (quantity > p.stock) throw new Error("Not enough stock for " + p.name + ".");
      amount += p.price * quantity;
      return { id: p.id, name: p.name, unitPrice: p.price, quantity };
    });
    if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) throw new Error("Razorpay keys are not configured.");
    const rz = new Razorpay({ key_id: process.env.RAZORPAY_KEY_ID, key_secret: process.env.RAZORPAY_KEY_SECRET });
    const order = await rz.orders.create({ amount: amount * 100, currency: "INR", receipt: "clg_" + Date.now() });
    pendingOrders.set(order.id, { customer, items: orderItems, amount, createdAt: new Date().toISOString() });
    res.json({ orderId: order.id, amount: order.amount, currency: order.currency, keyId: process.env.RAZORPAY_KEY_ID });
  } catch (e) {
    res.status(400).json({ error: e.message || "Could not create order." });
  }
});

app.post("/api/verify-payment", (req, res) => {
  try {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;
    const pending = pendingOrders.get(razorpay_order_id);
    if (!pending) return res.status(404).json({ error: "Order not found." });
    const expected = crypto.createHmac("sha256", process.env.RAZORPAY_KEY_SECRET).update(razorpay_order_id + "|" + razorpay_payment_id).digest("hex");
    const supplied = Buffer.from(razorpay_signature || "");
    const expectedBuffer = Buffer.from(expected);
    if (supplied.length !== expectedBuffer.length || !crypto.timingSafeEqual(expectedBuffer, supplied)) return res.status(400).json({ error: "Payment verification failed." });
    pending.items.forEach(item => { const p = products.get(item.id); if (p) p.stock = Math.max(0, p.stock - item.quantity); });
    const saved = { id: "CLG-" + String(orders.length + 1).padStart(4, "0"), ...pending, paymentId: razorpay_payment_id, paymentStatus: "Paid", status: "New" };
    orders.unshift(saved);
    pendingOrders.delete(razorpay_order_id);
    res.json({ verified: true, orderId: saved.id });
  } catch (e) {
    res.status(400).json({ error: "Could not verify payment." });
  }
});

// Admin authentication: set a strong ADMIN_PASSWORD in the server environment.
app.post("/api/admin/login", (req, res) => {
  const ip = req.ip;
  const attempt = loginAttempts.get(ip) || { count: 0, since: Date.now() };
  if (Date.now() - attempt.since > 15 * 60 * 1000) { attempt.count = 0; attempt.since = Date.now(); }
  if (attempt.count >= 8) return res.status(429).json({ error: "Too many attempts. Try again in 15 minutes." });
  if (!adminPassword) return res.status(503).json({ error: "Admin login is not configured. Set ADMIN_PASSWORD on the server." });
  if (req.body?.password !== adminPassword) {
    attempt.count += 1; loginAttempts.set(ip, attempt);
    return res.status(401).json({ error: "Incorrect password." });
  }
  loginAttempts.delete(ip);
  const token = crypto.randomBytes(32).toString("hex");
  sessions.set(token, { createdAt: Date.now() });
  res.json({ token });
});
app.post("/api/admin/logout", requireAdmin, (req, res) => { sessions.delete(req.get("x-admin-session")); res.json({ ok: true }); });
app.get("/api/admin/overview", requireAdmin, (req, res) => {
  const paid = orders.filter(o => o.paymentStatus === "Paid");
  res.json({ totalOrders: orders.length, revenue: paid.reduce((s, o) => s + o.amount, 0), pendingOrders: orders.filter(o => o.status === "New" || o.status === "Processing").length, products: products.size, lowStock: [...products.values()].filter(p => p.stock <= 5).length, recentOrders: orders.slice(0, 6) });
});
app.get("/api/admin/products", requireAdmin, (req, res) => res.json([...products.values()]));
app.post("/api/admin/products", requireAdmin, (req, res) => {
  const { name, description = "", price, stock = 0, image = "" } = req.body || {};
  if (!name || !Number.isFinite(Number(price)) || Number(price) <= 0) return res.status(400).json({ error: "Product name and a valid price are required." });
  const id = "product-" + crypto.randomBytes(5).toString("hex");
  const product = { id, name: String(name).trim(), description: String(description), price: Number(price), stock: Math.max(0, Number(stock) || 0), active: true, image: String(image) };
  products.set(id, product); res.status(201).json(product);
});
app.put("/api/admin/products/:id", requireAdmin, (req, res) => {
  const current = products.get(req.params.id);
  if (!current) return res.status(404).json({ error: "Product not found." });
  const body = req.body || {};
  const updated = { ...current, name: body.name ?? current.name, description: body.description ?? current.description, price: body.price === undefined ? current.price : Number(body.price), stock: body.stock === undefined ? current.stock : Math.max(0, Number(body.stock)), image: body.image ?? current.image, active: body.active === undefined ? current.active : Boolean(body.active) };
  if (!updated.name || !Number.isFinite(updated.price) || updated.price <= 0) return res.status(400).json({ error: "Enter a valid product name and price." });
  products.set(updated.id, updated); res.json(updated);
});
app.delete("/api/admin/products/:id", requireAdmin, (req, res) => {
  const p = products.get(req.params.id);
  if (!p) return res.status(404).json({ error: "Product not found." });
  p.active = false; res.json({ ok: true });
});
app.get("/api/admin/orders", requireAdmin, (req, res) => res.json(orders));
app.patch("/api/admin/orders/:id", requireAdmin, (req, res) => {
  const order = orders.find(o => o.id === req.params.id);
  if (!order) return res.status(404).json({ error: "Order not found." });
  const allowed = ["New", "Processing", "Shipped", "Delivered", "Cancelled"];
  if (!allowed.includes(req.body?.status)) return res.status(400).json({ error: "Invalid order status." });
  order.status = req.body.status; res.json(order);
});

app.get("/admin", (req, res) => res.sendFile(path.join(__dirname, "public", "admin", "index.html")));
app.get("*", (req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));
const port = process.env.PORT || 3000;
app.listen(port, () => console.log("Store running at http://localhost:" + port));
