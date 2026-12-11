(() => {
  const cfg = window.PGAS_CONFIG || {};

  const configured = cfg.SUPABASE_URL &&
    cfg.SUPABASE_ANON_KEY &&
    !cfg.SUPABASE_URL.includes("ВСТАВЬ") &&
    !cfg.SUPABASE_ANON_KEY.includes("ВСТАВЬ");

  const $ = id => document.getElementById(id);

  const authView = $("authView");
  const appView = $("appView");
  const message = $("authMessage");

  let client = null;
  let currentUser = null;
  let currentProfile = null;

  let adminStudentsData = [];
  let adminAchievementsData = [];

  // ==========================================
  // ТАБЛИЦЫ НАЧИСЛЕНИЯ БАЛЛОВ
  // ==========================================

  const general = {
    "Большое": {
      "Руководитель": 35,
      "Организатор": 25,
      "Координатор": 20,
      "Держатель процесса": 15,
      "Волонтёр": 4
    },
    "Среднее": {
      "Руководитель": 21,
      "Организатор": 15,
      "Держатель процесса": 9,
      "Волонтёр": 3
    },
    "Малое": {
      "Руководитель": 8,
      "Организатор": 6,
      "Держатель процесса": 4,
      "Волонтёр": 2
    },
    "Медиапроект": {
      "Руководитель": 15,
      "Организатор": 10,
      "Держатель процесса": 5,
      "Волонтёр": 1
    }
  };

  const systematic = {
    "Международный, Россия": {
      "Руководитель": null,
      "Организатор": 35,
      "Держатель процесса": 15,
      "Волонтёр": 3
    },
    "Федеральный округ": {
      "Руководитель": 50,
      "Организатор": 25,
      "Держатель процесса": 10,
      "Волонтёр": 2
    },
    "Регион": {
      "Руководитель": 25,
      "Организатор": 15,
      "Держатель процесса": 7,
      "Волонтёр": 1
    },
    "Город (муниципальная организация)": {
      "Руководитель": 15,
      "Организатор": 10,
      "Держатель процесса": 5,
      "Волонтёр": 1
    }
  };

  const pubBands = [
    [3, 6, 2],
    [7, 12, 4],
    [13, 18, 6],
    [19, 24, 8],
    [25, 30, 10],
    [31, 36, 12],
    [37, 42, 14],
    [43, 48, 16],
    [49, 54, 18],
    [55, Infinity, 20]
  ];

  const prodBands = [
    [1, 3, 3],
    [4, 5, 7],
    [6, 7, 11],
    [8, 9, 15],
    [10, 11, 19],
    [12, 13, 23],
    [14, Infinity, 27]
  ];

  const awardPoints = {
    all: {
      "1 место": 12,
      "2 место": 10,
      "3 место": 8,
      "Специальный приз": 6,
      "Участник": 2
    },
    regional: {
      "1 место": 8,
      "2 место": 6,
      "3 место": 4,
      "Специальный приз": 2,
      "Участник": 1
    },
    university: {
      "Гран-при": 8,
      "1 место": 6,
      "2 место": 4,
      "3 место": 2,
      "Участник": 1
    }
  };

  // ==========================================
  // ОБЩИЕ ФУНКЦИИ
  // ==========================================

  function showMessage(text, error = true) {
    message.textContent = text;
    message.style.color = error ? "var(--orange)" : "var(--teal)";
  }

  function cleanBook(book) {
    return book.trim().replace(/\s+/g, "");
  }

  async function alias(book) {
    const normalized = book.trim().toLowerCase();
    const bytes = new TextEncoder().encode(normalized);
    const hash = await crypto.subtle.digest("SHA-256", bytes);

    const hex = Array.from(new Uint8Array(hash))
      .map(b => b.toString(16).padStart(2, "0"))
      .join("");

    return `pgas-${hex}@example.com`;
  }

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

  function formatPoints(value) {
    return Number(value || 0).toLocaleString("ru-RU", {
      maximumFractionDigits: 2
    });
  }

  function showScore(id, points) {
    $(id).textContent = `${formatPoints(points)} баллов`;
  }

  // ==========================================
  // ПЕРЕКЛЮЧЕНИЕ ФОРМ
  // ==========================================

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

  // Вкладки достижений

  document.querySelectorAll("[data-score-tab]").forEach(button => {
    button.addEventListener("click", () => {
      const tab = button.dataset.scoreTab;

      document.querySelectorAll("[data-score-tab]").forEach(b => {
        b.classList.toggle("active", b === button);
      });

      document.querySelectorAll(".score-page").forEach(page => {
        page.classList.toggle("active", page.id === `score-${tab}`);
      });
    });
  });

  // Внутренние вкладки систематической деятельности
  document.querySelectorAll("[data-score-subtab]").forEach(button => {
    button.addEventListener("click", () => {
      const tab = button.dataset.scoreSubtab;

      document.querySelectorAll("[data-score-subtab]").forEach(b => {
        const active = b === button;
        b.classList.toggle("active", active);
        b.setAttribute("aria-selected", String(active));
      });

      document.querySelectorAll(".score-subpage").forEach(page => {
        page.classList.toggle("active", page.id === `score-${tab}`);
      });
    });
  });

  // ==========================================
  // РАСЧЁТ МЕРОПРИЯТИЙ
  // ==========================================

  function updateEventRoles() {
    const level = $("eventLevel").value;

    const table = general[level] || systematic[level];
    const roleSelect = $("eventRole");

    roleSelect.innerHTML = "";

    Object.entries(table).forEach(([role, points]) => {
      if (points === null) return;

      const option = document.createElement("option");
      option.value = role;
      option.textContent = role;
      roleSelect.appendChild(option);
    });

    updateEventPreview();
  }

  function calculateEvent() {
    const level = $("eventLevel").value;
    const role = $("eventRole").value;

    const table = general[level] || systematic[level];
    return Number(table?.[role] || 0);
  }

  function updateEventPreview() {
    const level = $("eventLevel").value;
    const points = calculateEvent();

    showScore("eventPreview", points);

    $("eventHint").textContent =
      systematic[level]
        ? "Систематическая деятельность: баллы зависят от уровня и роли."
        : "Общественная деятельность: баллы зависят от масштаба мероприятия и роли.";
  }

  $("eventLevel").addEventListener("change", updateEventRoles);
  $("eventRole").addEventListener("change", updateEventPreview);

  updateEventRoles();

  // ==========================================
  // РАСЧЁТ СИСТЕМАТИЧЕСКИХ ДОЛЖНОСТЕЙ
  // ==========================================

  function calculateRole() {
    const type = $("roleType").value;

    if (type === "tutor") return 10;
    if (type === "leader") return 10;
    if (type === "chair") return 50;

    if (type === "deputy") {
      const count = Math.max(1, Number($("deputies").value) || 1);
      return 30 / count;
    }

    return 0;
  }

  function updateRolePreview() {
    const type = $("roleType").value;
    const isDeputy = type === "deputy";

    $("deputyWrap").classList.toggle("hidden", !isDeputy);

    const points = calculateRole();

    showScore("rolePreview", points);

    $("deputyPreview").textContent = isDeputy
      ? "30 баллов распределяются между всеми заместителями председателя."
      : "Баллы начисляются за занимаемую должность.";
  }

  $("roleType").addEventListener("change", updateRolePreview);
  $("deputies").addEventListener("input", updateRolePreview);

  updateRolePreview();

  // ==========================================
  // РАСЧЁТ МЕДИА
  // ==========================================

  function getBandPoints(count, bands) {
    const band = bands.find(([min, max]) =>
      count >= min && count <= max
    );

    return band ? band[2] : 0;
  }

  function calculateMedia() {
    const type = $("mediaType").value;
    const count = Math.max(0, Number($("mediaCount").value) || 0);

    let points = 0;

    if (type === "social") {
      points = getBandPoints(count, pubBands);
    } else {
      points = getBandPoints(count, prodBands);
      points += Number($("mediaAward").value || 0);
    }

    return points;
  }

  function updateMediaPreview() {
    const type = $("mediaType").value;

    $("mediaAwardWrap").classList.toggle(
      "hidden",
      type !== "production"
    );

    showScore("mediaPreview", calculateMedia());

    $("mediaHint").textContent = type === "social"
      ? "Учитывается количество публикаций в аккаунтах."
      : "Учитывается количество созданных программ и материалов.";
  }

  $("mediaType").addEventListener("change", updateMediaPreview);
  $("mediaCount").addEventListener("input", updateMediaPreview);
  $("mediaAward").addEventListener("change", updateMediaPreview);

  updateMediaPreview();

  // ==========================================
  // РАСЧЁТ ПРЕМИЙ
  // ==========================================

  function updateAwardResults() {
    const level = $("awardLevel").value;
    const results = awardPoints[level];

    $("awardResult").innerHTML = "";

    Object.keys(results).forEach(result => {
      const option = document.createElement("option");
      option.value = result;
      option.textContent = result;
      $("awardResult").appendChild(option);
    });

    updateAwardPreview();
  }

  function calculateAward() {
    const level = $("awardLevel").value;
    const result = $("awardResult").value;

    return Number(awardPoints[level]?.[result] || 0);
  }

  function updateAwardPreview() {
    showScore("awardPreview", calculateAward());
  }

  $("awardLevel").addEventListener("change", updateAwardResults);
  $("awardResult").addEventListener("change", updateAwardPreview);

  updateAwardResults();

  // ==========================================
  // ИНИЦИАЛИЗАЦИЯ SUPABASE
  // ==========================================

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

  // ==========================================
  // РЕГИСТРАЦИЯ
  // ==========================================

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

  // ==========================================
  // ВХОД
  // ==========================================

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

  // ==========================================
  // ВХОД В ЛИЧНЫЙ КАБИНЕТ
  // ==========================================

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

    // Навигация администратора доступна только аккаунтам с ролью admin.
    $("dashboardNav").classList.toggle("hidden", !isAdmin);
    $("adminNavTab").classList.toggle("hidden", !isAdmin);
    $("adminPanel").classList.add("hidden");
    $("studentDashboard").classList.remove("hidden");
    setDashboardTab("student");

    // Кнопка удаления аккаунта доступна только администратору.
    $("deleteAccountBtn").classList.toggle("hidden", !isAdmin);

    await loadAchievements();

    if (isAdmin) {
      await loadAdmin();
    }

    if (user.user_metadata?.must_change_password) {
      $("changePasswordModal").classList.remove("hidden");
    }
  }

  // ==========================================
  // ЗАГРУЗКА ДОСТИЖЕНИЙ СТУДЕНТА
  // ==========================================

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

    $("totalPoints").textContent = formatPoints(total);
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
          +${formatPoints(a.points)} б.
        </div>
      </article>
    `).join("");

    // ==========================================
    // УДАЛЕНИЕ СОБСТВЕННЫХ ДОСТИЖЕНИЙ
    // ==========================================

    list.querySelectorAll("[data-delete]").forEach(btn => {
      btn.addEventListener("click", async () => {
        if (!confirm("Удалить это достижение?")) return;

        btn.disabled = true;
        btn.textContent = "Удаляем…";

        const { error } = await client
          .from("achievements")
          .delete()
          .eq("id", btn.dataset.delete)
          .eq("user_id", currentUser.id);

        if (error) {
          console.error(error);
          alert("Не удалось удалить запись.");

          btn.disabled = false;
          btn.textContent = "Удалить запись";
          return;
        }

        await loadAchievements();

        if (currentProfile?.role === "admin") {
          await loadAdmin();
        }
      });
    });
  }

  // ==========================================
  // СОХРАНЕНИЕ ДОСТИЖЕНИЯ
  // ==========================================

  async function saveAchievement(category, title, description, points, form) {
    if (!client || !currentUser) {
      alert("Сначала войди в личный кабинет.");
      return;
    }

    if (!title.trim()) {
      alert("Укажи название достижения.");
      return;
    }

    if (!Number.isFinite(points) || points <= 0) {
      alert("По выбранным параметрам баллы не начисляются.");
      return;
    }

    const payload = {
      user_id: currentUser.id,
      category,
      title: title.trim(),
      description: description.trim(),
      points
    };

    const { error } = await client
      .from("achievements")
      .insert(payload);

    if (error) {
      console.error(error);
      alert("Не удалось добавить достижение.");
      return;
    }

    form.reset();

    updateEventRoles();
    updateRolePreview();
    updateMediaPreview();
    updateAwardResults();

    await loadAchievements();

    if (currentProfile?.role === "admin") {
      await loadAdmin();
    }
  }

  // ==========================================
  // ФОРМА МЕРОПРИЯТИЙ
  // ==========================================

  $("eventForm").addEventListener("submit", async e => {
    e.preventDefault();

    const level = $("eventLevel").value;
    const role = $("eventRole").value;
    const points = calculateEvent();
    const title = $("eventName").value.trim();

    const category = systematic[level]
      ? "Систематическая деятельность"
      : "Мероприятия";

    const description =
      `Уровень: ${level}. Роль: ${role}.`;

    await saveAchievement(
      category,
      title,
      description,
      points,
      e.target
    );
  });

  // ==========================================
  // ФОРМА ДОЛЖНОСТЕЙ
  // ==========================================

  $("roleForm").addEventListener("submit", async e => {
    e.preventDefault();

    const type = $("roleType").value;
    const name = $("roleName").value.trim();
    const points = calculateRole();

    const titles = {
      tutor: "Тьютор / наставник первокурсников",
      leader: "Староста группы / общежития",
      chair: "Председатель студенческого объединения / студсовета",
      deputy: "Заместитель председателя студенческого объединения / студсовета"
    };

    const description = type === "deputy"
      ? `Организация: ${name}. Количество заместителей: ${$("deputies").value}.`
      : `Организация: ${name}.`;

    await saveAchievement(
      "Систематическая деятельность · Должности",
      titles[type],
      description,
      points,
      e.target
    );
  });

  // ==========================================
  // ФОРМА МЕДИА
  // ==========================================

  $("mediaForm").addEventListener("submit", async e => {
    e.preventDefault();

    const type = $("mediaType").value;
    const name = $("mediaName").value.trim();
    const count = Number($("mediaCount").value);
    const points = calculateMedia();

    if (!Number.isInteger(count) || count < 0) {
      alert("Укажи корректное количество материалов.");
      return;
    }

    const title = type === "social"
      ? `Ведение аккаунтов: ${name}`
      : `Создание медиапродукции: ${name}`;

    let description =
      `Количество публикаций / материалов: ${count}.`;

    if (type === "production" && Number($("mediaAward").value) > 0) {
      description += " Дополнительно: всероссийский конкурс, 1 место (+12 баллов).";
    }

    await saveAchievement(
      "Медиа",
      title,
      description,
      points,
      e.target
    );
  });

  // ==========================================
  // ФОРМА ПРЕМИЙ
  // ==========================================

  $("awardForm").addEventListener("submit", async e => {
    e.preventDefault();

    const level = $("awardLevel").value;
    const result = $("awardResult").value;
    const title = $("awardName").value.trim();
    const points = calculateAward();

    const levelNames = {
      all: "Всероссийский",
      regional: "Региональный",
      university: "Вузовский"
    };

    const description =
      `Уровень: ${levelNames[level]}. Результат: ${result}.`;

    await saveAchievement(
      "Премии и конкурсы",
      title,
      description,
      points,
      e.target
    );
  });

  // ==========================================
  // АДМИНИСТРАТИВНАЯ ПАНЕЛЬ
  // ==========================================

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
      return false;
    }

    const { data: achievements, error: aErr } = await client
      .from("achievements")
      .select("id,user_id,category,title,description,points,created_at")
      .order("created_at", { ascending: false });

    if (aErr) {
      console.error("Ошибка загрузки достижений:", aErr);
      $("adminTable").innerHTML =
        '<tr><td colspan="6">Не удалось загрузить достижения.</td></tr>';
      return false;
    }

    adminStudentsData = profiles || [];
    adminAchievementsData = achievements || [];

    $("adminStudents").textContent = adminStudentsData.length;
    $("adminAchievements").textContent = adminAchievementsData.length;

    const totalPoints = adminAchievementsData.reduce(
      (sum, a) => sum + Number(a.points || 0),
      0
    );

    $("adminPoints").textContent = formatPoints(totalPoints);

    renderAdminTable();
    return true;
  }

  // ==========================================
  // ЭКСПОРТ АДМИНИСТРАТИВНЫХ ДАННЫХ В EXCEL
  // ==========================================

  async function exportAdminExcel() {
    if (currentProfile?.role !== "admin") {
      alert("Экспорт доступен только администратору.");
      return;
    }

    const button = $("adminExportExcel");
    button.disabled = true;
    button.textContent = "Формируем файл…";

    try {
      if (!window.XLSX) {
        throw new Error("Не загрузилась библиотека Excel. Обнови страницу и попробуй ещё раз.");
      }

      // Перед экспортом получаем актуальные данные из Supabase.
      const loaded = await loadAdmin();
      if (!loaded) {
        throw new Error("Не удалось обновить данные. Excel не сформирован.");
      }

      const students = adminStudentsData;
      const achievements = adminAchievementsData;

      const studentById = new Map(
        students.map(student => [student.id, student])
      );

      const totals = new Map();

      achievements.forEach(item => {
        const current = totals.get(item.user_id) || { count: 0, points: 0 };
        current.count += 1;
        current.points += Number(item.points || 0);
        totals.set(item.user_id, current);
      });

      // Лист 1: сводная информация по студентам.
      const studentRows = [
        ["ФИО", "Группа", "Курс", "Количество достижений", "Сумма баллов"]
      ];

      students.forEach(student => {
        const total = totals.get(student.id) || { count: 0, points: 0 };

        studentRows.push([
          student.full_name || "",
          student.group_name || "",
          student.course ?? "",
          total.count,
          total.points
        ]);
      });

      // Лист 2: полный перечень достижений.
      const achievementRows = [
        ["ФИО студента", "Категория", "Название достижения", "Описание", "Баллы", "Дата добавления"]
      ];

      achievements.forEach(item => {
        const student = studentById.get(item.user_id);

        let date = "";
        if (item.created_at) {
          const parsedDate = new Date(item.created_at);
          date = Number.isNaN(parsedDate.getTime())
            ? String(item.created_at)
            : parsedDate.toLocaleString("ru-RU");
        }

        achievementRows.push([
          student?.full_name || "Профиль не найден",
          item.category || "",
          item.title || "",
          item.description || "",
          Number(item.points || 0),
          date
        ]);
      });

      const workbook = window.XLSX.utils.book_new();

      const studentsSheet = window.XLSX.utils.aoa_to_sheet(studentRows);
      studentsSheet["!cols"] = [
        { wch: 32 },
        { wch: 16 },
        { wch: 10 },
        { wch: 23 },
        { wch: 17 }
      ];
      studentsSheet["!autofilter"] = {
        ref: `A1:E${Math.max(1, studentRows.length)}`
      };

      const achievementsSheet = window.XLSX.utils.aoa_to_sheet(achievementRows);
      achievementsSheet["!cols"] = [
        { wch: 32 },
        { wch: 30 },
        { wch: 42 },
        { wch: 65 },
        { wch: 12 },
        { wch: 22 }
      ];
      achievementsSheet["!autofilter"] = {
        ref: `A1:F${Math.max(1, achievementRows.length)}`
      };

      window.XLSX.utils.book_append_sheet(workbook, studentsSheet, "Студенты");
      window.XLSX.utils.book_append_sheet(workbook, achievementsSheet, "Достижения");

      const now = new Date();
      const stamp = [
        now.getFullYear(),
        String(now.getMonth() + 1).padStart(2, "0"),
        String(now.getDate()).padStart(2, "0")
      ].join("-");

      window.XLSX.writeFile(workbook, `PGAS_Obshchestvo_${stamp}.xlsx`);
    } catch (error) {
      console.error("Ошибка экспорта Excel:", error);
      alert(error.message || "Не удалось сформировать Excel-файл.");
    } finally {
      button.disabled = false;
      button.textContent = "↓ Скачать Excel";
    }
  }

  function renderAdminTable() {
    const search = $("adminSearch").value.trim().toLowerCase();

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
          <td>${formatPoints(s.points)}</td>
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

  // ==========================================
  // КАРТОЧКА СТУДЕНТА
  // ==========================================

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
    $("adminDetailPoints").textContent = formatPoints(total);

    const list = $("adminDetailList");
    // ==========================================
// УДАЛЕНИЕ АККАУНТА СТУДЕНТА
// ==========================================

const oldDeleteButton = $("adminDeleteStudentAccount");
if (oldDeleteButton) oldDeleteButton.remove();

const deleteAccountButton = document.createElement("button");

deleteAccountButton.id = "adminDeleteStudentAccount";
deleteAccountButton.className = "delete-btn";
deleteAccountButton.type = "button";
deleteAccountButton.textContent = "Удалить аккаунт студента";

list.parentNode.insertBefore(deleteAccountButton, list);

deleteAccountButton.addEventListener("click", async () => {
  if (student.role === "admin") {
    alert("Можно удалять только аккаунты студентов.");
    return;
  }

  if (studentId === currentUser.id) {
    alert("Нельзя удалить собственный аккаунт через эту функцию.");
    return;
  }

  const confirmed = confirm(
    `Удалить аккаунт студента ${student.full_name}?\n\nВсе его достижения также будут удалены. Это действие нельзя отменить.`
  );

  if (!confirmed) return;

  deleteAccountButton.disabled = true;
  deleteAccountButton.textContent = "Удаляем аккаунт…";

 const { data, error } = await client.functions.invoke(
  "pgas-delete-user",
  {
    body: {
      userId: studentId
    }
  }
);

if (error || data?.error) {
  console.error("Ошибка удаления аккаунта:", error || data);

  let errorMessage = data?.error || error?.message || "Неизвестная ошибка";

  if (error?.context instanceof Response) {
    try {
      const responseData = await error.context.json();
      errorMessage = responseData.error || responseData.message || errorMessage;
    } catch (e) {
      console.error("Не удалось прочитать ответ сервера:", e);
    }
  }

  alert("Не удалось удалить аккаунт:\n" + errorMessage);

  deleteAccountButton.disabled = false;
  deleteAccountButton.textContent = "Удалить аккаунт студента";
  return;
}
  $("adminStudentDetails").classList.add("hidden");

  await loadAdmin();

  alert("Аккаунт студента успешно удалён.");
});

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

            <button
              class="delete-btn"
              data-admin-delete="${esc(a.id)}"
              type="button"
            >
              Удалить запись
            </button>
          </div>

          <div class="points">
            +${formatPoints(a.points)} б.
          </div>
        </article>
      `).join("");

      // ==========================================
      // УДАЛЕНИЕ ДОСТИЖЕНИЙ АДМИНИСТРАТОРОМ
      // ==========================================

      list.querySelectorAll("[data-admin-delete]").forEach(btn => {
        btn.addEventListener("click", async () => {
          if (!confirm("Удалить это достижение студента?")) return;

          btn.disabled = true;
          btn.textContent = "Удаляем…";

          const { error } = await client
            .from("achievements")
            .delete()
            .eq("id", btn.dataset.adminDelete)
            .eq("user_id", studentId);

          if (error) {
            console.error(error);
            alert("Не удалось удалить запись.");

            btn.disabled = false;
            btn.textContent = "Удалить запись";
            return;
          }

          await loadAdmin();

          // Обновляем карточку студента после удаления
          openStudentDetails(studentId);
        });
      });
    }

    $("adminStudentDetails").classList.remove("hidden");

    $("adminStudentDetails").scrollIntoView({
      behavior: "smooth",
      block: "start"
    });
  }

  // ==========================================
  // ПЕРЕКЛЮЧЕНИЕ РАЗДЕЛОВ ЛИЧНОГО КАБИНЕТА
  // ==========================================

  function setDashboardTab(tabName) {
    const showAdmin = tabName === "admin" && currentProfile?.role === "admin";

    $("studentDashboard").classList.toggle("hidden", showAdmin);
    $("adminPanel").classList.toggle("hidden", !showAdmin);

    document.querySelectorAll("[data-dashboard-tab]").forEach(button => {
      const active = button.dataset.dashboardTab === (showAdmin ? "admin" : "student");
      button.classList.toggle("active", active);
      button.setAttribute("aria-selected", String(active));
    });

    $("dashboardNav").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  document.querySelectorAll("[data-dashboard-tab]").forEach(button => {
    button.addEventListener("click", () => {
      setDashboardTab(button.dataset.dashboardTab);
    });
  });

  $("adminSearch").addEventListener("input", renderAdminTable);

  $("adminRefresh").addEventListener("click", async () => {
    $("adminRefresh").disabled = true;
    $("adminRefresh").textContent = "Обновляем…";

    await loadAdmin();

    $("adminRefresh").disabled = false;
    $("adminRefresh").textContent = "↻ Обновить данные";
  });

  $("adminExportExcel").addEventListener("click", exportAdminExcel);

  $("adminCloseDetails").addEventListener("click", () => {
    $("adminStudentDetails").classList.add("hidden");
  });

  // ==========================================
  // ВЫХОД
  // ==========================================

  $("logoutBtn").addEventListener("click", async () => {
    await client.auth.signOut();

    currentUser = null;
    currentProfile = null;

    adminStudentsData = [];
    adminAchievementsData = [];

    appView.classList.add("hidden");
    authView.classList.remove("hidden");
  });

  // ==========================================
  // СМЕНА ПАРОЛЯ
  // ==========================================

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

  // ==========================================
  // ЗАПУСК
  // ==========================================

  init();

})();
