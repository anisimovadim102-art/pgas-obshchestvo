(() => {
  const cfg = window.PGAS_CONFIG || {};
  const configured = cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY &&
    !cfg.SUPABASE_URL.includes("ВСТАВЬ") && !cfg.SUPABASE_ANON_KEY.includes("ВСТАВЬ");
  const $ = (id) => document.getElementById(id);
  const authView = $("authView"), appView = $("appView"), message = $("authMessage");
  let client = null, currentUser = null, currentProfile = null;

  function showMessage(text, error = true) {
    message.textContent = text;
    message.style.color = error ? "var(--orange)" : "var(--teal)";
  }
  function alias(book) { return `${book.trim().toLowerCase().replace(/[^a-z0-9а-яё_-]/gi, "")}@pgas.ilt.invalid`; }
  function cleanBook(book) { return book.trim().replace(/\s+/g, ""); }
  function switchTab(tab) {
    document.querySelectorAll(".tab").forEach(b => b.classList.toggle("active", b.dataset.tab === tab));
    $("loginForm").classList.toggle("hidden", tab !== "login");
    $("registerForm").classList.toggle("hidden", tab !== "register");
    showMessage("");
  }
  document.querySelectorAll(".tab").forEach(b => b.addEventListener("click", () => switchTab(b.dataset.tab)));

  async function init() {
    if (!configured || !window.supabase) {
      showMessage("Сайт подготовлен. Чтобы включить регистрацию и вход, нужно подключить проект Supabase — инструкция находится в README.");
      return;
    }
    client = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
    const { data: { session } } = await client.auth.getSession();
    if (session) await enterPortal(session.user);
  }

  $("registerForm").addEventListener("submit", async e => {
    e.preventDefault();
    if (!client) return showMessage("Сначала подключи Supabase по инструкции в README.");
    const name = $("regName").value.trim(), group = $("regGroup").value.trim();
    const course = Number($("regCourse").value), book = cleanBook($("regBook").value);
    const password = $("regPassword").value;
    if (book.length < 4) return showMessage("Проверь номер зачётной книжки: введи не менее 4 символов.");
    if (password.length < 8) return showMessage("Пароль должен содержать не менее 8 символов.");
    showMessage("Создаём профиль…", false);
    const { data, error } = await client.auth.signUp({
      email: alias(book), password,
      options: { data: { full_name: name, group_name: group, course, role: "student" } }
    });
    if (error) return showMessage(error.message);
    if (data.session) {
      await enterPortal(data.user);
    } else {
      showMessage("Профиль создан. Если включено подтверждение регистрации, отключи его в настройках Supabase (см. README), затем войди.", false);
      switchTab("login");
      $("loginBook").value = book;
    }
  });

  $("loginForm").addEventListener("submit", async e => {
    e.preventDefault();
    if (!client) return showMessage("Сначала подключи Supabase по инструкции в README.");
    const book = cleanBook($("loginBook").value), password = $("loginPassword").value;
    const { data, error } = await client.auth.signInWithPassword({ email: alias(book), password });
    if (error) return showMessage("Не удалось войти. Проверь номер зачётки и пароль.");
    await enterPortal(data.user);
  });

  async function enterPortal(user) {
    currentUser = user;
    const { data: profile, error } = await client.from("profiles").select("*").eq("id", user.id).single();
    if (error || !profile) {
      showMessage("Не удалось загрузить профиль. Проверь, что SQL-скрипт из папки supabase выполнен.");
      await client.auth.signOut(); return;
    }
    currentProfile = profile;
    authView.classList.add("hidden"); appView.classList.remove("hidden");
    $("welcomeName").textContent = (profile.full_name || "студент").split(" ")[1] || profile.full_name || "студент";
    $("welcomeMeta").textContent = `${profile.group_name || "Группа не указана"} · ${profile.course || "—"} курс`;
    $("adminPanel").classList.toggle("hidden", profile.role !== "admin");
    await loadAchievements();
    if (profile.role === "admin") await loadAdmin();
    if (user.user_metadata?.must_change_password) $("changePasswordModal").classList.remove("hidden");
  }

  async function loadAchievements() {
    const { data, error } = await client.from("achievements").select("*").eq("user_id", currentUser.id).order("created_at", { ascending: false });
    if (error) return;
    const items = data || [], total = items.reduce((s, a) => s + Number(a.points || 0), 0);
    $("totalPoints").textContent = total.toLocaleString("ru-RU");
    $("achievementCount").textContent = items.length;
    $("recordCounter").textContent = `${items.length} ${plural(items.length, "запись", "записи", "записей")}`;
    const list = $("achievementList");
    if (!items.length) { list.innerHTML = '<div class="empty">Пока здесь пусто. Добавь своё первое достижение.</div>'; return; }
    list.innerHTML = items.map(a => `<article class="achievement"><div><div class="category">${esc(a.category)}</div><h3>${esc(a.title)}</h3><p>${esc(a.description || "Без описания")}</p><button class="delete-btn" data-delete="${a.id}">Удалить запись</button></div><div class="points">+${Number(a.points).toLocaleString("ru-RU")} б.</div></article>`).join("");
    list.querySelectorAll("[data-delete]").forEach(btn => btn.addEventListener("click", async () => {
      if (!confirm("Удалить это достижение?")) return;
      const { error } = await client.from("achievements").delete().eq("id", btn.dataset.delete);
      if (error) alert("Не удалось удалить запись."); else await loadAchievements();
    }));
  }

  $("achievementForm").addEventListener("submit", async e => {
    e.preventDefault();
    if (!client || !currentUser) return;
    const payload = {
      user_id: currentUser.id,
      category: $("achievementCategory").value,
      title: $("achievementTitle").value.trim(),
      description: $("achievementDescription").value.trim(),
      points: Number($("achievementPoints").value)
    };
    if (!payload.category || !payload.title || !Number.isFinite(payload.points) || payload.points < 0) return;
    const { error } = await client.from("achievements").insert(payload);
    if (error) return alert("Не удалось добавить достижение. Попробуй ещё раз.");
    e.target.reset(); await loadAchievements();
  });

  async function loadAdmin() {
    const { data: profiles, error: pErr } = await client.from("profiles").select("id,full_name,group_name,course");
    const { data: achievements, error: aErr } = await client.from("achievements").select("user_id,points");
    if (pErr || aErr) return;
    const sums = {};
    (achievements || []).forEach(a => { sums[a.user_id] ||= { count: 0, points: 0 }; sums[a.user_id].count++; sums[a.user_id].points += Number(a.points || 0); });
    const students = profiles || [];
    $("adminStudents").textContent = students.length;
    $("adminAchievements").textContent = (achievements || []).length;
    $("adminPoints").textContent = (achievements || []).reduce((s,a) => s + Number(a.points || 0),0).toLocaleString("ru-RU");
    $("adminTable").innerHTML = students.map(p => {
      const s = sums[p.id] || { count: 0, points: 0 };
      return `<tr><td>${esc(p.full_name)}</td><td>${esc(p.group_name)}</td><td>${p.course || "—"}</td><td>${s.count}</td><td>${s.points.toLocaleString("ru-RU")}</td></tr>`;
    }).join("") || '<tr><td colspan="5">Пока нет зарегистрированных студентов.</td></tr>';
  }

  $("logoutBtn").addEventListener("click", async () => { await client.auth.signOut(); currentUser = currentProfile = null; appView.classList.add("hidden"); authView.classList.remove("hidden"); });
  $("changePasswordForm").addEventListener("submit", async e => {
    e.preventDefault();
    const password = $("newPassword").value;
    if (password.length < 8) return alert("Минимум 8 символов.");
    const { error } = await client.auth.updateUser({ password, data: { must_change_password: false } });
    if (error) return alert("Не удалось обновить пароль.");
    $("changePasswordModal").classList.add("hidden"); alert("Пароль обновлён.");
  });
  function esc(value) { return String(value ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c])); }
  function plural(n, one, few, many) { const n10=n%10,n100=n%100; return n10===1&&n100!==11?one:n10>=2&&n10<=4&&(n100<12||n100>14)?few:many; }
  init();
})();