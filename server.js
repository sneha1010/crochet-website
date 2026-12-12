require("dotenv").config();
const express = require("express");
const Razorpay = require("razorpay");
const crypto = require("crypto");
const path = require("path");
const { PrismaClient } = require("@prisma/client");

const app = express();
const prisma = new PrismaClient();
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));


const sessions = new Map();
const loginAttempts = new Map();
const adminPassword = process.env.ADMIN_PASSWORD;
const orderInclude = { customer: true, items: true };

function requireAdmin(req, res, next) {
  const token = req.get("x-admin-session");
  if (!token || !sessions.has(token)) return res.status(401).json({ error: "Please sign in again." });
  next();
}

function productDto(p) {
  return { ...p, price: Number(p.price) };
}
function orderDto(o) {
  return {
    id: o.displayId,
    amount: Number(o.amount),
    customer: { name: o.customer.name, email: o.customer.email, phone: o.customer.phone, address: o.customer.address },
    items: o.items.map(i => ({ id: i.productId, name: i.name, unitPrice: Number(i.unitPrice), quantity: i.quantity })),
    paymentId: o.razorpayPaymentId,
    paymentMethod: o.paymentMethod,
    paymentStatus: o.paymentStatus,
    status: o.status,
    createdAt: o.createdAt.toISOString()
  };
}


app.get("/api/products", async (req, res, next) => {
  try {
    const products = await prisma.product.findMany({ where: { active: true }, orderBy: { createdAt: "asc" } });
    res.json(products.map(productDto));
  } catch (e) { next(e); }
});

// Guest carts persist in PostgreSQL and intentionally have no automatic expiry.
app.get("/api/cart/:guestToken", async (req, res, next) => {
  try {
    const token = String(req.params.guestToken || "");
    if (!/^[a-f0-9-]{36}$/i.test(token)) return res.status(400).json({ error: "Invalid cart identifier." });
    const cart = await prisma.cart.findUnique({
      where: { guestToken: token },
      include: { items: { include: { product: true } } }
    });
    if (!cart) return res.json({ items: [] });
    const items = cart.items
      .filter(item => item.product.active && item.product.stock > 0)
      .map(item => ({ id: item.productId, quantity: Math.min(item.quantity, item.product.stock) }))
      .filter(item => item.quantity > 0);
    res.json({ items });
  } catch (e) { next(e); }
});

app.put("/api/cart/:guestToken", async (req, res, next) => {
  try {
    const token = String(req.params.guestToken || "");
    if (!/^[a-f0-9-]{36}$/i.test(token)) return res.status(400).json({ error: "Invalid cart identifier." });
    const requested = req.body?.items;
    if (!Array.isArray(requested)) return res.status(400).json({ error: "Cart items must be an array." });
    const quantities = new Map();
    for (const item of requested) {
      const id = String(item.id || "");
      const quantity = Number(item.quantity);
      if (!id || !Number.isInteger(quantity) || quantity < 1 || quantity > 10) return res.status(400).json({ error: "Invalid cart item or quantity." });
      quantities.set(id, quantity);
    }
    const products = quantities.size ? await prisma.product.findMany({ where: { id: { in: [...quantities.keys()] }, active: true } }) : [];
    if (products.length !== quantities.size) return res.status(400).json({ error: "One or more products are unavailable." });
    for (const product of products) {
      if (quantities.get(product.id) > product.stock) return res.status(400).json({ error: product.name + " has only " + product.stock + " available." });
    }
    await prisma.$transaction(async tx => {
      const cart = await tx.cart.upsert({
        where: { guestToken: token },
        create: { guestToken: token },
        update: {}
      });
      await tx.cartItem.deleteMany({ where: { cartId: cart.id } });
      if (products.length) {
        await tx.cartItem.createMany({
          data: products.map(product => ({ cartId: cart.id, productId: product.id, quantity: quantities.get(product.id) }))
        });
      }
    });
    res.json({ saved: true });
  } catch (e) { next(e); }
});

app.delete("/api/cart/:guestToken", async (req, res, next) => {
  try {
    const token = String(req.params.guestToken || "");
    if (!/^[a-f0-9-]{36}$/i.test(token)) return res.status(400).json({ error: "Invalid cart identifier." });
    await prisma.cart.deleteMany({ where: { guestToken: token } });
    res.json({ cleared: true });
  } catch (e) { next(e); }
});

