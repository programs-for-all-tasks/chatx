const IMPORTS = ["https://chatx.ru", "https://example.com"];

/* ---------- helpers ---------- */
const $ = (s) => document.querySelector(s);
const API_BASES = [window.CHATX_API, "", "https://chatx-6r9.pages.dev"].filter(Boolean);

function apiPath(prefix, path) {
  return prefix.replace(/\/$/, "") + path;
}

async function apiFetch(prefix, path, opts = {}) {
  const headers = Object.assign({ "Content-Type": "application/json" }, opts.headers || {});
  const res = await fetch(apiPath(prefix, path), {
    method: opts.method || "GET",
    headers,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || "HTTP " + res.status);
    err.status = res.status;
    throw err;
  }
  return data;
}

/* ---------- state ---------- */
const S = {
  token: localStorage.getItem("chatx_token") || "",
  user: JSON.parse(localStorage.getItem("chatx_user") || "null"),
  base: "",
  lastId: 0,
  timer: null,
  authMode: "login",
  sending: false,
  io: null,
};

const els = {
  feed: $("#feed"),
  form: $("#composer"),
  input: $("#text"),
  send: $("#send"),
  auth: $("#auth"),
  authForm: $("#authForm"),
  hint: $("#authHint"),
  submit: $("#authSubmit"),
  email: $("#email"),
  pass: $("#password"),
  status: $("#status"),
  me: $("#meName"),
  quit: $("#logout"),
  ai: $("#aiPanel"),
  aiOpen: $("#aiOpen"),
  aiClose: $("#aiClose"),
  aiAsk: $("#aiAsk"),
  aiForm: $("#aiForm"),
  aiBody: $("#aiBody"),
  aiHint: $("#aiHint"),
};

/* ---------- utils ---------- */
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const initials = (n) => (n || "?").trim().charAt(0).toUpperCase();
const hue = (n) => { let h = 0; for (const ch of (n || "")) h = (h * 31 + ch.charCodeAt(0)) % 360; return h; };
const hhmm = (t) => new Date(t).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
const dayLabel = (t) => {
  const d = new Date(t), now = new Date();
  if (d.toDateString() === now.toDateString()) return "Сегодня";
  if (d.toDateString() === new Date(Date.now() - 864e5).toDateString()) return "Вчера";
  return d.toLocaleDateString("ru-RU", { day: "numeric", month: "long" });
};

function setStatus(text, kind) {
  els.status.textContent = text;
  els.status.className = "status" + (kind ? " " + kind : "");
}

/* ---------- auth ---------- */
function showAuth(on) {
  els.auth.hidden = on;
  els.form.hidden = !on;
  els.me.parentElement.hidden = !on;
  if (on && S.user) els.me.textContent = S.user.email.split("@")[0];
}

function signOut() {
  S.token = "";
  S.user = null;
  localStorage.removeItem("chatx_token");
  localStorage.removeItem("chatx_user");
  clearInterval(S.timer);
  showAuth(false);
  setStatus("войдите, чтобы писать");
}

async function pickBase() {
  if (S.base) return S.base;
  const candidates = API_BASES;
  for (const b of candidates) {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 7000);
      const r = await fetch(apiPath(b, "/api"), { signal: ctrl.signal });
      clearTimeout(t);
      if (r.ok) {
        S.base = b;
        return b;
      }
    } catch (e) {}
  }
  throw new Error("api-unreachable");
}

function callApi(path, opts) {
  return pickBase().then((base) => apiFetch(base, path, opts));
}

/* ---------- auth form ---------- */
document.querySelectorAll(".tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    S.authMode = tab.dataset.mode;
    document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("is-on", t === tab));
    els.submit.textContent = S.authMode === "login" ? "Войти" : "Создать аккаунт";
    els.pass.autocomplete = S.authMode === "login" ? "current-password" : "new-password";
    els.hint.textContent = "";
    els.hint.className = "hint";
  });
});

els.authForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = els.email.value.trim().toLowerCase();
  const pass = els.pass.value;
  els.hint.className = "hint";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return (els.hint.textContent = "Введите корректный адрес почты");
  if (pass.length < 6) return (els.hint.textContent = "Пароль должен быть не короче 6 символов");

  els.submit.disabled = true;
  els.hint.textContent = "Подключаемся…";
  try {
    const data = await callApi("/api/" + (S.authMode === "login" ? "login" : "register"), {
      method: "POST",
      body: { email, password: pass },
    });
    S.token = data.token;
    S.user = data.user;
    localStorage.setItem("chatx_token", S.token);
    localStorage.setItem("chatx_user", JSON.stringify(S.user));
    els.pass.value = "";
    enterChat();
  } catch (err) {
    els.hint.className = "hint err";
    els.hint.textContent =
      err.message === "api-unreachable" ? "Сервер чата недоступен. Проверьте подключение и попробуйте снова." :
      err.status === 409 ? "Такая почта уже зарегистрирована — перейдите на «Вход»" :
      err.status === 401 ? "Неверная почта или пароль" :
      err.status === 429 ? "Слишком много попыток, подождите минуту" :
      err.message || "Не получилось подключиться";
  } finally {
    els.submit.disabled = false;
  }
});

els.quit.addEventListener("click", signOut);

