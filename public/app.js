import { initializeApp } from "https://www.gstatic.com/firebasejs/12.6.0/firebase-app.js";
import {
  getAuth, RecaptchaVerifier, signInWithPhoneNumber, signOut
} from "https://www.gstatic.com/firebasejs/12.6.0/firebase-auth.js";

let products = [];
let cart = {};
let firebaseAuth;
let recaptchaVerifier;
let confirmationResult;
let verifiedPhone = "";
const $ = id => document.getElementById(id);
const rupee = n => "₹" + Number(n || 0).toLocaleString("en-IN");
const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function productById(id) { return products.find(p => p.id === id); }
function renderProducts() {
  const container = document.querySelector(".products");
  if (!products.length) { container.innerHTML = '<p class="empty">New handmade pieces are coming soon. ♡</p>'; return; }
  container.innerHTML = products.map(p => `
    <article>
      ${p.image ? '<img src="' + escapeHtml(p.image) + '" alt="' + escapeHtml(p.name) + '" loading="lazy">' : '<div class="product-placeholder">✿</div>'}
      <h3>${escapeHtml(p.name)}</h3>
      <p>${escapeHtml(p.description)}</p>
      <strong>${rupee(p.price)}</strong>
      <button class="add" data-id="${escapeHtml(p.id)}" ${p.stock <= 0 ? "disabled" : ""}>${p.stock <= 0 ? "Out of stock" : "Add to bag +"}</button>
    </article>`).join("");
  container.querySelectorAll(".add:not(:disabled)").forEach(button => button.addEventListener("click", () => {
    const product = productById(button.dataset.id);
    if (!product) return;
    const quantity = cart[product.id] || 0;
    if (quantity >= product.stock) { alert("You have added all available stock for this product."); return; }
    cart[product.id] = quantity + 1;
    renderCart();
    openCart();
  }));
}
async function loadProducts() {
  const container = document.querySelector(".products");
  container.innerHTML = '<p class="empty">Loading handmade pieces…</p>';
  try {
    const response = await fetch("/api/products");
    if (!response.ok) throw new Error("Could not load products.");
    products = await response.json();
    renderProducts();
    renderCart();
  } catch (error) {
    container.innerHTML = '<p class="empty">We could not load the collection. Please refresh the page.</p>';
    console.error(error);
  }
}
function cartTotal() {
  return Object.entries(cart).reduce((sum, [id, quantity]) => {
    const product = productById(id);
    return sum + (product ? product.price * quantity : 0);
  }, 0);
}
function renderCart() {
  $("count").textContent = Object.values(cart).reduce((sum, quantity) => sum + quantity, 0);
  const entries = Object.entries(cart).filter(([id]) => productById(id));
  $("items").innerHTML = entries.length ? entries.map(([id, quantity]) => {
    const product = productById(id);
    return '<div class="cart-line"><span>' + escapeHtml(product.name) + ' × ' + quantity + '<br><small>' + rupee(product.price * quantity) + '</small></span><span><button data-id="' + escapeHtml(id) + '" class="minus" aria-label="Remove one">−</button> <button data-id="' + escapeHtml(id) + '" class="plus" aria-label="Add one">+</button></span></div>';
  }).join("") : "Your bag is waiting for something lovely ♡";
  $("total").textContent = rupee(cartTotal());
  $("paytotal").textContent = "Total: " + rupee(cartTotal());
  $("items").querySelectorAll("button[data-id]").forEach(button => button.addEventListener("click", () => {
    const id = button.dataset.id;
    const product = productById(id);
    if (!product) return;
    if (button.classList.contains("plus")) {
      if (cart[id] < product.stock) cart[id]++;
      else alert("No more stock available for this product.");
    } else {
      cart[id]--;
      if (cart[id] <= 0) delete cart[id];
    }
    renderCart();
  }));
}
function openCart() { $("cart").classList.add("open"); $("shade").classList.add("show"); }
function closeCart() { $("cart").classList.remove("open"); $("shade").classList.remove("show"); }
function setOtpMessage(message) { $("otpMessage").textContent = message; }
function setCheckoutMessage(message) { $("message").textContent = message; }
function normalizeIndianPhone(value) {
  const digits = String(value || "").replace(/\D/g, "");
  if (digits.length === 10) return "+91" + digits;
  if (digits.length === 12 && digits.startsWith("91")) return "+" + digits;
  if (digits.length === 11 && digits.startsWith("0")) return "+91" + digits.slice(1);
  return "";
}
async function getFirebaseAuth() {
  if (firebaseAuth) return firebaseAuth;
  const response = await fetch("/api/firebase-config");
  const config = await response.json();
  if (!response.ok || !config.apiKey || !config.authDomain || !config.projectId || !config.appId) {
    throw new Error("Firebase is not configured yet. Add the Firebase web app settings to your server .env file.");
  }
  const app = initializeApp(config);
  firebaseAuth = getAuth(app);
  firebaseAuth.languageCode = "en";
  return firebaseAuth;
}
function resetRecaptcha() {
  if (recaptchaVerifier) {
    recaptchaVerifier.clear();
    recaptchaVerifier = null;
  }
}
$("openCart").onclick = openCart;
$("close").onclick = closeCart;
$("shade").onclick = closeCart;
$("checkout").onclick = () => {
  if (!Object.keys(cart).length) { alert("Your bag is empty. Add a product first."); return; }
  closeCart();
  $("modal").classList.add("show");
  $("phoneStep").hidden = false;
  $("deliveryStep").hidden = true;
  $("phoneNumber").value = verifiedPhone ? verifiedPhone.replace(/^\+91/, "") : "";
  $("otpCode").value = "";
  setOtpMessage("");
  setCheckoutMessage("");
};
$("dismiss").onclick = () => $("modal").classList.remove("show");

