const $ = id => document.getElementById(id);
let token = sessionStorage.getItem("clgAdminToken") || "";
const money = n => "₹" + Number(n || 0).toLocaleString("en-IN");
const headers = () => ({ "Content-Type": "application/json", "x-admin-session": token });
async function api(url, options = {}) {
  const response = await fetch(url, { ...options, headers: { ...headers(), ...(options.headers || {}) } });
  const data = await response.json().catch(() => ({}));
  if (response.status === 401) { signOut(false); throw new Error(data.error || "Please sign in again."); }
  if (!response.ok) throw new Error(data.error || "Something went wrong.");
  return data;
}
function notice(message, bad = false) { $("notice").textContent = message; $("notice").classList.toggle("bad", bad); }
function showApp() { $("loginView").hidden = true; $("appView").hidden = false; loadOverview(); }
function signOut(callApi = true) {
  if (callApi && token) fetch("/api/admin/logout", { method: "POST", headers: headers() }).catch(() => {});
  token = ""; sessionStorage.removeItem("clgAdminToken"); $("appView").hidden = true; $("loginView").hidden = false;
}
$("loginForm").addEventListener("submit", async e => {
  e.preventDefault(); $("loginError").textContent = "";
  try { const r = await fetch("/api/admin/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: $("password").value }) }); const d = await r.json(); if (!r.ok) throw new Error(d.error); token = d.token; sessionStorage.setItem("clgAdminToken", token); $("password").value = ""; showApp(); }
  catch (err) { $("loginError").textContent = err.message; }
});
$("logout").onclick = () => signOut();
function navigate(view) {
  document.querySelectorAll(".view").forEach(el => el.hidden = el.id !== view + "View");
  document.querySelectorAll(".nav-link").forEach(el => el.classList.toggle("active", el.dataset.view === view));
  $("pageTitle").textContent = view[0].toUpperCase() + view.slice(1);
  if (view === "overview") loadOverview(); if (view === "products") loadProducts(); if (view === "orders") loadOrders();
}
document.querySelectorAll(".nav-link").forEach(b => b.onclick = () => navigate(b.dataset.view));
document.querySelectorAll("[data-go]").forEach(b => b.onclick = () => navigate(b.dataset.go));
async function loadOverview() {
  try { const d = await api("/api/admin/overview"); $("statOrders").textContent = d.totalOrders; $("statRevenue").textContent = money(d.revenue); $("statPending").textContent = d.pendingOrders; $("statLow").textContent = d.lowStock;
    $("recentOrders").innerHTML = d.recentOrders.length ? tableOrders(d.recentOrders, false) : '<p class="empty">No orders yet. Your first order will appear here.</p>';
  } catch (e) { notice(e.message, true); }
}
function tableOrders(items, editable) {
  return '<div class="table-wrap"><table><thead><tr><th>Order</th><th>Customer</th><th>Items</th><th>Total</th><th>Method</th><th>Payment</th><th>Status</th>' + (editable ? '<th>Update</th>' : '') + '</tr></thead><tbody>' +
    items.map(o => '<tr><td><strong>' + o.id + '</strong><small>' + new Date(o.createdAt).toLocaleDateString() + '</small></td><td>' + escapeHtml(o.customer.name) + '<small>' + escapeHtml(o.customer.phone) + '</small></td><td>' + o.items.map(i => escapeHtml(i.name) + ' × ' + i.quantity).join("<br>") + '</td><td>' + money(o.amount) + '</td><td><span class="status">' + (o.paymentMethod === "COD" ? "Cash on Delivery" : "Online") + '</span></td><td><span class="status">' + o.paymentStatus + '</span></td><td><span class="status">' + o.status + '</span></td>' + (editable ? '<td><select data-order="' + o.id + '">' + ["New","Processing","Shipped","Delivered","Cancelled"].map(s => '<option ' + (s === o.status ? "selected" : "") + '>' + s + '</option>').join("") + '</select></td>' : '') + '</tr>').join("") + '</tbody></table></div>';
}
function escapeHtml(s) { return String(s ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c])); }
async function loadOrders() { try { const d = await api("/api/admin/orders"); $("orderList").innerHTML = d.length ? tableOrders(d, true) : '<p class="empty">No orders yet.</p>'; $("orderList").querySelectorAll("select[data-order]").forEach(s => s.onchange = async () => { try { await api("/api/admin/orders/" + s.dataset.order, { method: "PATCH", body: JSON.stringify({ status: s.value }) }); notice("Order status updated."); } catch (e) { notice(e.message, true); } }); } catch (e) { notice(e.message, true); } }
async function loadProducts() {
  try { const items = await api("/api/admin/products"); $("productList").innerHTML = '<div class="table-wrap"><table><thead><tr><th>Product</th><th>Price</th><th>Stock</th><th>Visibility</th><th>Actions</th></tr></thead><tbody>' + items.map(p => '<tr><td><strong>' + escapeHtml(p.name) + '</strong><small>' + escapeHtml(p.description) + '</small></td><td>' + money(p.price) + '</td><td>' + p.stock + '</td><td><span class="status">' + (p.active ? "Active" : "Hidden") + '</span></td><td><div class="row-actions"><button class="small-button" data-edit="' + p.id + '">Edit</button><button class="small-button" data-hide="' + p.id + '">' + (p.active ? "Hide" : "Hidden") + '</button></div></td></tr>').join("") + '</tbody></table></div>';
    $("productList").querySelectorAll("[data-edit]").forEach(b => b.onclick = () => editProduct(items.find(p => p.id === b.dataset.edit)));
    $("productList").querySelectorAll("[data-hide]").forEach(b => b.onclick = async () => { try { await api("/api/admin/products/" + b.dataset.hide, { method: "DELETE" }); notice("Product hidden from the catalogue."); loadProducts(); } catch (e) { notice(e.message, true); } });
  } catch (e) { notice(e.message, true); }
}
function editProduct(p) { $("productForm").hidden = false; $("productFormTitle").textContent = "Edit product"; $("productId").value = p.id; $("productName").value = p.name; $("productPrice").value = p.price; $("productStock").value = p.stock; $("productImage").value = p.image || ""; $("productDescription").value = p.description || ""; $("productForm").scrollIntoView({ behavior: "smooth" }); }
$("addProduct").onclick = () => { $("productForm").reset(); $("productId").value = ""; $("productFormTitle").textContent = "Add a product"; $("productForm").hidden = false; };
$("cancelProduct").onclick = () => { $("productForm").hidden = true; };
$("productForm").onsubmit = async e => {
  e.preventDefault(); const id = $("productId").value; const body = { name: $("productName").value, price: Number($("productPrice").value), stock: Number($("productStock").value), image: $("productImage").value, description: $("productDescription").value };
  try { await api(id ? "/api/admin/products/" + id : "/api/admin/products", { method: id ? "PUT" : "POST", body: JSON.stringify(body) }); $("productForm").hidden = true; notice("Product saved."); loadProducts(); }
  catch (err) { notice(err.message, true); }
};
if (token) { api("/api/admin/overview").then(showApp).catch(() => signOut(false)); }