app.post("/api/create-order", async (req, res) => {
  try {
    const { items, customer, paymentMethod = "ONLINE" } = req.body || {};
    const method = String(paymentMethod).toUpperCase();
    if (!["ONLINE", "COD"].includes(method)) return res.status(400).json({ error: "Choose a valid payment method." });
    if (!customer?.name || !customer?.email || !customer?.address) return res.status(400).json({ error: "Enter your name, email and delivery address." });
    const suppliedPhone = String(customer.phone || "").replace(/\s/g, "");
    if (!/^\+?[0-9]{10,13}$/.test(suppliedPhone)) return res.status(400).json({ error: "Enter a valid mobile number." });
    if (!Array.isArray(items) || !items.length) return res.status(400).json({ error: "Cart is empty." });
    if (method === "ONLINE" && (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET)) return res.status(503).json({ error: "Razorpay keys are not configured." });

    const requested = new Map();
    for (const item of items) {
      const quantity = Math.max(1, Math.min(10, Number(item.quantity) || 1));
      requested.set(String(item.id), (requested.get(String(item.id)) || 0) + quantity);
    }
    const products = await prisma.product.findMany({ where: { id: { in: [...requested.keys()] }, active: true } });
    if (products.length !== requested.size) return res.status(400).json({ error: "A selected product is unavailable." });
    let amount = 0;
    const orderItems = products.map(p => {
      const quantity = requested.get(p.id);
      if (quantity > p.stock) throw new Error("Not enough stock for " + p.name + ".");
      amount += Number(p.price) * quantity;
      return { productId: p.id, name: p.name, unitPrice: p.price, quantity };
    });
    let razorpayOrder = null;
    if (method === "ONLINE") {
      const rz = new Razorpay({ key_id: process.env.RAZORPAY_KEY_ID, key_secret: process.env.RAZORPAY_KEY_SECRET });
      razorpayOrder = await rz.orders.create({ amount: Math.round(amount * 100), currency: "INR", receipt: "clg_" + Date.now() });
    }
    const saved = await prisma.$transaction(async tx => {
      if (method === "COD") {
        for (const item of orderItems) {
          const changed = await tx.product.updateMany({
            where: { id: item.productId, active: true, stock: { gte: item.quantity } },
            data: { stock: { decrement: item.quantity } }
          });
          if (changed.count !== 1) throw new Error("Insufficient stock for " + item.name + ".");
        }
      }
      const customerRecord = await tx.customer.create({ data: {
        name: String(customer.name).trim(), email: String(customer.email).trim(),
        phone: suppliedPhone, address: String(customer.address).trim()
      }});
      return tx.order.create({ data: {
        displayId: "CLG-" + crypto.randomBytes(4).toString("hex").toUpperCase(),
        customerId: customerRecord.id, amount, currency: "INR", paymentMethod: method,
        paymentStatus: "Pending", status: method === "COD" ? "New" : "Awaiting payment",
        razorpayOrderId: razorpayOrder?.id || null,
        items: { create: orderItems }
      }});
    });
    if (method === "COD") {
      return res.status(201).json({ method: "COD", internalOrderId: saved.displayId, amount: Number(saved.amount), currency: saved.currency });
    }
    res.json({ method: "ONLINE", orderId: razorpayOrder.id, amount: razorpayOrder.amount, currency: razorpayOrder.currency, keyId: process.env.RAZORPAY_KEY_ID, internalOrderId: saved.displayId });
  } catch (e) { res.status(400).json({ error: e.message || "Could not create order." }); }
});
app.post("/api/verify-payment", async (req, res) => {
  try {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body || {};
    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) return res.status(400).json({ error: "Payment details are incomplete." });
    const expected = crypto.createHmac("sha256", process.env.RAZORPAY_KEY_SECRET || "").update(razorpay_order_id + "|" + razorpay_payment_id).digest("hex");
    const supplied = Buffer.from(String(razorpay_signature));
    const expectedBuffer = Buffer.from(expected);
    if (supplied.length !== expectedBuffer.length || !crypto.timingSafeEqual(expectedBuffer, supplied)) return res.status(400).json({ error: "Payment verification failed." });

    const existing = await prisma.order.findUnique({ where: { razorpayOrderId: razorpay_order_id } });
    if (!existing) return res.status(404).json({ error: "Order not found." });
    if (existing.paymentStatus === "Paid") return res.json({ verified: true, orderId: existing.displayId });

    await prisma.$transaction(async tx => {
      const order = await tx.order.findUnique({ where: { id: existing.id }, include: { items: true } });
      if (!order || order.paymentStatus === "Paid") return;
      for (const item of order.items) {
        const changed = await tx.product.updateMany({
          where: { id: item.productId, active: true, stock: { gte: item.quantity } },
          data: { stock: { decrement: item.quantity } }
        });
        if (changed.count !== 1) throw new Error("Insufficient stock to complete this order. Please contact the store.");
      }
      await tx.order.update({ where: { id: order.id }, data: { paymentStatus: "Paid", status: "New", razorpayPaymentId: razorpay_payment_id } });
    });
    const saved = await prisma.order.findUnique({ where: { id: existing.id } });
    res.json({ verified: true, orderId: saved.displayId });
  } catch (e) { res.status(400).json({ error: e.message || "Could not verify payment." }); }
});