/* ---------- feed ---------- */
function messageHtml(m) {
  const mine = S.user && m.email === S.user.email;
  const bot = m.name === "GigaChat";
  return `<div class="msg${mine ? " mine" : ""}${bot ? " bot" : ""}">
    <div class="avatar" style="--h:${hue(m.email)}">${esc(initials(m.name))}</div>
    <div class="bubble">
      <div class="who">${esc(m.name)}${bot ? ' <span class="bot-tag">AI</span>' : ""}</div>
      <div class="text">${esc(m.text)}</div>
      <div class="time">${hhmm(m.ts)}</div>
    </div>
  </div>`;
}

function render(messages, reset) {
  if (reset) els.feed.innerHTML = "";
  if (!messages.length) {
    if (!els.feed.children.length) {
      els.feed.innerHTML = '<div class="empty"><b>Тут пока тихо</b>Напишите первое сообщение — его увидят все.<br>А чтобы спросить ИИ, начните с <code>/gigachat</code>.</div>';
    }
    return;
  }
  const empty = els.feed.querySelector(".empty");
  if (empty) empty.remove();

  let lastDay = null;
  const days = els.feed.querySelectorAll(".day");
  if (days.length) lastDay = days[days.length - 1].dataset.day;

  const nearBottom = els.feed.scrollHeight - els.feed.scrollTop - els.feed.clientHeight < 140;
  let html = "";
  for (const m of messages) {
    const d = new Date(m.ts).toDateString();
    if (d !== lastDay) {
      html += `<div class="day" data-day="${d}">${dayLabel(m.ts)}</div>`;
      lastDay = d;
    }
    html += messageHtml(m);
  }
  els.feed.insertAdjacentHTML("beforeend", html);
  if (nearBottom || reset) els.feed.scrollTop = els.feed.scrollHeight;
}

async function poll(initial) {
  try {
    const q = initial ? "/api/messages?limit=100" : "/api/messages?since=" + S.lastId;
    const data = await callApi(q);
    const list = data.messages || [];
    for (const m of list) S.lastId = Math.max(S.lastId, m.id);
    if (list.length || initial) render(list, initial);
    setStatus("в сети", "online");
  } catch (e) {
    setStatus(e.status === 401 ? "сессия истекла" : "нет связи", "offline");
    if (e.status === 401) signOut();
  }
}

function enterChat() {
  showAuth(true);
  S.lastId = 0;
  els.feed.innerHTML = "";
  poll(true);
  clearInterval(S.timer);
  S.timer = setInterval(() => poll(false), 3000);
}

/* ---------- send ---------- */
async function submitMessage() {
  const v = els.input.value.trim();
  if (!v || S.sending) return;
  S.sending = true;
  els.send.disabled = true;
  try {
    await callApi("/api/messages", { method: "POST", body: { text: v } });
    els.input.value = "";
    els.input.style.height = "auto";
    await poll(false);
  } catch (e) {
    setStatus(e.status === 429 ? "слишком часто" : "не отправлено", "offline");
  } finally {
    S.sending = false;
    els.send.disabled = false;
    els.input.focus();
  }
}

els.send.addEventListener("click", submitMessage);
els.input.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    submitMessage();
  }
});
els.input.addEventListener("input", () => {
  els.input.style.height = "auto";
  els.input.style.height = Math.min(els.input.scrollHeight, 140) + "px";
});

/* ---------- AI panel ---------- */
function openAI(on) {
  els.ai.hidden = !on;
  els.aiOpen.setAttribute("aria-expanded", String(on));
  if (on) setTimeout(() => els.aiAsk.focus(), 50);
}
els.aiOpen.addEventListener("click", () => openAI(els.ai.hidden));
els.aiClose.addEventListener("click", () => openAI(false));

function aiBlock(text, role) {
  const div = document.createElement("div");
  div.className = "ai-msg " + role;
  div.innerHTML = role === "ai"
    ? '<div class="ai-who">GigaChat</div><div class="ai-text">' + esc(text) + "</div>"
    : '<div class="ai-text">' + esc(text) + "</div>";
  els.aiBody.appendChild(div);
  els.aiBody.scrollTop = els.aiBody.scrollHeight;
  return div;
}

async function askAI(q) {
  if (!q) return;
  aiBlock(q, "user");
  els.aiAsk.value = "";
  els.aiHint.textContent = "GigaChat думает…";
  const thinking = aiBlock("…", "ai");
  try {
    const data = await callApi("/api/ai", { method: "POST", body: { question: q } });
    thinking.querySelector(".ai-text").textContent = data.answer || "Не получил ответ.";
    els.aiHint.textContent = "";
  } catch (e) {
    thinking.querySelector(".ai-text").textContent =
      e.status === 503 ? "GigaChat не подключён: нужен ключ GigaChat API." :
      e.status === 401 ? "Войдите, чтобы пользоваться ИИ." :
      "Не получилось получить ответ. Попробуйте ещё раз.";
    els.aiHint.textContent = "";
  }
  els.aiBody.scrollTop = els.aiBody.scrollHeight;
}

els.aiForm.addEventListener("submit", (e) => {
  e.preventDefault();
  askAI(els.aiAsk.value.trim());
});

/* ---------- boot ---------- */
(async () => {
  if (!S.token || !S.user) {
    showAuth(false);
    setStatus("войдите, чтобы писать");
    return;
  }
  try {
    const data = await callApi("/api/me");
    S.user = data.user;
    enterChat();
  } catch (e) {
    signOut();
  }
})();
