const METHOD_ICONS = {
  "平底锅": "🍳",
  "微波炉": "📦",
  "烤箱": "🔥",
};

const TASTE_LABELS = ["", "1星 · 较清淡", "2星 · 还行", "3星 · 不错", "4星 · 很好吃", "5星 · 绝绝子"];
const DIFF_LABELS = ["", "1星 · 闭眼零失败", "2星 · 轻松上手", "3星 · 需注意火候", "4星 · 略考验手艺", "5星 · 大厨挑战"];

const state = {
  user: null,
  metadata: {
    cuisines: {},
    cooking_methods: ["平底锅", "微波炉", "烤箱"],
    demo_users: [],
  },
  filters: {
    country: "全部",
    region: "全部",
    method: "全部",
    search: "",
  },
  recipes: [],
  freshCount: 0,
  totalCount: 0,
  activeView: "discover",
  currentRecipe: null,
  detailServings: 1,
  checkedIngredients: new Set(),
  ratingDraft: {
    taste: 5,
    difficulty: 2,
  },
  pendingAfterLogin: null,
};

const els = {
  headerAvatar: document.getElementById("headerAvatar"),
  headerUserLabel: document.getElementById("headerUserLabel"),
  authTriggerBtn: document.getElementById("authTriggerBtn"),
  brandBtn: document.getElementById("brandBtn"),
  heroBadge: document.getElementById("heroBadge"),
  heroTitle: document.getElementById("heroTitle"),
  heroSubtitle: document.getElementById("heroSubtitle"),
  refreshFeedBtn: document.getElementById("refreshFeedBtn"),
  quickRandomBtn: document.getElementById("quickRandomBtn"),
  searchInput: document.getElementById("searchInput"),
  resetFilterBtn: document.getElementById("resetFilterBtn"),
  methodFilterRow: document.getElementById("methodFilterRow"),
  countryFilterRow: document.getElementById("countryFilterRow"),
  regionFilterGroup: document.getElementById("regionFilterGroup"),
  regionFilterRow: document.getElementById("regionFilterRow"),
  resultsSummary: document.getElementById("resultsSummary"),
  freshSummary: document.getElementById("freshSummary"),
  recipeGrid: document.getElementById("recipeGrid"),
  blindMethodSelect: document.getElementById("blindMethodSelect"),
  blindCountrySelect: document.getElementById("blindCountrySelect"),
  drawBlindboxBtn: document.getElementById("drawBlindboxBtn"),
  blindboxResult: document.getElementById("blindboxResult"),
  publishAuthBanner: document.getElementById("publishAuthBanner"),
  publishForm: document.getElementById("publishForm"),
  emojiPicker: document.getElementById("emojiPicker"),
  pubCountry: document.getElementById("pubCountry"),
  pubRegionSelect: document.getElementById("pubRegionSelect"),
  pubCustomRegionWrap: document.getElementById("pubCustomRegionWrap"),
  pubCustomRegion: document.getElementById("pubCustomRegion"),
  ingredientRows: document.getElementById("ingredientRows"),
  stepRows: document.getElementById("stepRows"),
  addIngredientBtn: document.getElementById("addIngredientBtn"),
  addStepBtn: document.getElementById("addStepBtn"),
  mineCard: document.getElementById("mineCard"),
  myRecipesGrid: document.getElementById("myRecipesGrid"),
  recipeModal: document.getElementById("recipeModal"),
  recipeModalBody: document.getElementById("recipeModalBody"),
  closeRecipeModal: document.getElementById("closeRecipeModal"),
  loginModal: document.getElementById("loginModal"),
  closeLoginModal: document.getElementById("closeLoginModal"),
  loginForm: document.getElementById("loginForm"),
  loginUsernameInput: document.getElementById("loginUsernameInput"),
  demoUsersRow: document.getElementById("demoUsersRow"),
  toast: document.getElementById("toast"),
};

function escapeHtml(str) {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

let toastTimer = null;
function showToast(message) {
  els.toast.textContent = message;
  els.toast.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    els.toast.classList.add("hidden");
  }, 2600);
}

async function api(url, options = {}) {
  const res = await fetch(url, {
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || "请求失败，请稍后重试");
  }
  return data;
}