$("sendOtp").onclick = async () => {
  const phone = normalizeIndianPhone($("phoneNumber").value);
  if (!phone) { setOtpMessage("Enter a valid 10-digit Indian mobile number."); return; }
  $("sendOtp").disabled = true;
  setOtpMessage("Preparing secure verification…");
  try {
    const auth = await getFirebaseAuth();
    if (auth.currentUser) await signOut(auth);
    resetRecaptcha();
    recaptchaVerifier = new RecaptchaVerifier(auth, "sendOtp", { size: "invisible" });
    confirmationResult = await signInWithPhoneNumber(auth, phone, recaptchaVerifier);
    verifiedPhone = phone;
    $("otpStep").hidden = false;
    setOtpMessage("OTP sent to " + phone + ". Please check your messages.");
  } catch (error) {
    resetRecaptcha();
    setOtpMessage(error.message || "Could not send OTP. Please try again.");
  } finally {
    $("sendOtp").disabled = false;
  }
};

$("verifyOtp").onclick = async () => {
  const code = $("otpCode").value.trim();
  if (!confirmationResult || !/^\d{6}$/.test(code)) { setOtpMessage("Enter the 6-digit OTP sent to your phone."); return; }
  $("verifyOtp").disabled = true;
  setOtpMessage("Verifying your number…");
  try {
    const credential = await confirmationResult.confirm(code);
    const tokenResult = await credential.user.getIdTokenResult(true);
    const firebasePhone = credential.user.phoneNumber;
    if (!firebasePhone || firebasePhone !== verifiedPhone || tokenResult.claims.phone_number !== verifiedPhone) {
      throw new Error("The verified phone number does not match. Please request a new OTP.");
    }
    $("verifiedPhone").textContent = verifiedPhone;
    $("phoneStep").hidden = true;
    $("deliveryStep").hidden = false;
    $("deliveryPhone").value = verifiedPhone;
    setCheckoutMessage("");
  } catch (error) {
    setOtpMessage(error.message || "Invalid OTP. Please try again.");
  } finally {
    $("verifyOtp").disabled = false;
  }
};

$("changePhone").onclick = async () => {
  confirmationResult = null;
  verifiedPhone = "";
  $("otpStep").hidden = true;
  $("phoneStep").hidden = false;
  $("phoneNumber").value = "";
  $("otpCode").value = "";
  setOtpMessage("");
  if (firebaseAuth?.currentUser) await signOut(firebaseAuth);
  resetRecaptcha();
};

$("form").onsubmit = async event => {
  event.preventDefault();
  if (!firebaseAuth?.currentUser || !verifiedPhone || firebaseAuth.currentUser.phoneNumber !== verifiedPhone) {
    setCheckoutMessage("Please verify your mobile number before continuing.");
    $("deliveryStep").hidden = true;
    $("phoneStep").hidden = false;
    return;
  }
  const paymentMethod = new FormData(event.target).get("paymentMethod") || "ONLINE";
  setCheckoutMessage(paymentMethod === "COD" ? "Placing your order…" : "Starting secure checkout…");
  const customer = Object.fromEntries(new FormData(event.target));
  customer.phone = verifiedPhone;
  try {
    const idToken = await firebaseAuth.currentUser.getIdToken(true);
    const response = await fetch("/api/create-order", {
      method: "POST",
      headers: {"Content-Type":"application/json", "Authorization":"Bearer " + idToken},
      body: JSON.stringify({items:Object.entries(cart).map(([id, quantity]) => ({id, quantity})), customer, paymentMethod})
    });
    const order = await response.json();
    if (!response.ok) throw new Error(order.error || "Could not create order.");
    if (paymentMethod === "COD") {
      cart = {};
      renderCart();
      $("modal").classList.remove("show");
      alert("Your COD order " + order.internalOrderId + " has been placed! Please pay ₹" + Number(order.amount).toLocaleString("en-IN") + " when it arrives. ♡");
      await loadProducts();
      return;
    }
    if (!order.keyId) throw new Error("Razorpay is not configured yet. Add your test API keys to the server .env file.");
    const checkout = new Razorpay({
      key: order.keyId, amount: order.amount, currency: order.currency, order_id: order.orderId,
      name: "crochet.learningg", description: "Handmade crochet creations", prefill: customer,
      theme: {color:"#94749d"},
      handler: async payment => {
        const verification = await fetch("/api/verify-payment", {
          method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(payment)
        });
        const result = await verification.json();
        if (!verification.ok) { setCheckoutMessage(result.error || "Payment verification failed."); return; }
        cart = {};
        renderCart();
        $("modal").classList.remove("show");
        alert("Payment verified! Thank you for supporting handmade ♡");
        await loadProducts();
      }
    });
    checkout.on("payment.failed", failure => setCheckoutMessage(failure.error.description));
    checkout.open();
  } catch (error) {
    setCheckoutMessage(error.message);
  }
};
loadProducts();
