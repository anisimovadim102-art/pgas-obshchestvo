(() => {
  const cfg = window.PGAS_CONFIG || {};

  const configured = cfg.SUPABASE_URL &&
    cfg.SUPABASE_ANON_KEY &&
    !cfg.SUPABASE_URL.includes("ВСТАВЬ") &&
    !cfg.SUPABASE_ANON_KEY.includes("ВСТАВЬ");

  const $ = (id) => document.getElementById(id);

  const authView = $("authView");
  const appView = $("appView");
  const message = $("authMessage");

  let client = null;
  let currentUser = null;
  let currentProfile = null;

  // Данные административной панели
  let adminStudentsData = [];
  let adminAchievementsData = [];

  function showMessage(text, error = true) {
    message.textContent = text;
    message.style.color = error ? "var(--orange)" : "var(--teal)";
  }

  function cleanBook(book) {
    return book.trim().replace(/\s+/g, "");
  }

  // Преобразование номера зачётки в служебный логин
  async function alias(book) {
    const normalized = book.trim().toLowerCase();
    const bytes = new TextEncoder().encode(normalized);
    const hash = await crypto.subtle.digest("SHA-256", bytes);

    const hex = Array.from(new Uint8Array(hash))
      .map(b => b.toString(16).padStart(2, "0"))
      .join("");

    return `pgas-${hex}@example.com`;
  }

  function switchTab(tab) {
    document.querySelectorAll(".tab").forEach(b => {
      b.classList.toggle("active", b.dataset.tab === tab);
    });

    $("loginForm").classList.toggle("hidden", tab !== "login");
    $("registerForm").classList.toggle("hidden", tab !== "register");

    showMessage("");
  }

  document.querySelectorAll(".tab").forEach(b => {
    b.addEventListener("click", () => switchTab(b.dataset.tab));
  });

  // ИНИЦИАЛИЗАЦИЯ
  async function init() {
    if (!configured || !window.supabase) {
      showMessage("Не удалось подключить Supabase. Проверь config.js.");
      return;
    }

    client = window.supabase.createClient(
      cfg.SUPABASE_URL,
      cfg.SUPABASE_ANON_KEY
    );

    const { data, error } = await client.auth.getSession();

    if (error) {
      showMessage("Не удалось проверить авторизацию.");
      return;
    }

    if (data.session) {
      await enterPortal(data.session.user);
    }
  }

  // РЕГИСТРАЦИЯ
  $("registerForm").addEventListener("submit", async e => {
    e.preventDefault();

    if (!client) {
      return showMessage("Supabase не подключён.");
    }

    const name = $("regName").value.trim();
    const group = $("regGroup").value.trim();
    const course = Number($("regCourse").value);
    const book = cleanBook($("regBook").value);
    const password = $("regPassword").value;

    if (book.length < 4 || book.length > 40) {
      return showMessage("Проверь номер зачётной книжки.");
    }

    if (password.length < 8) {
      return showMessage("Пароль должен содержать минимум 8 символов.");
    }

    if (!name || !group || !Number.isInteger(course) ||
        course < 1 || course > 6) {
      return showMessage("Проверь ФИО, группу и курс.");
    }

    showMessage("Создаём аккаунт…", false);

    try {
      const { data, error } = await client.functions.invoke(
        "pgas-register",
        {
          body: {
            book,
            password,
            full_name: name,
            group_name: group,
            course
          }
        }
      );

      if (error || data?.error || !data?.success) {
        return showMessage(
          data?.error || error?.message || "Не удалось создать аккаунт."
        );
      }

      showMessage("Аккаунт создан. Выполняем вход…", false);

      const email = await alias(book);

      const { data: loginData, error: loginError } =
        await client.auth.signInWithPassword({
          email,
          password
        });

      if (loginError) {
        return showMessage(
          "Аккаунт создан, но вход не выполнен. Попробуй войти отдельно."
        );
      }

      await enterPortal(loginData.user);

    } catch (error) {
      console.error(error);
      showMessage("Ошибка соединения с сервером.");
    }
  });

  // ВХОД
  $("loginForm").addEventListener("submit", async e => {
    e.preventDefault();

    if (!client) {
      return showMessage("Supabase не подключён.");
    }

    const book = cleanBook($("loginBook").value);
    const password = $("loginPassword").value;

    if (!book || !password) {
      return showMessage("Введи номер зачётки и пароль.");
    }

    showMessage("Выполняем вход…", false);

    try {
      const email = await alias(book);

      const { data, error } =
        await client.auth.signInWithPassword({
          email,
          password
        });

      if (error) {
        return showMessage(
          "Не удалось войти. Проверь номер зачётки и пароль."
        );
      }

      await enterPortal(data.user);

    } catch (error) {
      console.error(error);
      showMessage("Ошибка соединения с сервером.");
    }
  });

  // ВХОД В ЛИЧНЫЙ КАБИНЕТ
  async function enterPortal(user) {
    currentUser = user;

    const { data: profile, error } = await client
      .from("profiles")
      .select("*")
      .eq("id", user.id)
      .single();

    if (error || !profile) {
      console.error(error);
      showMessage("Не удалось загрузить профиль.");
      await client.auth.signOut();
      return;
    }

    currentProfile = profile;

    authView.classList.add("hidden");
    appView.classList.remove("hidden");

    $("welcomeName").textContent =
      (profile.full_name || "студент").split(" ")[1] ||
      profile.full_name ||
      "студент";

    $("welcomeMeta").textContent =
      `${profile.group_name || "Группа не указана"} · ${profile.course || "—"} курс`;

    const isAdmin = profile.role === "admin";

    $("adminPanel").classList.toggle("hidden", !isAdmin);

    await loadAchievements();

    if (isAdmin) {
      await loadAdmin();
    }

    if (user.user_metadata?.must_change_password) {
      $("changePasswordModal").classList.remove("hidden");
    }
  }

  // ЗАГРУЗКА СОБСТВЕННЫХ ДОСТИЖЕНИЙ
  async function loadAchievements() {
    const { data, error } = await client
      .from("achievements")
      .select("*")
      .eq("user_id", currentUser.id)
      .order("created_at", { ascending: false });

    if (error) {
      console.error(error);
      return;
    }

    const items = data || [];

    const total = items.reduce(
      (sum, a) => sum + Number(a.points || 0),
      0
    );

    $("totalPoints").textContent =
      total.toLocaleString("ru-RU");

    $("achievementCount").textContent = items.length;

    $("recordCounter").textContent =
      `${items.length} ${plural(items.length, "запись", "записи", "записей")}`;

    const list = $("achievementList");

    if (!items.length) {
      list.innerHTML =
        '<div class="empty">Пока здесь пусто. Добавь своё первое достижение.</div>';
      return;
    }

    list.innerHTML = items.map(a => `
      <article class="achievement">
        <div>
          <div class="category">${esc(a.category)}</div>
          <h3>${esc(a.title)}</h3>
          <p>${esc(a.description || "Без описания")}</p>
          <button class="delete-btn" data-delete="${esc(a.id)}">
            Удалить запись
          </button>
        </div>
        <div class="points">
          +${Number(a.points).toLocaleString("ru-RU")} б.
        </div>
      </article>
    `).join("");

    list.querySelectorAll("[data-delete]").forEach(btn => {
      btn.addEventListener("click", async () => {
        if (!confirm("Удалить это достижение?")) return;

        const { error } = await client
          .from("achievements")
          .delete()
          .eq("id", btn.dataset.delete);

        if (error) {
          alert("Не удалось удалить запись.");
        } else {
          await loadAchievements();
        }
      });
    });
  }

  // ДОБАВЛЕНИЕ ДОСТИЖЕНИЯ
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

    if (
      !payload.category ||
      !payload.title ||
      !Number.isFinite(payload.points) ||
      payload.points < 0
    ) {
      return;
    }

    const { error } = await client
      .from("achievements")
      .insert(payload);

    if (error) {
      console.error(error);
      alert("Не удалось добавить достижение.");
      return;
    }

    e.target.reset();
    await loadAchievements();
  });

  // ЗАГРУЗКА АДМИНИСТРАТИВНОЙ ПАНЕЛИ
  async function loadAdmin() {
    if (currentProfile?.role !== "admin") return;

    $("adminTable").innerHTML =
      '<tr><td colspan="6">Загружаем данные…</td></tr>';

    const { data: profiles, error: pErr } = await client
      .from("profiles")
      .select("id,full_name,group_name,course");

    if (pErr) {
      console.error("Ошибка загрузки студентов:", pErr);
      $("adminTable").innerHTML =
        '<tr><td colspan="6">Не удалось загрузить студентов.</td></tr>';
      return;
    }

    const { data: achievements, error: aErr } = await client
      .from("achievements")
      .select("id,user_id,category,title,description,points,created_at")
      .order("created_at", { ascending: false });

    if (aErr) {
      console.error("Ошибка загрузки достижений:", aErr);
      $("adminTable").innerHTML =
        '<tr><td colspan="6">Не удалось загрузить достижения.</td></tr>';
      return;
    }

    adminStudentsData = profiles || [];
    adminAchievementsData = achievements || [];

    const sums = {};

    adminAchievementsData.forEach(a => {
      sums[a.user_id] ||= {
        count: 0,
        points: 0
      };

      sums[a.user_id].count++;
      sums[a.user_id].points += Number(a.points || 0);
    });

    $("adminStudents").textContent =
      adminStudentsData.length;

    $("adminAchievements").textContent =
      adminAchievementsData.length;

    const totalPoints = adminAchievementsData.reduce(
      (sum, a) => sum + Number(a.points || 0),
      0
    );

    $("adminPoints").textContent =
      totalPoints.toLocaleString("ru-RU");

    renderAdminTable();
  }

  // ОТОБРАЖЕНИЕ ТАБЛИЦЫ СТУДЕНТОВ
  function renderAdminTable() {
    const search = $("adminSearch").value
      .trim()
      .toLowerCase();

    const filtered = adminStudentsData.filter(p => {
      const name = (p.full_name || "").toLowerCase();
      const group = (p.group_name || "").toLowerCase();

      return name.includes(search) || group.includes(search);
    });

    $("adminStudentCount").textContent =
      `${filtered.length} ${plural(filtered.length, "студент", "студента", "студентов")}`;

    const sums = {};

    adminAchievementsData.forEach(a => {
      sums[a.user_id] ||= {
        count: 0,
        points: 0
      };

      sums[a.user_id].count++;
      sums[a.user_id].points += Number(a.points || 0);
    });

    if (!filtered.length) {
      $("adminTable").innerHTML =
        '<tr><td colspan="6">Студенты не найдены.</td></tr>';
      return;
    }

    $("adminTable").innerHTML = filtered.map(p => {
      const s = sums[p.id] || {
        count: 0,
        points: 0
      };

      return `
        <tr>
          <td>${esc(p.full_name)}</td>
          <td>${esc(p.group_name)}</td>
          <td>${p.course || "—"}</td>
          <td>${s.count}</td>
          <td>${s.points.toLocaleString("ru-RU")}</td>
          <td>
            <button
              class="admin-table-button"
              type="button"
              data-student="${esc(p.id)}"
            >
              Открыть
            </button>
          </td>
        </tr>
      `;
    }).join("");

    $("adminTable").querySelectorAll("[data-student]").forEach(btn => {
      btn.addEventListener("click", () => {
        openStudentDetails(btn.dataset.student);
      });
    });
  }

  // ПРОСМОТР КАРТОЧКИ СТУДЕНТА
  function openStudentDetails(studentId) {
    if (currentProfile?.role !== "admin") return;

    const student = adminStudentsData.find(p => p.id === studentId);

    if (!student) return;

    const items = adminAchievementsData.filter(
      a => a.user_id === studentId
    );

    const total = items.reduce(
      (sum, a) => sum + Number(a.points || 0),
      0
    );

    $("adminDetailName").textContent = student.full_name;

    $("adminDetailMeta").textContent =
      `${student.group_name} · ${student.course} курс`;

    $("adminDetailCount").textContent = items.length;

    $("adminDetailPoints").textContent =
      total.toLocaleString("ru-RU");

    const list = $("adminDetailList");

    if (!items.length) {
      list.innerHTML =
        '<div class="empty">У этого студента пока нет достижений.</div>';
    } else {
      list.innerHTML = items.map(a => `
        <article class="achievement">
          <div>
            <div class="category">${esc(a.category)}</div>
            <h3>${esc(a.title)}</h3>
            <p>${esc(a.description || "Без описания")}</p>
          </div>
          <div class="points">
            +${Number(a.points).toLocaleString("ru-RU")} б.
          </div>
        </article>
      `).join("");
    }

    $("adminStudentDetails").classList.remove("hidden");

    $("adminStudentDetails").scrollIntoView({
      behavior: "smooth",
      block: "start"
    });
  }

  // ПОИСК СТУДЕНТОВ
  $("adminSearch").addEventListener("input", () => {
    renderAdminTable();
  });

  // ОБНОВЛЕНИЕ ДАННЫХ
  $("adminRefresh").addEventListener("click", async () => {
    $("adminRefresh").disabled = true;
    $("adminRefresh").textContent = "Обновляем…";

    await loadAdmin();

    $("adminRefresh").disabled = false;
    $("adminRefresh").textContent = "↻ Обновить данные";
  });

  // ЗАКРЫТИЕ КАРТОЧКИ СТУДЕНТА
  $("adminCloseDetails").addEventListener("click", () => {
    $("adminStudentDetails").classList.add("hidden");
  });

  // ВЫХОД
  $("logoutBtn").addEventListener("click", async () => {
    await client.auth.signOut();

    currentUser = null;
    currentProfile = null;

    adminStudentsData = [];
    adminAchievementsData = [];

    appView.classList.add("hidden");
    authView.classList.remove("hidden");
  });

  // СМЕНА ПАРОЛЯ
  $("changePasswordForm").addEventListener("submit", async e => {
    e.preventDefault();

    const password = $("newPassword").value;

    if (password.length < 8) {
      return alert("Минимум 8 символов.");
    }

    const { error } = await client.auth.updateUser({
      password,
      data: {
        must_change_password: false
      }
    });

    if (error) {
      alert("Не удалось обновить пароль.");
      return;
    }

    $("changePasswordModal").classList.add("hidden");
    alert("Пароль обновлён.");
  });

  // ВСПОМОГАТЕЛЬНЫЕ ФУНКЦИИ
  function esc(value) {
    return String(value ?? "").replace(/[&<>"']/g, c => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    }[c]));
  }

  function plural(n, one, few, many) {
    const n10 = n % 10;
    const n100 = n % 100;

    return n10 === 1 && n100 !== 11
      ? one
      : n10 >= 2 && n10 <= 4 &&
        (n100 < 12 || n100 > 14)
        ? few
        : many;
  }

  init();

})();