// Admin authentication remains a prototype in-memory session; order and product data are persisted.
app.post("/api/admin/login", (req, res) => {
  const ip = req.ip;
  const attempt = loginAttempts.get(ip) || { count: 0, since: Date.now() };
  if (Date.now() - attempt.since > 15 * 60 * 1000) { attempt.count = 0; attempt.since = Date.now(); }
  if (attempt.count >= 8) return res.status(429).json({ error: "Too many attempts. Try again in 15 minutes." });
  if (!adminPassword) return res.status(503).json({ error: "Admin login is not configured. Set ADMIN_PASSWORD on the server .env file." });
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

app.get("/api/admin/overview", requireAdmin, async (req, res, next) => {
  try {
    const [totalOrders, paidOrders, pendingOrders, productCount, lowStock, recent] = await Promise.all([
      prisma.order.count(),
      prisma.order.findMany({ where: { paymentStatus: "Paid" }, select: { amount: true } }),
      prisma.order.count({ where: { status: { in: ["New", "Processing"] }, paymentStatus: "Paid" } }),
      prisma.product.count(),
      prisma.product.count({ where: { stock: { lte: 5 } } }),
      prisma.order.findMany({ take: 6, orderBy: { createdAt: "desc" }, include: orderInclude })
    ]);
    res.json({ totalOrders, revenue: paidOrders.reduce((sum, o) => sum + Number(o.amount), 0), pendingOrders, products: productCount, lowStock, recentOrders: recent.map(orderDto) });
  } catch (e) { next(e); }
});
app.get("/api/admin/products", requireAdmin, async (req, res, next) => {
  try { res.json((await prisma.product.findMany({ orderBy: { createdAt: "asc" } })).map(productDto)); }
  catch (e) { next(e); }
});
app.post("/api/admin/products", requireAdmin, async (req, res, next) => {
  try {
    const { name, description = "", price, stock = 0, image = "" } = req.body || {};
    if (!name || !Number.isFinite(Number(price)) || Number(price) <= 0) return res.status(400).json({ error: "Product name and a valid price are required." });
    const product = await prisma.product.create({ data: {
      id: "product-" + crypto.randomBytes(5).toString("hex"), name: String(name).trim(),
      description: String(description), price: Number(price), stock: Math.max(0, Number(stock) || 0),
      active: true, image: String(image)
    }});
    res.status(201).json(productDto(product));
  } catch (e) { next(e); }
});
app.put("/api/admin/products/:id", requireAdmin, async (req, res, next) => {
  try {
    const current = await prisma.product.findUnique({ where: { id: req.params.id } });
    if (!current) return res.status(404).json({ error: "Product not found." });
    const body = req.body || {};
    const price = body.price === undefined ? Number(current.price) : Number(body.price);
    const stock = body.stock === undefined ? current.stock : Number(body.stock);
    if (!String(body.name ?? current.name).trim() || !Number.isFinite(price) || price <= 0 || !Number.isInteger(stock) || stock < 0) return res.status(400).json({ error: "Enter a valid product name, price and stock." });
    const updated = await prisma.product.update({ where: { id: current.id }, data: {
      name: body.name === undefined ? current.name : String(body.name).trim(),
      description: body.description ?? current.description, price,
      stock, image: body.image ?? current.image,
      active: body.active === undefined ? current.active : Boolean(body.active)
    }});
    res.json(productDto(updated));
  } catch (e) { next(e); }
});
app.delete("/api/admin/products/:id", requireAdmin, async (req, res, next) => {
  try {
    const p = await prisma.product.findUnique({ where: { id: req.params.id } });
    if (!p) return res.status(404).json({ error: "Product not found." });
    await prisma.product.update({ where: { id: p.id }, data: { active: false } });
    res.json({ ok: true });
  } catch (e) { next(e); }
});
app.get("/api/admin/orders", requireAdmin, async (req, res, next) => {
  try {
    const orders = await prisma.order.findMany({ orderBy: { createdAt: "desc" }, include: orderInclude });
    res.json(orders.map(orderDto));
  } catch (e) { next(e); }
});
app.patch("/api/admin/orders/:id", requireAdmin, async (req, res, next) => {
  try {
    const allowed = ["New", "Processing", "Shipped", "Delivered", "Cancelled"];
    if (!allowed.includes(req.body?.status)) return res.status(400).json({ error: "Invalid order status." });
    const order = await prisma.order.findUnique({ where: { displayId: req.params.id } });
    if (!order) return res.status(404).json({ error: "Order not found." });
    const updated = await prisma.order.update({ where: { id: order.id }, data: { status: req.body.status }, include: orderInclude });
    res.json(orderDto(updated));
  } catch (e) { next(e); }
});

app.get("/admin", (req, res) => res.sendFile(path.join(__dirname, "public", "admin", "index.html")));
app.get("*", (req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));
app.use((err, req, res, next) => {
  console.error(err);
  if (res.headersSent) return next(err);
  res.status(500).json({ error: "A server error occurred. Please try again." });
});
const port = process.env.PORT || 3000;
const server = app.listen(port, () => console.log("Store running at http://localhost:" + port));
async function shutdown() { server.close(async () => { await prisma.$disconnect(); process.exit(0); }); }
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