function setView(viewName) {
  state.activeView = viewName;
  document.querySelectorAll(".view").forEach((section) => {
    section.classList.toggle("active", section.id === `view-${viewName}`);
  });
  document.querySelectorAll("[data-view]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.view === viewName);
  });
  if (viewName === "mine") {
    renderMineView();
  }
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function renderHeaderAndHero() {
  if (state.user) {
    const initial = escapeHtml(state.user.username.slice(0, 1));
    els.headerAvatar.textContent = initial;
    els.headerAvatar.style.background = state.user.avatar_color;
    els.headerAvatar.classList.add("solid");
    els.headerUserLabel.textContent = `${state.user.username} · 切换`;

    els.heroBadge.textContent = `欢迎回来 · 第 ${state.user.login_count} 次登录`;
    els.heroTitle.textContent = `${state.user.username}，今天想用什么做饭？`;
    els.heroSubtitle.textContent =
      state.freshCount > 0
        ? `本次登录已为你优先把 ${state.freshCount} 道未看菜谱排在前面，点「换一批」随时刷更多新菜。`
        : "你已经刷完这一轮全部菜谱啦，点击「换一批新菜谱」开启新一轮推荐！";

    els.publishAuthBanner.innerHTML = `<span class="fresh-badge">当前发布身份：${escapeHtml(state.user.username)}</span>`;
  } else {
    els.headerAvatar.textContent = "👋";
    els.headerAvatar.style.background = "";
    els.headerAvatar.classList.remove("solid");
    els.headerUserLabel.textContent = "登录 / 切换账号";

    els.heroBadge.textContent = "每日做饭灵感 · 青年灶台";
    els.heroTitle.textContent = "不知道今天吃什么？先刷一波好做的菜";
    els.heroSubtitle.textContent =
      "覆盖中餐、日韩餐、法餐、意餐与东南亚菜，按微波炉、烤箱或平底锅精准筛选。登录后每次都会刷出新菜谱！";

    els.publishAuthBanner.innerHTML = `<button type="button" class="btn btn-secondary btn-sm" id="inlinePublishLoginBtn">登录账号后即可发布</button>`;
    const inlineBtn = document.getElementById("inlinePublishLoginBtn");
    if (inlineBtn) inlineBtn.addEventListener("click", () => openLoginModal());
  }
}

function renderFilters() {
  const methods = ["全部", ...state.metadata.cooking_methods];
  els.methodFilterRow.innerHTML = methods
    .map((m) => {
      const icon = METHOD_ICONS[m] ? `${METHOD_ICONS[m]} ` : "";
      const active = state.filters.method === m ? "active" : "";
      return `<button type="button" class="chip chip-method ${active}" data-method="${escapeHtml(m)}">${icon}${escapeHtml(m)}</button>`;
    })
    .join("");

  const countries = ["全部", ...Object.keys(state.metadata.cuisines)];
  els.countryFilterRow.innerHTML = countries
    .map((c) => {
      const active = state.filters.country === c ? "active" : "";
      return `<button type="button" class="chip ${active}" data-country="${escapeHtml(c)}">${escapeHtml(c)}</button>`;
    })
    .join("");

  let regionPool = [];
  if (state.filters.country === "全部") {
    Object.values(state.metadata.cuisines).forEach((list) => {
      list.forEach((r) => {
        if (!regionPool.includes(r)) regionPool.push(r);
      });
    });
  } else {
    regionPool = state.metadata.cuisines[state.filters.country] || [];
  }

  const regions = ["全部", ...regionPool];
  els.regionFilterRow.innerHTML = regions
    .map((r) => {
      const active = state.filters.region === r ? "active" : "";
      return `<button type="button" class="chip chip-region ${active}" data-region="${escapeHtml(r)}">${escapeHtml(r)}</button>`;
    })
    .join("");

  els.methodFilterRow.querySelectorAll("[data-method]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.filters.method = btn.dataset.method;
      loadFilteredRecipes();
    });
  });

  els.countryFilterRow.querySelectorAll("[data-country]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.filters.country = btn.dataset.country;
      state.filters.region = "全部";
      loadFilteredRecipes();
    });
  });

  els.regionFilterRow.querySelectorAll("[data-region]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.filters.region = btn.dataset.region;
      loadFilteredRecipes();
    });
  });
}

