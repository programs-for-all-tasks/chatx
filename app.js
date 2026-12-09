(function () {
  "use strict";

  const $ = (s) => document.querySelector(s);
  const API_BASES = [window.CHATX_API, "", "https://chatx-6r9.pages.dev"].filter(Boolean);

  const apiPath = (prefix, path) => prefix.replace(/\/$/, "") + path;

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
      err.data = data;
      throw err;
    }
    return data;
  }

  // панель ИИ всегда закрыта при загрузке — она помощник, а не основной экран
  const S = {
    token: localStorage.getItem("chatx_token") || "",
    user: JSON.parse(localStorage.getItem("chatx_user") || "null"),
    base: "",
    lastId: 0,
    timer: null,
    mode: "login",
    sending: false,
    guest: null,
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
    nick: $("#nick"),
    pass: $("#password"),
    guestBtn: $("#guestBtn"),
    status: $("#status"),
    me: $("#meName"),
    meAvatar: $("#meAvatar"),
    quit: $("#logout"),
    aiPanel: $("#aiPanel"),
    aiOpen: $("#aiOpen"),
    aiClose: $("#aiClose"),
    aiAsk: $("#aiAsk"),
    aiForm: $("#aiForm"),
    aiBody: $("#aiBody"),
    aiHint: $("#aiHint"),
  };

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

  /* ---------- session ---------- */
  function currentNick() {
    return S.user ? S.user.nick : S.guest || "";
  }

  function isGuest() {
    return !S.user;
  }

  function showAuth(on) {
    els.auth.hidden = on;
    els.form.hidden = !on;
    els.me.parentElement.hidden = !on;
    if (on) {
      const nick = currentNick();
      els.me.textContent = nick;
      els.meAvatar.textContent = initials(nick);
      els.meAvatar.style.setProperty("--h", hue(nick));
      els.input.placeholder = isGuest() ? "Гость: 1 сообщение в 10 секунд" : "Сообщение или /gigachat вопрос";
    }
  }

  function logout() {
    S.token = "";
    S.user = null;
    localStorage.removeItem("chatx_token");
    localStorage.removeItem("chatx_user");
    clearInterval(S.timer);
    // гость выходит в экран входа, а не создаёт нового случайного гостя
    S.guest = null;
    localStorage.removeItem("chatx_guest");
    showAuth(false);
    setStatus("войдите, чтобы писать");
  }

  async function pickBase() {
    if (S.base) return S.base;
    for (const b of API_BASES) {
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

  const callApi = (path, opts) => pickBase().then((base) => apiFetch(base, path, opts));

  /* ---------- auth form ---------- */
  document.querySelectorAll(".tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      S.mode = tab.dataset.mode;
      document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("is-on", t === tab));
      els.submit.textContent = S.mode === "login" ? "Войти" : "Создать аккаунт";
      els.pass.autocomplete = S.mode === "login" ? "current-password" : "new-password";
      els.hint.textContent = "";
      els.hint.className = "hint";
      els.nick.focus();
    });
  });

  els.authForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const nick = els.nick.value.trim();
    const pass = els.pass.value;
    els.hint.className = "hint";
    if (!/^[a-zA-Zа-яА-ЯёЁ0-9_.\-]{2,20}$/.test(nick)) {
      els.hint.classList.add("err");
      return (els.hint.textContent = "Ник: 2–20 символов, буквы, цифры, _ . -");
    }
    if (pass.length < 6) {
      els.hint.classList.add("err");
      return (els.hint.textContent = "Пароль должен быть не короче 6 символов");
    }

    els.submit.disabled = true;
    els.hint.textContent = "Подключаемся…";
    try {
      const data = await callApi("/api/" + (S.mode === "login" ? "login" : "register"), {
        method: "POST",
        body: { nick, password: pass },
      });
      S.token = data.token;
      S.user = data.user;
      S.guest = null;
      localStorage.setItem("chatx_token", S.token);
      localStorage.setItem("chatx_user", JSON.stringify(S.user));
      localStorage.removeItem("chatx_guest");
      els.pass.value = "";
      enterChat();
    } catch (err) {
      els.hint.className = "hint err";
      els.hint.textContent =
        err.message === "api-unreachable" ? "Сервер чата недоступен. Проверьте подключение и попробуйте снова." :
        err.status === 409 ? "Такой ник уже занят — выберите другой или войдите" :
        err.status === 401 ? "Неверный ник или пароль" :
        err.message || "Не получилось подключиться";
    } finally {
      els.submit.disabled = false;
    }
  });

  els.guestBtn.addEventListener("click", async () => {
    els.guestBtn.disabled = true;
    els.hint.className = "hint";
    els.hint.textContent = "Заходим как гость…";
    try {
      const data = await callApi("/api/guest", { method: "POST" });
      S.guest = data.user.nick;
      S.token = "";
      S.user = null;
      localStorage.setItem("chatx_guest", S.guest);
      enterChat();
    } catch (err) {
      els.hint.className = "hint err";
      els.hint.textContent = err.message === "api-unreachable"
        ? "Сервер чата недоступен. Проверьте подключение."
        : "Не получилось войти как гость";
    } finally {
      els.guestBtn.disabled = false;
    }
  });

  els.quit.addEventListener("click", logout);

  /* ---------- feed ---------- */
  function messageHtml(m) {
    const mine = m.nick === currentNick();
    const bot = m.nick === "GigaChat";
    return `<div class="msg${mine ? " mine" : ""}${bot ? " bot" : ""}">
      <div class="avatar" style="--h:${hue(m.nick)}">${esc(initials(m.nick))}</div>
      <div class="bubble">
        <div class="who">${esc(m.nick)}${bot ? ' <span class="bot-tag">AI</span>' : ""}</div>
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
      setStatus(isGuest() ? "гость · 1 сообщение / 10 с" : "в сети", "online");
    } catch (e) {
      setStatus(e.status === 401 ? "сессия истекла" : "нет связи", "offline");
      if (e.status === 401) logout();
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
    const headers = S.token ? { Authorization: "Bearer " + S.token } : {};
    const body = S.token ? { text: v } : { text: v, guest: S.guest };
    try {
      await callApi("/api/messages", { method: "POST", headers, body });
      els.input.value = "";
      els.input.style.height = "auto";
      await poll(false);
    } catch (e) {
      if (e.status === 429) {
        setStatus("гость: подождите " + ((e.data && e.data.wait) || 10) + " с", "offline");
      } else {
        setStatus(e.status === 401 ? "войдите, чтобы писать" : "не отправлено", "offline");
      }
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
  const openAI = (on) => {
    els.aiPanel.hidden = !on;
    els.aiOpen.setAttribute("aria-expanded", String(on));
    if (on) setTimeout(() => els.aiAsk.focus(), 50);
  };
  els.aiOpen.addEventListener("click", () => openAI(els.aiPanel.hidden));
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
      const headers = S.token ? { Authorization: "Bearer " + S.token } : {};
      const body = S.token ? { question: q } : { question: q, guest: S.guest };
      const data = await callApi("/api/ai", { method: "POST", headers, body });
      thinking.querySelector(".ai-text").textContent = data.answer || "Не получил ответ.";
      els.aiHint.textContent = "";
    } catch (e) {
      thinking.querySelector(".ai-text").textContent =
        e.status === 503 ? "GigaChat не подключён: администратору нужен ключ GigaChat API." :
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

  document.querySelectorAll(".chip").forEach((c) => {
    c.addEventListener("click", () => askAI(c.dataset.q));
  });

  /* ---------- boot ---------- */
  els.aiPanel.hidden = true;
  els.aiOpen.setAttribute("aria-expanded", "false");
  (async () => {
    const savedGuest = localStorage.getItem("chatx_guest");
    if (S.token && S.user) {
      try {
        const data = await callApi("/api/me");
        S.user = data.user;
        enterChat();
      } catch (e) {
        logout();
      }
      return;
    }
    if (savedGuest) {
      S.guest = savedGuest;
      enterChat();
      return;
    }
    showAuth(false);
    setStatus("войдите или зайдите гостем");
  })();
})();
