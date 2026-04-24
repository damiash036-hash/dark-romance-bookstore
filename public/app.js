const state = {
  products: [],
  cart: JSON.parse(localStorage.getItem("cart") || "[]"),
  token: localStorage.getItem("token"),
  user: JSON.parse(localStorage.getItem("user") || "null")
};

const $ = (selector) => document.querySelector(selector);

const productsEl = $("#products");
const cartCountEl = $("#cartCount");
const cartButton = $("#cartButton");
const cartDrawer = $("#cartDrawer");
const closeCart = $("#closeCart");
const cartItems = $("#cartItems");
const cartTotal = $("#cartTotal");
const checkoutBtn = $("#checkoutBtn");
const toast = $("#toast");
const authMessage = $("#authMessage");
const userTitle = $("#userTitle");
const library = $("#library");
const logoutBtn = $("#logoutBtn");
const menuBtn = $("#menuBtn");
const nav = $("#nav");

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("show");
  setTimeout(() => toast.classList.remove("show"), 2600);
}

function saveCart() {
  localStorage.setItem("cart", JSON.stringify(state.cart));
}

function saveAuth({ token, user }) {
  state.token = token;
  state.user = user;
  localStorage.setItem("token", token);
  localStorage.setItem("user", JSON.stringify(user));
  renderAccount();
  loadLibrary();
}

function clearAuth() {
  state.token = null;
  state.user = null;
  localStorage.removeItem("token");
  localStorage.removeItem("user");
  renderAccount();
}

function headers() {
  const h = { "Content-Type": "application/json" };
  if (state.token) h.Authorization = `Bearer ${state.token}`;
  return h;
}

async function api(path, options = {}) {
  const res = await fetch(path, {
    ...options,
    headers: { ...headers(), ...(options.headers || {}) }
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Something went wrong.");
  return data;
}

function renderProducts() {
  productsEl.innerHTML = state.products.map((product) => `
    <article class="product-card">
      <span class="product-badge">${product.cover_badge}</span>
      <h3>${product.title}</h3>
      <p>${product.description}</p>
      <p class="muted">${product.format}</p>
      <div class="product-bottom">
        <strong class="price">${product.price}</strong>
        <button class="btn primary" data-add="${product.id}">В корзину</button>
      </div>
    </article>
  `).join("");

  productsEl.querySelectorAll("[data-add]").forEach((button) => {
    button.addEventListener("click", () => addToCart(Number(button.dataset.add)));
  });
}

function addToCart(productId) {
  if (!state.cart.includes(productId)) {
    state.cart.push(productId);
    saveCart();
    renderCart();
    showToast("Добавлено в корзину");
  } else {
    showToast("Уже в корзине");
  }
}

function removeFromCart(productId) {
  state.cart = state.cart.filter((id) => id !== productId);
  saveCart();
  renderCart();
}

function renderCart() {
  const items = state.cart
    .map((id) => state.products.find((product) => product.id === id))
    .filter(Boolean);

  cartCountEl.textContent = items.length;

  if (items.length === 0) {
    cartItems.innerHTML = `<p class="muted">Корзина пустая.</p>`;
    cartTotal.textContent = "€0.00";
    return;
  }

  cartItems.innerHTML = items.map((item) => `
    <div class="cart-row">
      <div>
        <strong>${item.title}</strong>
        <div class="muted">${item.format} · ${item.price}</div>
      </div>
      <button data-remove="${item.id}">×</button>
    </div>
  `).join("");

  cartItems.querySelectorAll("[data-remove]").forEach((button) => {
    button.addEventListener("click", () => removeFromCart(Number(button.dataset.remove)));
  });

  const total = items.reduce((sum, item) => sum + item.price_cents, 0);
  cartTotal.textContent = new Intl.NumberFormat("en-IE", {
    style: "currency",
    currency: "EUR"
  }).format(total / 100);
}

function renderAccount() {
  if (state.user) {
    userTitle.textContent = `Привет, ${state.user.name}`;
    logoutBtn.classList.remove("hidden");
    authMessage.textContent = "Вы вошли в аккаунт.";
  } else {
    userTitle.textContent = "Вы не вошли";
    logoutBtn.classList.add("hidden");
    library.className = "library-empty";
    library.textContent = "Войдите в аккаунт, чтобы увидеть купленные книги.";
  }
}

async function loadProducts() {
  try {
    const data = await api("/api/products");
    state.products = data.products;
    renderProducts();
    renderCart();
  } catch (error) {
    productsEl.innerHTML = `<p class="muted">Не удалось загрузить товары: ${error.message}</p>`;
  }
}

async function loadLibrary() {
  if (!state.token) return;

  try {
    const data = await api("/api/library");
    if (!data.library.length) {
      library.className = "library-empty";
      library.textContent = "Пока нет купленных книг. Добавьте книгу в корзину и нажмите демо-оплату.";
      return;
    }

    library.className = "library-list";
    library.innerHTML = data.library.map((item) => `
      <div class="library-item">
        <strong>${item.title}</strong>
        <span>${item.format} · куплено: ${new Date(item.purchased_at).toLocaleString()}</span>
        <p class="muted">${item.description}</p>
        <button class="btn small secondary" type="button">Открыть книгу</button>
      </div>
    `).join("");
  } catch (error) {
    if (error.message.includes("Invalid") || error.message.includes("expired")) clearAuth();
    library.className = "library-empty";
    library.textContent = `Не удалось загрузить библиотеку: ${error.message}`;
  }
}

async function checkout() {
  if (!state.token) {
    showToast("Сначала войдите или зарегистрируйтесь");
    location.hash = "#account";
    return;
  }

  if (state.cart.length === 0) {
    showToast("Корзина пустая");
    return;
  }

  try {
    const data = await api("/api/checkout/demo", {
      method: "POST",
      body: JSON.stringify({ productIds: state.cart })
    });

    state.cart = [];
    saveCart();
    renderCart();
    cartDrawer.classList.remove("open");
    showToast(`Покупка создана: ${data.order.total}`);
    await loadLibrary();
    location.hash = "#account";
  } catch (error) {
    showToast(error.message);
  }
}

$("#loginForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = new FormData(event.currentTarget);

  try {
    const data = await api("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({
        email: form.get("email"),
        password: form.get("password")
      })
    });
    saveAuth(data);
    showToast("Вы вошли");
  } catch (error) {
    authMessage.textContent = error.message;
  }
});

$("#registerForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = new FormData(event.currentTarget);

  try {
    const data = await api("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({
        name: form.get("name"),
        email: form.get("email"),
        password: form.get("password")
      })
    });
    saveAuth(data);
    showToast("Аккаунт создан");
  } catch (error) {
    authMessage.textContent = error.message;
  }
});

document.querySelectorAll(".tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((t) => t.classList.remove("active"));
    document.querySelectorAll(".auth-form").forEach((f) => f.classList.remove("active"));

    tab.classList.add("active");
    $(`#${tab.dataset.tab}Form`).classList.add("active");
    authMessage.textContent = "";
  });
});

cartButton.addEventListener("click", () => cartDrawer.classList.add("open"));
closeCart.addEventListener("click", () => cartDrawer.classList.remove("open"));
checkoutBtn.addEventListener("click", checkout);
logoutBtn.addEventListener("click", () => {
  clearAuth();
  showToast("Вы вышли");
});
menuBtn.addEventListener("click", () => nav.classList.toggle("open"));
nav.querySelectorAll("a").forEach((a) => a.addEventListener("click", () => nav.classList.remove("open")));

renderAccount();
loadProducts();
loadLibrary();