function buildRecipeCardHtml(recipe) {
  const tasteText = recipe.rating_count ? `⭐ 味道 ${recipe.avg_taste}` : "⭐ 暂无评分";
  const diffText = recipe.rating_count ? `🔥 难度 ${recipe.avg_difficulty}` : "🔥 待评价";
  const countText = recipe.rating_count ? `(${recipe.rating_count}人评)` : "";
  const freshBadge = recipe.is_fresh ? `<span class="fresh-badge">新菜谱推荐</span>` : "";
  const methodIcon = METHOD_ICONS[recipe.cooking_method] || "🍽️";

  return `
    <article class="recipe-card" data-recipe-id="${recipe.id}" tabindex="0" role="button">
      <div class="card-top">
        <div class="card-emoji">${escapeHtml(recipe.emoji)}</div>
        ${freshBadge}
      </div>
      <div>
        <h3 class="card-title">${escapeHtml(recipe.title)}</h3>
        <p class="card-summary">${escapeHtml(recipe.summary || "简单快手，一人食刚好够吃。")}</p>
      </div>
      <div class="pill-row">
        <span class="pill">${escapeHtml(recipe.country_cuisine)} · ${escapeHtml(recipe.region_cuisine)}</span>
        <span class="pill pill-method">${methodIcon} ${escapeHtml(recipe.cooking_method)}</span>
        <span class="pill pill-time">⏱️ ${recipe.cook_time_minutes} 分钟</span>
      </div>
      <div class="card-scores">
        <span class="score-strong">${tasteText}</span>
        <span>${diffText}</span>
        <span>${countText}</span>
      </div>
      <div class="card-foot">
        <span class="author-mini">
          <span class="author-dot" style="background:${escapeHtml(recipe.author_color)}">${escapeHtml(recipe.author_name.slice(0, 1))}</span>
          <span>${escapeHtml(recipe.author_name)}</span>
        </span>
        <span class="card-cta">看做法 →</span>
      </div>
    </article>
  `;
}

function renderRecipeGrid() {
  renderFilters();
  els.resultsSummary.textContent = `共找到 ${state.totalCount} 道菜谱`;
  els.freshSummary.textContent = state.user
    ? `其中 ${state.freshCount} 道为近期未看新菜谱`
    : "登录后自动记录看过与上新";

  if (!state.recipes.length) {
    els.recipeGrid.innerHTML = `
      <div class="empty-state" style="grid-column:1/-1">
        <p>当前条件下暂时没有菜谱，试试切换厨具或放宽地区分类，或者自己发布一道吧！</p>
      </div>
    `;
    return;
  }

  els.recipeGrid.innerHTML = state.recipes.map(buildRecipeCardHtml).join("");
  els.recipeGrid.querySelectorAll("[data-recipe-id]").forEach((card) => {
    const open = () => openRecipeDetail(Number(card.dataset.recipeId));
    card.addEventListener("click", open);
    card.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        open();
      }
    });
  });
}

async function loadFilteredRecipes() {
  const params = new URLSearchParams();
  if (state.filters.country !== "全部") params.set("country", state.filters.country);
  if (state.filters.region !== "全部") params.set("region", state.filters.region);
  if (state.filters.method !== "全部") params.set("method", state.filters.method);
  if (state.filters.search.trim()) params.set("search", state.filters.search.trim());

  const data = await api(`/api/recipes?${params.toString()}`);
  state.recipes = data.recipes;
  state.freshCount = data.fresh_count;
  state.totalCount = data.total_count;
  renderHeaderAndHero();
  renderRecipeGrid();
}

async function refreshFeed() {
  const data = await api("/api/recipes/refresh", {
    method: "POST",
    body: JSON.stringify({
      country: state.filters.country,
      region: state.filters.region,
      method: state.filters.method,
      search: state.filters.search.trim(),
    }),
  });
  state.recipes = data.recipes;
  state.freshCount = data.fresh_count;
  state.totalCount = data.total_count;
  renderHeaderAndHero();
  renderRecipeGrid();
  showToast("已为你刷出一批新菜谱！");
}

function formatScaledAmount(ing, multiplier) {
  if (ing.amount === null || ing.amount === undefined) {
    return `${ing.amount_text}${ing.unit}`;
  }
  const raw = Number(ing.amount) * multiplier;
  const rounded = Math.round(raw * 100) / 100;
  const text = Number.isInteger(rounded) ? String(rounded) : String(rounded);
  return `${text}${ing.unit}`;
}

