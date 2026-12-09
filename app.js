(function () {
  "use strict";

  var API = window.CHATX_API || "";
  var TOKEN_KEY = "chatx_token";
  var USER_KEY = "chatx_user";

  var feed = document.getElementById("feed");
  var text = document.getElementById("text");
  var send = document.getElementById("send");
  var auth = document.getElementById("auth");
  var authForm = document.getElementById("authForm");
  var authHint = document.getElementById("authHint");
  var authSubmit = document.getElementById("authSubmit");
  var email = document.getElementById("email");
  var password = document.getElementById("password");
  var composer = document.getElementById("composer");
  var statusEl = document.getElementById("status");
  var meEl = document.getElementById("me");
  var meName = document.getElementById("meName");
  var logoutBtn = document.getElementById("logout");
  var tabs = document.querySelectorAll(".tab");

  var mode = "login";
  var token = "";
  var user = null;
  var lastId = 0;
  var timer = null;
  var sending = false;

  try {
    token = localStorage.getItem(TOKEN_KEY) || "";
    user = JSON.parse(localStorage.getItem(USER_KEY) || "null");
  } catch (e) {}

  function esc(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function initials(name) {
    return (name || "?").trim().slice(0, 1).toUpperCase();
  }

  function colorFor(name) {
    var h = 0;
    for (var i = 0; i < (name || "").length; i++) h = (h * 31 + name.charCodeAt(i)) % 360;
    return "hsl(" + h + " 46% 42%)";
  }

  function timeStr(ts) {
    var d = new Date(ts);
    return d.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
  }

  function dayStr(ts) {
    var d = new Date(ts);
    var today = new Date();
    var y = new Date(Date.now() - 86400000);
    if (d.toDateString() === today.toDateString()) return "Сегодня";
    if (d.toDateString() === y.toDateString()) return "Вчера";
    return d.toLocaleDateString("ru-RU", { day: "numeric", month: "long" });
  }

  function api(path, opts) {
    opts = opts || {};
    var headers = opts.headers || {};
    headers["Content-Type"] = "application/json";
    if (token) headers["Authorization"] = "Bearer " + token;
    return fetch(API + path, {
      method: opts.method || "GET",
      headers: headers,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (data) {
        if (!r.ok) {
          var err = new Error(data.error || "Ошибка " + r.status);
          err.status = r.status;
          throw err;
        }
        return data;
      });
    });
  }

  function setAuthed(on) {
    auth.hidden = on;
    composer.hidden = !on;
    meEl.hidden = !on;
    if (on && user) meName.textContent = user.email.split("@")[0];
  }

  function render(messages) {
    if (!messages.length && !feed.querySelector(".msg")) {
      feed.innerHTML =
        '<div class="empty"><b>Тут пока тихо</b>Напишите первое сообщение — его увидят все.</div>';
      return;
    }
    var emptyEl = feed.querySelector(".empty");
    if (emptyEl) emptyEl.remove();

    var lastDay = null;
    var days = feed.querySelectorAll(".day");
    if (days.length) lastDay = days[days.length - 1].dataset.day;

    var html = "";
    messages.forEach(function (m) {
      var day = new Date(m.ts).toDateString();
      if (day !== lastDay) {
        html += '<div class="day" data-day="' + day + '">' + esc(dayStr(m.ts)) + "</div>";
        lastDay = day;
      }
      var mine = user && m.email === user.email;
      html +=
        '<div class="msg' + (mine ? " mine" : "") + '">' +
        '<div class="avatar" style="background:' + colorFor(m.email) + '">' + esc(initials(m.name)) + "</div>" +
        '<div class="bubble"><div class="who">' + esc(m.name) + "</div>" +
        '<div class="text">' + esc(m.text) + "</div>" +
        '<div class="time">' + esc(timeStr(m.ts)) + "</div></div></div>";
    });

    var nearBottom = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 120;
    feed.insertAdjacentHTML("beforeend", html);
    if (nearBottom) feed.scrollTop = feed.scrollHeight;
  }

  function poll(initial) {
    var q = initial ? "/api/messages?limit=80" : "/api/messages?since=" + lastId;
    api(q)
      .then(function (data) {
        var list = data.messages || [];
        if (list.length) {
          if (initial) feed.innerHTML = "";
          list.forEach(function (m) { if (m.id > lastId) lastId = m.id; });
          render(list);
          if (initial) feed.scrollTop = feed.scrollHeight;
        } else if (initial) {
          render([]);
        }
        statusEl.textContent = "в сети";
        statusEl.className = "status online";
      })
      .catch(function (e) {
        statusEl.textContent = e.status === 401 ? "сессия истекла" : "нет связи";
        statusEl.className = "status offline";
        if (e.status === 401) signOut();
      });
  }

  function start() {
    setAuthed(true);
    lastId = 0;
    feed.innerHTML = "";
    poll(true);
    clearInterval(timer);
    timer = setInterval(function () { poll(false); }, 3000);
  }

  function signOut() {
    token = "";
    user = null;
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    clearInterval(timer);
    setAuthed(false);
  }

  tabs.forEach(function (t) {
    t.addEventListener("click", function () {
      mode = t.getAttribute("data-mode");
      tabs.forEach(function (x) { x.classList.toggle("is-on", x === t); });
      authSubmit.textContent = mode === "login" ? "Войти" : "Создать аккаунт";
      password.autocomplete = mode === "login" ? "current-password" : "new-password";
      authHint.textContent = "";
    });
  });

  authForm.addEventListener("submit", function (e) {
    e.preventDefault();
    var em = email.value.trim().toLowerCase();
    var pw = password.value;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(em)) {
      authHint.textContent = "Введите корректный адрес почты";
      return;
    }
    if (pw.length < 6) {
      authHint.textContent = "Пароль должен быть не короче 6 символов";
      return;
    }
    authSubmit.disabled = true;
    authHint.textContent = "";
    api("/api/" + (mode === "login" ? "login" : "register"), { method: "POST", body: { email: em, password: pw } })
      .then(function (data) {
        token = data.token;
        user = data.user;
        localStorage.setItem(TOKEN_KEY, token);
        localStorage.setItem(USER_KEY, JSON.stringify(user));
        password.value = "";
        start();
      })
      .catch(function (err) {
        authHint.textContent =
          err.status === 409 ? "Такая почта уже зарегистрирована — войдите" :
          err.status === 401 ? "Неверная почта или пароль" :
          err.message || "Не получилось подключиться";
      })
      .then(function () { authSubmit.disabled = false; });
  });

  logoutBtn.addEventListener("click", signOut);

  function submit() {
    var v = text.value.trim();
    if (!v || sending) return;
    sending = true;
    send.disabled = true;
    api("/api/messages", { method: "POST", body: { text: v } })
      .then(function () {
        text.value = "";
        text.style.height = "auto";
        poll(false);
      })
      .catch(function (e) {
        statusEl.textContent = e.status === 429 ? "слишком часто" : "не отправлено";
        statusEl.className = "status offline";
      })
      .then(function () { sending = false; send.disabled = false; text.focus(); });
  }

  send.addEventListener("click", submit);

  text.addEventListener("keydown", function (e) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  });

  text.addEventListener("input", function () {
    text.style.height = "auto";
    text.style.height = Math.min(text.scrollHeight, 140) + "px";
  });

  if (token && user) {
    api("/api/me")
      .then(function (data) { user = data.user; start(); })
      .catch(function () { signOut(); });
  } else {
    setAuthed(false);
    statusEl.textContent = "войдите, чтобы писать";
    statusEl.className = "status";
  }
})();