function renderRecipeModalBody() {
  const r = state.currentRecipe;
  if (!r) return;

  const multiplier = state.detailServings / Math.max(1, r.servings || 1);
  const methodIcon = METHOD_ICONS[r.cooking_method] || "🍽️";

  const ingredientsHtml = r.ingredients
    .map((ing, idx) => {
      const checked = state.checkedIngredients.has(idx);
      return `
        <div class="ing-check-item ${checked ? "checked" : ""}" data-ing-idx="${idx}">
          <span class="ing-left">
            <input type="checkbox" ${checked ? "checked" : ""} aria-label="勾选 ${escapeHtml(ing.name)}" />
            <span>${escapeHtml(ing.name)}</span>
          </span>
          <strong>${escapeHtml(formatScaledAmount(ing, multiplier))}</strong>
        </div>
      `;
    })
    .join("");

  const stepsHtml = r.steps
    .map((st) => {
      const timeBadge = st.duration_minutes ? `<div class="step-time">⏱️ 约 ${st.duration_minutes} 分钟</div>` : "";
      return `
        <div class="step-card">
          <div class="step-num">${st.step_number}</div>
          <div class="step-body">
            <p>${escapeHtml(st.instruction)}</p>
            ${timeBadge}
          </div>
        </div>
      `;
    })
    .join("");

  const tasteStars = [1, 2, 3, 4, 5]
    .map(
      (n) =>
        `<button type="button" class="star-btn ${state.ratingDraft.taste >= n ? "active" : ""}" data-rate-taste="${n}">★</button>`
    )
    .join("");

  const diffStars = [1, 2, 3, 4, 5]
    .map(
      (n) =>
        `<button type="button" class="star-btn ${state.ratingDraft.difficulty >= n ? "active" : ""}" data-rate-diff="${n}">★</button>`
    )
    .join("");

  const existingComment = r.my_rating ? r.my_rating.comment : "";
  const reviewsHtml = r.ratings.length
    ? r.ratings
        .map(
          (rev) => `
            <div class="review-item">
              <div class="review-top">
                <span class="author-mini">
                  <span class="author-dot" style="background:${escapeHtml(rev.avatar_color)}">${escapeHtml(rev.username.slice(0, 1))}</span>
                  <strong>${escapeHtml(rev.username)}</strong>
                </span>
                <span>⭐ 味道 ${rev.taste_score} · 🔥 难度 ${rev.difficulty_score}</span>
              </div>
              <div>${escapeHtml(rev.comment || "已打分，未留评语")}</div>
            </div>
          `
        )
        .join("")
    : `<p class="muted-text">还没有人评分，来做第一个评价的人吧！</p>`;

  els.recipeModalBody.innerHTML = `
    <div class="detail-header">
      <div class="detail-emoji">${escapeHtml(r.emoji)}</div>
      <div>
        <h2 id="modalTitle">${escapeHtml(r.title)}</h2>
        <div class="pill-row">
          <span class="pill">${escapeHtml(r.country_cuisine)} · ${escapeHtml(r.region_cuisine)}</span>
          <span class="pill pill-method">${methodIcon} ${escapeHtml(r.cooking_method)}</span>
          <span class="pill pill-time">⏱️ ${r.cook_time_minutes} 分钟</span>
          <span class="pill">作者：${escapeHtml(r.author_name)}</span>
        </div>
      </div>
    </div>
    <p class="muted-text">${escapeHtml(r.summary || "")}</p>

    <div class="detail-section">
      <div class="detail-section-head">
        <h3>🧺 所需食材及数量（可勾选备菜）</h3>
        <div class="serving-switcher" aria-label="份数换算">
          ${[1, 2, 3]
            .map(
              (s) =>
                `<button type="button" class="serving-btn ${state.detailServings === s ? "active" : ""}" data-serving="${s}">${s}人份</button>`
            )
            .join("")}
        </div>
      </div>
      <div class="ingredient-list">${ingredientsHtml}</div>
    </div>

    <div class="detail-section">
      <div class="detail-section-head">
        <h3>👩‍🍳 烹饪步骤（总计约 ${r.cook_time_minutes} 分钟 · ${escapeHtml(r.cooking_method)}）</h3>
      </div>
      <div class="step-list">${stepsHtml}</div>
    </div>

    <div class="detail-section">
      <div class="detail-section-head">
        <h3>💬 大家来评分（烹饪难度 & 味道）</h3>
        <span class="muted-text">${r.rating_count} 人已评分</span>
      </div>
      <div class="rating-summary-cards">
        <div class="rating-stat">
          <strong>${r.rating_count ? r.avg_taste : "-"} / 5</strong>
          <span>平均味道评分</span>
        </div>
        <div class="rating-stat">
          <strong>${r.rating_count ? r.avg_difficulty : "-"} / 5</strong>
          <span>平均烹饪难度（1最简单）</span>
        </div>
      </div>

      <form class="rate-form-box" id="ratingForm">
        <div class="star-row">
          <span class="star-label">味道评分</span>
          <div class="stars-picker">
            ${tasteStars}
            <span class="star-hint">${TASTE_LABELS[state.ratingDraft.taste]}</span>
          </div>
        </div>
        <div class="star-row">
          <span class="star-label">烹饪难度</span>
          <div class="stars-picker">
            ${diffStars}
            <span class="star-hint">${DIFF_LABELS[state.ratingDraft.difficulty]}</span>
          </div>
        </div>
        <input
          type="text"
          id="ratingCommentInput"
          class="rating-comment-input"
          maxlength="200"
          placeholder="写一句做完后的感受（可选，如：微波炉8分钟真香）"
          value="${escapeHtml(existingComment)}"
        />
        <button type="submit" class="btn btn-primary">${r.my_rating ? "更新我的评分" : "提交评分"}</button>
      </form>

      <div class="review-list">${reviewsHtml}</div>
    </div>
  `;

  els.recipeModalBody.querySelectorAll("[data-serving]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.detailServings = Number(btn.dataset.serving);
      renderRecipeModalBody();
    });
  });

  els.recipeModalBody.querySelectorAll("[data-ing-idx]").forEach((row) => {
    row.addEventListener("click", () => {
      const idx = Number(row.dataset.ingIdx);
      if (state.checkedIngredients.has(idx)) {
        state.checkedIngredients.delete(idx);
      } else {
        state.checkedIngredients.add(idx);
      }
      renderRecipeModalBody();
    });
  });

  els.recipeModalBody.querySelectorAll("[data-rate-taste]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.ratingDraft.taste = Number(btn.dataset.rateTaste);
      renderRecipeModalBody();
    });
  });

  els.recipeModalBody.querySelectorAll("[data-rate-diff]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.ratingDraft.difficulty = Number(btn.dataset.rateDiff);
      renderRecipeModalBody();
    });
  });

  const ratingForm = document.getElementById("ratingForm");
  ratingForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!state.user) {
      state.pendingAfterLogin = () => {
        openRecipeDetail(r.id);
      };
      openLoginModal();
      showToast("先登录一下就能提交评分啦");
      return;
    }
    const comment = document.getElementById("ratingCommentInput").value.trim();
    try {
      const res = await api(`/api/recipes/${r.id}/rate`, {
        method: "POST",
        body: JSON.stringify({
          taste_score: state.ratingDraft.taste,
          difficulty_score: state.ratingDraft.difficulty,
          comment,
        }),
      });
      state.currentRecipe = res.recipe;
      renderRecipeModalBody();
      await loadFilteredRecipes();
      showToast("评分已保存！");
    } catch (err) {
      showToast(err.message);
    }
  });
}

async function openRecipeDetail(recipeId) {
  try {
    const data = await api(`/api/recipes/${recipeId}`);
    state.currentRecipe = data.recipe;
    state.detailServings = data.recipe.servings || 1;
    state.checkedIngredients = new Set();
    state.ratingDraft = {
      taste: data.recipe.my_rating ? data.recipe.my_rating.taste_score : 5,
      difficulty: data.recipe.my_rating ? data.recipe.my_rating.difficulty_score : 2,
    };
    renderRecipeModalBody();
    els.recipeModal.classList.remove("hidden");
  } catch (err) {
    showToast(err.message);
  }
}

function closeRecipeDetail() {
  els.recipeModal.classList.add("hidden");
}

function populateSelectsFromMetadata() {
  const methods = state.metadata.cooking_methods;
  const countries = Object.keys(state.metadata.cuisines);

  els.blindMethodSelect.innerHTML =
    `<option value="全部">不限厨具（微波炉/烤箱/平底锅）</option>` +
    methods.map((m) => `<option value="${escapeHtml(m)}">${escapeHtml(m)}</option>`).join("");

  els.blindCountrySelect.innerHTML =
    `<option value="全部">不限菜系（全球风味）</option>` +
    countries.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join("");

  const prevCountry = els.pubCountry.value;
  els.pubCountry.innerHTML = countries
    .map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`)
    .join("");
  if (prevCountry && countries.includes(prevCountry)) {
    els.pubCountry.value = prevCountry;
  }
  syncPublishRegionOptions();

  els.demoUsersRow.innerHTML = state.metadata.demo_users
    .map(
      (u) =>
        `<button type="button" class="chip demo-user-chip" data-demo-user="${escapeHtml(u.username)}">${escapeHtml(u.username)}</button>`
    )
    .join("");

  els.demoUsersRow.querySelectorAll("[data-demo-user]").forEach((btn) => {
    btn.addEventListener("click", () => {
      performLogin(btn.dataset.demoUser);
    });
  });
}

function syncPublishRegionOptions() {
  const country = els.pubCountry.value;
  const regions = state.metadata.cuisines[country] || [];
  els.pubRegionSelect.innerHTML =
    regions.map((r) => `<option value="${escapeHtml(r)}">${escapeHtml(r)}</option>`).join("") +
    `<option value="__custom__">+ 自定义新地区菜系</option>`;
  toggleCustomRegionInput();
}

function toggleCustomRegionInput() {
  const isCustom = els.pubRegionSelect.value === "__custom__";
  els.pubCustomRegionWrap.classList.toggle("hidden", !isCustom);
}

function addIngredientRow(name = "", amount = "", unit = "") {
  const row = document.createElement("div");
  row.className = "ing-row";
  row.innerHTML = `
    <input type="text" class="ing-name" placeholder="食材名（如 鸡腿肉）" value="${escapeHtml(name)}" required />
    <input type="text" class="ing-amount" placeholder="数量（如 200）" value="${escapeHtml(amount)}" required />
    <input type="text" class="ing-unit" placeholder="单位（如 g/个/勺）" value="${escapeHtml(unit)}" />
    <button type="button" class="remove-row-btn" title="删除">✕</button>
  `;
  row.querySelector(".remove-row-btn").addEventListener("click", () => {
    if (els.ingredientRows.children.length <= 1) {
      showToast("至少保留一项食材");
      return;
    }
    row.remove();
  });
  els.ingredientRows.appendChild(row);
}

function refreshStepBadges() {
  Array.from(els.stepRows.children).forEach((row, idx) => {
    const badge = row.querySelector(".step-badge");
    if (badge) badge.textContent = String(idx + 1);
  });
}

function addStepRow(instruction = "", duration = "5") {
  const row = document.createElement("div");
  row.className = "step-row";
  row.innerHTML = `
    <span class="step-badge">1</span>
    <input type="text" class="step-inst" placeholder="描述这一步怎么做（如：鸡腿切块腌制5分钟）" value="${escapeHtml(instruction)}" required />
    <input type="number" class="step-min" min="0" max="180" placeholder="分钟" value="${escapeHtml(duration)}" />
    <button type="button" class="remove-row-btn" title="删除">✕</button>
  `;
  row.querySelector(".remove-row-btn").addEventListener("click", () => {
    if (els.stepRows.children.length <= 1) {
      showToast("至少保留一个步骤");
      return;
    }
    row.remove();
    refreshStepBadges();
  });
  els.stepRows.appendChild(row);
  refreshStepBadges();
}

function resetPublishFormDefaults() {
  els.publishForm.reset();
  els.ingredientRows.innerHTML = "";
  els.stepRows.innerHTML = "";
  addIngredientRow("", "", "");
  addIngredientRow("", "", "");
  addStepRow("", "3");
  addStepRow("", "5");
  syncPublishRegionOptions();
}

async function drawRandomRecipe(country, method, targetMode = "modal") {
  const params = new URLSearchParams();
  if (country && country !== "全部") params.set("country", country);
  if (method && method !== "全部") params.set("method", method);

  try {
    const data = await api(`/api/recipes/random?${params.toString()}`);
    const recipe = data.recipe;
    if (targetMode === "blindbox") {
      els.blindboxResult.classList.remove("hidden");
      els.blindboxResult.innerHTML = `
        <div style="margin-bottom:10px; font-weight:700; color:var(--green)">🎉 今日为你抽中：</div>
        ${buildRecipeCardHtml(recipe)}
      `;
      els.blindboxResult.querySelector("[data-recipe-id]").addEventListener("click", () => {
        openRecipeDetail(recipe.id);
      });
    } else {
      openRecipeDetail(recipe.id);
    }
  } catch (err) {
    showToast(err.message);
  }
}

function openLoginModal() {
  els.loginModal.classList.remove("hidden");
  setTimeout(() => els.loginUsernameInput.focus(), 40);
}

function closeLoginModal() {
  els.loginModal.classList.add("hidden");
}

async function performLogin(username) {
  try {
    const data = await api("/api/login", {
      method: "POST",
      body: JSON.stringify({ username }),
    });
    state.user = data.user;
    state.metadata = data.metadata;
    state.recipes = data.feed.recipes;
    state.freshCount = data.feed.fresh_count;
    state.totalCount = data.feed.total_count;
    state.filters = { country: "全部", region: "全部", method: "全部", search: "" };
    els.searchInput.value = "";

    closeLoginModal();
    populateSelectsFromMetadata();
    renderHeaderAndHero();
    renderRecipeGrid();
    if (state.activeView === "mine") {
      renderMineView();
    }

    showToast(`欢迎 ${state.user.username}（第 ${state.user.login_count} 次登录），已为你刷新菜谱！`);
    if (state.pendingAfterLogin) {
      const fn = state.pendingAfterLogin;
      state.pendingAfterLogin = null;
      fn();
    }
  } catch (err) {
    showToast(err.message);
  }
}

async function performLogout() {
  await api("/api/logout", { method: "POST" });
  state.user = null;
  await loadFilteredRecipes();
  if (state.activeView === "mine") {
    renderMineView();
  }
  showToast("已退出当前账号");
}

async function renderMineView() {
  if (!state.user) {
    els.mineCard.innerHTML = `
      <div>
        <h2>还没有登录哦</h2>
        <p class="muted-text">登录后每次都会为你刷出新菜谱，也能管理自己发布的菜谱。</p>
      </div>
      <button type="button" class="btn btn-primary" id="mineLoginBtn">立即登录 / 注册</button>
    `;
    document.getElementById("mineLoginBtn").addEventListener("click", openLoginModal);
    els.myRecipesGrid.innerHTML = `<div class="empty-state" style="grid-column:1/-1">登录后可查看你发布过的菜谱</div>`;
    return;
  }

  els.mineCard.innerHTML = `
    <div class="mine-profile">
      <div class="mine-avatar" style="background:${escapeHtml(state.user.avatar_color)}">${escapeHtml(state.user.username.slice(0, 1))}</div>
      <div>
        <h2 style="margin:0 0 4px">${escapeHtml(state.user.username)}</h2>
        <p class="muted-text">已累计登录 ${state.user.login_count} 次 · 每次登录都会优先推荐你没看过的新菜谱</p>
      </div>
    </div>
    <div class="hero-actions">
      <button type="button" class="btn btn-secondary" id="mineSwitchBtn">切换账号再刷一批</button>
      <button type="button" class="btn btn-ghost" id="mineLogoutBtn">退出登录</button>
    </div>
  `;
  document.getElementById("mineSwitchBtn").addEventListener("click", openLoginModal);
  document.getElementById("mineLogoutBtn").addEventListener("click", performLogout);

  const data = await api("/api/recipes?mine=1");
  if (!data.recipes.length) {
    els.myRecipesGrid.innerHTML = `
      <div class="empty-state" style="grid-column:1/-1">
        <p>你还没有发布过菜谱，去把拿手好菜分享出来吧！</p>
        <button type="button" class="btn btn-primary" id="goPublishFromMineBtn">去发布第一道菜谱</button>
      </div>
    `;
    document.getElementById("goPublishFromMineBtn").addEventListener("click", () => setView("publish"));
    return;
  }

  els.myRecipesGrid.innerHTML = data.recipes.map(buildRecipeCardHtml).join("");
  els.myRecipesGrid.querySelectorAll("[data-recipe-id]").forEach((card) => {
    card.addEventListener("click", () => openRecipeDetail(Number(card.dataset.recipeId)));
  });
}

function bindEvents() {
  document.querySelectorAll("[data-view]").forEach((btn) => {
    btn.addEventListener("click", () => setView(btn.dataset.view));
  });
  els.brandBtn.addEventListener("click", () => setView("discover"));
  els.authTriggerBtn.addEventListener("click", openLoginModal);

  els.refreshFeedBtn.addEventListener("click", refreshFeed);
  els.quickRandomBtn.addEventListener("click", () => {
    drawRandomRecipe(state.filters.country, state.filters.method, "modal");
  });

  let searchTimer = null;
  els.searchInput.addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      state.filters.search = els.searchInput.value;
      loadFilteredRecipes();
    }, 220);
  });

  els.resetFilterBtn.addEventListener("click", () => {
    state.filters = { country: "全部", region: "全部", method: "全部", search: "" };
    els.searchInput.value = "";
    loadFilteredRecipes();
  });

  els.drawBlindboxBtn.addEventListener("click", () => {
    drawRandomRecipe(els.blindCountrySelect.value, els.blindMethodSelect.value, "blindbox");
  });

  els.emojiPicker.querySelectorAll(".emoji-opt").forEach((btn) => {
    btn.addEventListener("click", () => {
      els.emojiPicker.querySelectorAll(".emoji-opt").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
    });
  });

  els.pubCountry.addEventListener("change", syncPublishRegionOptions);
  els.pubRegionSelect.addEventListener("change", toggleCustomRegionInput);
  els.addIngredientBtn.addEventListener("click", () => addIngredientRow());
  els.addStepBtn.addEventListener("click", () => addStepRow("", "3"));

  els.publishForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!state.user) {
      openLoginModal();
      showToast("请先登录后再发布菜谱");
      return;
    }

    const title = document.getElementById("pubTitle").value.trim();
    const country = els.pubCountry.value;
    const region =
      els.pubRegionSelect.value === "__custom__"
        ? els.pubCustomRegion.value.trim()
        : els.pubRegionSelect.value;
    const method = document.querySelector('input[name="pubMethod"]:checked').value;
    const cookTime = Number(document.getElementById("pubCookTime").value);
    const servings = Number(document.getElementById("pubServings").value);
    const summary = document.getElementById("pubSummary").value.trim();
    const activeEmojiBtn = els.emojiPicker.querySelector(".emoji-opt.active");
    const emoji = activeEmojiBtn ? activeEmojiBtn.dataset.emoji : "🍽️";

    const ingredients = Array.from(els.ingredientRows.children)
      .map((row) => ({
        name: row.querySelector(".ing-name").value.trim(),
        amount: row.querySelector(".ing-amount").value.trim(),
        unit: row.querySelector(".ing-unit").value.trim(),
      }))
      .filter((i) => i.name);

    const steps = Array.from(els.stepRows.children)
      .map((row) => ({
        instruction: row.querySelector(".step-inst").value.trim(),
        duration_minutes: Number(row.querySelector(".step-min").value || 0),
      }))
      .filter((s) => s.instruction);

    try {
      const data = await api("/api/recipes", {
        method: "POST",
        body: JSON.stringify({
          title,
          country_cuisine: country,
          region_cuisine: region,
          cooking_method: method,
          cook_time_minutes: cookTime,
          servings,
          summary,
          emoji,
          ingredients,
          steps,
        }),
      });
      state.metadata = data.metadata;
      populateSelectsFromMetadata();
      resetPublishFormDefaults();
      await loadFilteredRecipes();
      setView("discover");
      openRecipeDetail(data.recipe.id);
      showToast("菜谱发布成功！");
    } catch (err) {
      showToast(err.message);
    }
  });

  els.closeRecipeModal.addEventListener("click", closeRecipeDetail);
  els.recipeModal.addEventListener("click", (e) => {
    if (e.target === els.recipeModal) closeRecipeDetail();
  });

  els.closeLoginModal.addEventListener("click", closeLoginModal);
  els.loginModal.addEventListener("click", (e) => {
    if (e.target === els.loginModal) closeLoginModal();
  });

  els.loginForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const username = els.loginUsernameInput.value.trim();
    if (!username) {
      showToast("请输入你的昵称");
      return;
    }
    performLogin(username);
  });
}

async function init() {
  bindEvents();
  try {
    const data = await api("/api/bootstrap");
    state.user = data.user;
    state.metadata = data.metadata;
    state.recipes = data.feed.recipes;
    state.freshCount = data.feed.fresh_count;
    state.totalCount = data.feed.total_count;

    populateSelectsFromMetadata();
    resetPublishFormDefaults();
    renderHeaderAndHero();
    renderRecipeGrid();
  } catch (err) {
    showToast("加载失败：" + err.message);
  }
}

init();
