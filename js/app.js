/* 料理人之路 — 單頁應用（無框架）
 * 資料：data/recipes.json、data/config.json
 * 所有成就都由資料即時計算，不另外存檔。
 * 網址加上 ?demo 會產生假資料，方便預覽成就系統。
 */
(() => {
  'use strict';

  const DAY = 86400000;
  const MASTERY = [1, 2, 3]; // 每完成一次加一顆星，最多 3 顆
  const SEASONS = [
    { key: '春', icon: '🌸', months: [3, 4, 5] },
    { key: '夏', icon: '🍉', months: [6, 7, 8] },
    { key: '秋', icon: '🍁', months: [9, 10, 11] },
    { key: '冬', icon: '❄️', months: [12, 1, 2] },
  ];
  const TECHNIQUES = [
    { key: '煎', icon: '🍳' }, { key: '炒', icon: '🥢' }, { key: '煮', icon: '🍲' },
    { key: '燉', icon: '🫕' }, { key: '烤', icon: '🔥' }, { key: '蒸', icon: '♨️' },
    { key: '炸', icon: '🍤' }, { key: '拌', icon: '🥗' }, { key: '滷', icon: '🥘' },
    { key: '烘焙', icon: '🥐' },
  ];
  const SKILL_LV = [{ at: 1, name: '入門' }, { at: 3, name: '熟練' }, { at: 6, name: '精通' }];
  const DIFF = { 1: '簡單', 2: '中等', 3: '挑戰' };

  const app = document.getElementById('app');
  const isDemo = new URLSearchParams(location.search).has('demo');
  let recipes = [];
  let config = {};
  let S = null; // computed stats
  const ui = { q: '', status: 'all', category: '', difficulty: '', page: 1 };
  const PAGE_SIZE = 20;

  /* ---------- utils ---------- */
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const parseDate = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const today = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); };
  const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  const daysBetween = (a, b) => Math.round((b - a) / DAY);
  const isoDate = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const fmt = (d) => `${d.getMonth() + 1}/${d.getDate()}`;
  const fmtFull = (s) => { const d = parseDate(s); return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`; };
  const seasonOf = (d) => SEASONS.find((s) => s.months.includes(d.getMonth() + 1));
  const pct = (v, goal) => Math.max(0, Math.min(100, (v / goal) * 100));
  const starsFor = (n) => (n >= MASTERY[2] ? 3 : n >= MASTERY[1] ? 2 : n >= MASTERY[0] ? 1 : 0);
  const starsHtml = (n) => `<span class="stars" aria-label="熟練度 ${n} 星">${'★'.repeat(n)}<span class="off">${'★'.repeat(3 - n)}</span></span>`;
  const thumb = (r) => {
    const last = r.completions[r.completions.length - 1];
    if (last && last.photo) return last.photo;
    if (r.video && r.video.youtubeId) return ytThumb(r.video.youtubeId);
    return '';
  };
  // YouTube 縮圖：hq720 是 16:9、沒有上下黑邊。少數影片沒有 hq720，YouTube 會回 120×90 的灰色佔位圖（不會觸發 onerror），
  // 所以載入後寬度太小也要改用同為 16:9 的 mqdefault
  const ytThumb = (id) => `https://i.ytimg.com/vi/${id}/hq720.jpg`;
  const THUMB_FALLBACK = `onload="if(this.naturalWidth<200&&this.src.includes('/hq720.jpg'))this.src=this.src.replace('/hq720.jpg','/mqdefault.jpg')" onerror="this.onerror=null;this.src=this.src.replace('/hq720.jpg','/mqdefault.jpg')"`;
  // 本週計劃與購物清單：存在這台裝置的瀏覽器（localStorage），讀寫失敗時不影響其他功能
  const local = {
    get(k, fb) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : fb; } catch { return fb; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 私密模式等情況 */ } },
  };
  const PLAN_KEY = 'plan:v1';
  const NEED_KEY = 'need:v1'; // 購物清單：勾選 = 這次要買（家裡沒有）
  const getPlan = () => local.get(PLAN_KEY, []).filter((p) => recipes.some((r) => r.id === p.id));
  const inPlan = (id) => getPlan().some((p) => p.id === id);
  const togglePlan = (id) => {
    const plan = getPlan();
    local.set(PLAN_KEY, inPlan(id) ? plan.filter((p) => p.id !== id) : [...plan, { id, addedAt: isoDate(today()) }]);
  };
  const canPlan = (r) => !r.freestyle && r.ingredients.length > 0;
  const planBtn = (r, full) => {
    if (!canPlan(r)) return '';
    const on = inPlan(r.id);
    return full
      ? `<button class="btn${on ? ' ghost' : ''} plan-btn" data-plan="${esc(r.id)}">${on ? '✓ 已在計劃中' : '＋ 加入計劃'}</button>`
      : `<button class="rcard-plan${on ? ' on' : ''}" data-plan="${esc(r.id)}" aria-label="${on ? '從計劃移除' : '加入計劃'}" title="${on ? '從計劃移除' : '加入計劃'}">${on ? '✓' : '＋'}</button>`;
  };
  const allIngredients = (r) => r.ingredients.flatMap((g) => g.items);
  // 同一道菜的不同做法：食譜填相同的 dish 就會歸成一組；熟練度與圖鑑以整道菜計算
  const dishKey = (r) => r.dish || r.id;
  const dishName = (r) => r.dish || r.name;
  const versionName = (r) => r.version || (r.video && r.video.channel) || r.name;
  const lastDate = (r) => r.completions.length ? r.completions[r.completions.length - 1].date : '';
  // 版本排序：做過最多次的在前，其次是先加入的
  const dishVersions = (r) => recipes.filter((x) => dishKey(x) === dishKey(r))
    .sort((a, b) => b.completions.length - a.completions.length || String(a.addedAt).localeCompare(String(b.addedAt)));
  const dishCount = (r) => dishVersions(r).reduce((n, x) => n + x.completions.length, 0);
  const dishGroups = () => {
    const m = new Map();
    recipes.forEach((r) => { if (!m.has(dishKey(r))) m.set(dishKey(r), dishVersions(r)); });
    return [...m.values()];
  };

  /* ---------- stats ---------- */
  function compute() {
    const t = today();
    const comps = recipes
      .flatMap((r) => r.completions.map((c) => ({ ...c, recipe: r, d: parseDate(c.date) })))
      .sort((a, b) => a.d - b.d);
    const total = comps.length;
    const distinct = new Set(recipes.filter((r) => r.completions.length).map(dishKey)).size;

    // 稱號
    const titles = config.titles;
    let titleIdx = 0;
    titles.forEach((ti, i) => { if (total >= ti.at) titleIdx = i; });

    // 雙週節奏
    const start = parseDate(config.startDate);
    const pd = config.periodDays;
    const idxOf = (d) => Math.floor(daysBetween(start, d) / pd);
    const cur = idxOf(t);
    const covered = new Set(comps.map((c) => idxOf(c.d)).filter((i) => i >= 0));
    const periods = [];
    const vacUsed = {};
    const lastIdx = Math.max(cur, idxOf(new Date(t.getFullYear(), 11, 31)));
    for (let i = 0; i <= lastIdx; i++) {
      const s = addDays(start, i * pd);
      const e = addDays(s, pd - 1);
      const yr = s.getFullYear();
      let status;
      if (i > cur) status = 'future';
      else if (covered.has(i)) status = 'done';
      else if (i === cur) status = 'current';
      else if ((vacUsed[yr] || 0) < config.vacationPerYear) { vacUsed[yr] = (vacUsed[yr] || 0) + 1; status = 'vacation'; }
      else status = 'missed';
      periods.push({ i, s, e, yr, status, isCur: i === cur });
    }
    const alive = (p) => p.status === 'done' || p.status === 'vacation';
    let streak = 0;
    if (cur >= 0) {
      let j = periods[cur].status === 'done' ? cur : cur - 1;
      while (j >= 0 && alive(periods[j])) { if (periods[j].status === 'done') streak++; j--; }
    }
    let best = 0, run = 0;
    periods.filter((p) => p.i <= cur).forEach((p) => {
      if (p.status === 'done') { run++; best = Math.max(best, run); }
      else if (p.status !== 'vacation' && p.status !== 'current') run = 0;
    });
    const curPeriod = cur >= 0 ? periods[cur] : null;
    const vacLeft = config.vacationPerYear - (vacUsed[t.getFullYear()] || 0);

    // 每年全勤
    const years = [...new Set(periods.filter((p) => p.i <= cur).map((p) => p.yr))];
    const attendance = years.map((y) => {
      const ps = periods.filter((p) => p.yr === y && p.i <= cur);
      const broken = ps.some((p) => p.status === 'missed');
      return { year: y, broken, finished: t.getFullYear() > y, earned: t.getFullYear() > y && !broken };
    });

    // 四季
    const seasonsByYear = {};
    comps.forEach((c) => {
      const s = seasonOf(c.d);
      if ((c.recipe.seasons || []).includes(s.key)) {
        const y = c.d.getFullYear();
        (seasonsByYear[y] = seasonsByYear[y] || new Set()).add(s.key);
      }
    });
    const seasonsFull = Object.entries(seasonsByYear).filter(([, v]) => v.size === 4).map(([y]) => +y);

    // 獎勵
    const claims = config.claims || {};
    const rewards = [];
    config.rewards.forEach((rw) => {
      if (rw.type === 'count') {
        rewards.push({ ...rw, key: rw.id, earned: total >= rw.at, progress: Math.min(total, rw.at), goal: rw.at, claim: claims[rw.id] });
      } else if (rw.type === 'attendance') {
        attendance.filter((a) => a.earned).forEach((a) => rewards.push({ ...rw, key: `${rw.id}-${a.year}`, year: a.year, earned: true, claim: claims[`${rw.id}-${a.year}`] }));
      } else if (rw.type === 'seasons') {
        seasonsFull.forEach((y) => rewards.push({ ...rw, key: `${rw.id}-${y}`, year: y, earned: true, claim: claims[`${rw.id}-${y}`] }));
      }
    });
    const countRewards = rewards.filter((r) => r.type === 'count');
    const nextReward = countRewards.find((r) => !r.earned);
    const prevAt = [...countRewards].reverse().find((r) => r.earned)?.at || 0;
    const pendingRewards = rewards.filter((r) => r.earned && !r.claim);

    // 技法
    const techCount = {};
    comps.forEach((c) => (c.recipe.techniques || []).forEach((k) => { techCount[k] = (techCount[k] || 0) + 1; }));
    const techLit = TECHNIQUES.filter((x) => techCount[x.key]).length;
    const techMaster = TECHNIQUES.some((x) => (techCount[x.key] || 0) >= SKILL_LV[2].at);

    // 食材圖鑑
    const ingMap = {};
    comps.forEach((c) => allIngredients(c.recipe).forEach((it) => { ingMap[it.name] = (ingMap[it.name] || 0) + 1; }));

    const star3 = dishGroups().filter((vs) => vs.reduce((n, x) => n + x.completions.length, 0) >= MASTERY[2]).length;
    const cats = new Set(comps.map((c) => c.recipe.category)).size;
    const hard = comps.some((c) => c.recipe.difficulty >= 3) ? 1 : 0;
    const improves = comps.filter((c) => c.improve).length;
    const variations = comps.filter((c) => c.variation).length;
    const ingN = Object.keys(ingMap).length;

    const badges = [
      { icon: '👣', name: '第一步', desc: '完成第一道料理', v: total, g: 1 },
      { icon: '📗', name: '圖鑑 10', desc: '完成 10 道不同料理', v: distinct, g: 10 },
      { icon: '📘', name: '圖鑑 25', desc: '完成 25 道不同料理', v: distinct, g: 25 },
      { icon: '📙', name: '圖鑑 50', desc: '完成 50 道不同料理', v: distinct, g: 50 },
      { icon: '📚', name: '圖鑑 100', desc: '完成 100 道不同料理', v: distinct, g: 100 },
      { icon: '⭐', name: '拿手菜', desc: '一道菜達到 ★★★（做 3 次）', v: star3, g: 1 },
      { icon: '🌟', name: '招牌三寶', desc: '三道菜達到 ★★★', v: star3, g: 3 },
      { icon: '🧭', name: '技法探索', desc: '點亮 5 種烹調技法', v: techLit, g: 5 },
      { icon: '🗺️', name: '全技法', desc: `點亮全部 ${TECHNIQUES.length} 種技法`, v: techLit, g: TECHNIQUES.length },
      { icon: '🥋', name: '技法精通', desc: '任一技法使用 6 次', v: techMaster ? 1 : 0, g: 1 },
      { icon: '🧗', name: '挑戰者', desc: '完成一道「挑戰」難度料理', v: hard, g: 1 },
      { icon: '🌏', name: '跨界料理人', desc: '完成 5 種不同分類', v: cats, g: 5 },
      { icon: '🔁', name: '三個月節奏', desc: '連續 6 期（約 3 個月）', v: best, g: 6 },
      { icon: '📅', name: '半年節奏', desc: '連續 13 期（約半年）', v: best, g: 13 },
      { icon: '🗓️', name: '一年節奏', desc: '連續 26 期（約一年）', v: best, g: 26 },
      { icon: '🏛️', name: '兩年節奏', desc: '連續 52 期（約兩年）', v: best, g: 52 },
      { icon: '🍀', name: '四季制霸', desc: '同一年集滿四季徽章', v: seasonsFull.length ? 4 : Math.max(0, ...Object.values(seasonsByYear).map((s) => s.size)), g: 4 },
      { icon: '🧺', name: '食材 30', desc: '食材圖鑑收集 30 種', v: ingN, g: 30 },
      { icon: '🛒', name: '食材 60', desc: '食材圖鑑收集 60 種', v: ingN, g: 60 },
      { icon: '🏪', name: '食材 100', desc: '食材圖鑑收集 100 種', v: ingN, g: 100 },
      { icon: '📝', name: '反思者', desc: '寫下 5 次「下次想改進」', v: improves, g: 5 },
      { icon: '🎨', name: '我的版本', desc: '做出一次自己的改良版', v: variations, g: 1 },
    ].map((b) => ({ ...b, on: b.v >= b.g }));

    return {
      comps, total, distinct, titleIdx, periods, cur, curPeriod, streak, best, vacLeft,
      attendance, seasonsByYear, rewards, countRewards, nextReward, prevAt, pendingRewards,
      techCount, ingMap, badges, t,
    };
  }

  /* ---------- views ---------- */
  function viewHome() {
    const s = S;
    const title = config.titles[s.titleIdx];
    const nextTitle = config.titles[s.titleIdx + 1];
    const nr = s.nextReward;
    const nrPct = nr ? pct(s.total - s.prevAt, nr.at - s.prevAt) : 100;
    const cats = [...new Set(recipes.map((r) => r.category))].sort();
    const STATUS = [['all', '全部'], ['todo', '未完成'], ['done', '已完成']];

    return `
      ${demoBanner()}
      <section class="bento">
        <div class="card hero">
          <div>
            <div class="hero-title">${title.icon} ${esc(title.name)}</div>
            <div class="hero-count"><span class="num">${s.total}</span> 次完成 · <span class="num">${s.distinct}</span> 道不同料理${nextTitle ? ` · 再 ${nextTitle.at - s.total} 次晉升「${esc(nextTitle.name)}」` : ''}</div>
          </div>
          <div class="hero-next">
            ${nr ? `
              <div class="hero-next-row"><span>${nr.icon} ${esc(nr.title)}</span><small>還差 <span class="num">${nr.at - s.total}</span> 道</small></div>
              <div class="bar"><span style="width:${nrPct}%"></span></div>` : '<div class="hero-next-row"><span>🏆 所有里程碑都達成了！</span></div>'}
          </div>
        </div>
        <div class="card stat-card">
          <div class="eyebrow">料理圖鑑</div>
          <div>
            <div class="big num">${s.distinct} / ${dishGroups().length}</div>
            <div class="bar"><span style="width:${pct(s.distinct, dishGroups().length || 1)}%"></span></div>
            <div class="sub">食材圖鑑 ${Object.keys(s.ingMap).length} 種</div>
          </div>
        </div>
        <div class="card stat-card">
          <div class="eyebrow">連續節奏</div>
          <div>
            <div class="big num">${s.streak} 期</div>
            <div class="sub">最佳 ${s.best} 期 · 今年休假券剩 ${Math.max(0, s.vacLeft)} 張</div>
          </div>
        </div>
      </section>

      <section class="section">
        <h2 class="h2">食譜</h2>
        <div class="toolbar">
          <label class="search"><span aria-hidden="true">🔍</span>
            <input id="q" type="search" placeholder="搜尋料理名稱或食材，例如：雞蛋" value="${esc(ui.q)}" autocomplete="off">
          </label>
          <div class="seg" role="group" aria-label="完成狀態">
            ${STATUS.map(([k, l]) => `<button data-status="${k}" class="${ui.status === k ? 'on' : ''}">${l}</button>`).join('')}
          </div>
          <select class="select status-select" id="status" aria-label="完成狀態">
            ${STATUS.map(([k, l]) => `<option value="${k}" ${ui.status === k ? 'selected' : ''}>${k === 'all' ? '所有進度' : l}</option>`).join('')}
          </select>
          <select class="select" id="cat" aria-label="分類">
            <option value="">所有分類</option>
            ${cats.map((c) => `<option ${ui.category === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}
          </select>
          <select class="select" id="diff" aria-label="難度">
            <option value="">所有難度</option>
            ${Object.entries(DIFF).map(([k, v]) => `<option value="${k}" ${ui.difficulty === k ? 'selected' : ''}>${v}</option>`).join('')}
          </select>
        </div>
        <div id="list"></div>
      </section>`;
  }

  function renderList() {
    const el = document.getElementById('list');
    if (!el) return;
    const q = ui.q.trim().toLowerCase();
    // 一道菜一張卡片：只要其中一個做法符合條件就顯示
    const match = (r) => {
      if (ui.category && r.category !== ui.category) return false;
      if (ui.difficulty && String(r.difficulty) !== ui.difficulty) return false;
      if (!q) return true;
      const hay = [r.name, r.dish, r.version, r.category, ...(r.techniques || []), ...allIngredients(r).map((i) => i.name)].join(' ').toLowerCase();
      return q.split(/\s+/).every((w) => hay.includes(w));
    };
    const list = dishGroups().filter((vs) => {
      const done = vs.some((x) => x.completions.length);
      if (ui.status === 'done' && !done) return false;
      if (ui.status === 'todo' && done) return false;
      return vs.some(match);
    });
    // 未完成的排前面（想做清單），同狀態依加入時間新到舊
    const done = (vs) => vs.some((x) => x.completions.length);
    const added = (vs) => vs.map((x) => String(x.addedAt)).sort().pop();
    list.sort((a, b) => done(a) - done(b) || added(b).localeCompare(added(a)));
    const pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
    ui.page = Math.min(Math.max(1, ui.page), pages);
    const shown = list.slice((ui.page - 1) * PAGE_SIZE, ui.page * PAGE_SIZE);
    el.innerHTML = `
      <div class="result-count">共 ${list.length} 道${pages > 1 ? ` · 第 ${ui.page} / ${pages} 頁` : ''}</div>
      ${list.length ? `<div class="grid">${shown.map((vs) => cardHtml(vs)).join('')}</div>` : '<div class="empty">找不到符合的料理 🥲<br>換個關鍵字試試</div>'}
      ${pagerHtml(ui.page, pages)}`;
    el.querySelectorAll('[data-page]').forEach((b) => {
      b.onclick = () => {
        ui.page = +b.dataset.page;
        renderList();
        const top = document.querySelector('.toolbar').getBoundingClientRect().top + window.scrollY - 80;
        window.scrollTo({ top, behavior: 'smooth' });
      };
    });
  }

  // 頁碼：頁數多時只顯示第一頁、最後一頁和目前頁的前後一頁，其餘用 … 代替
  function pagerHtml(cur, pages) {
    if (pages <= 1) return '';
    const nums = [...new Set([1, cur - 1, cur, cur + 1, pages])].filter((n) => n >= 1 && n <= pages).sort((a, b) => a - b);
    const items = [];
    nums.forEach((n, i) => {
      if (i && n - nums[i - 1] > 1) items.push('<span class="pager-gap">…</span>');
      items.push(`<button class="pager-btn${n === cur ? ' on' : ''}" data-page="${n}" ${n === cur ? 'aria-current="page"' : ''}>${n}</button>`);
    });
    return `
      <nav class="pager" aria-label="分頁">
        <button class="pager-btn" data-page="${cur - 1}" ${cur === 1 ? 'disabled' : ''} aria-label="上一頁">‹</button>
        ${items.join('')}
        <button class="pager-btn" data-page="${cur + 1}" ${cur === pages ? 'disabled' : ''} aria-label="下一頁">›</button>
      </nav>`;
  }

  // only：只顯示指定的做法（計劃頁用），星星仍以整道菜計算
  function cardHtml(vs, only) {
    // 多個做法時，卡片連到最近做過的那個（沒做過就是第一個）
    const r = only || [...vs].sort((a, b) => lastDate(b).localeCompare(lastDate(a)))[0];
    const n = vs.reduce((m, x) => m + x.completions.length, 0);
    const multi = !only && vs.length > 1;
    const img = thumb(r);
    const words = ui.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const matched = words.length ? [...new Set(vs.flatMap(allIngredients).map((i) => i.name).filter((nm) => words.some((w) => nm.toLowerCase().includes(w))))] : [];
    return `
      <a class="rcard${n ? '' : ' locked'}" href="#/r/${encodeURIComponent(r.id)}">
        <div class="rcard-img">
          ${img ? `<img src="${esc(img)}" alt="" loading="lazy" ${THUMB_FALLBACK}>` : `<span class="emoji">${r.emoji || '🍽️'}</span>`}
          <div class="rcard-tags">
            <span class="chip">${esc(r.category)}</span>
            ${r.freestyle ? '<span class="chip">自由料理</span>' : ''}
            ${multi ? `<span class="chip">${vs.length} 種做法</span>` : ''}
          </div>
          ${multi ? '' : planBtn(r)}
        </div>
        <div class="rcard-body">
          <div class="rcard-title">${esc(only ? r.name : dishName(r))}</div>
          ${matched.length ? `<div class="rcard-match">${matched.slice(0, 3).map((m) => `<span class="chip blue">${esc(m)}</span>`).join('')}</div>` : ''}
          <div class="rcard-meta">
            ${starsHtml(starsFor(n))}
            ${DIFF[r.difficulty] ? `<span class="chip">${DIFF[r.difficulty]}</span>` : ''}
          </div>
        </div>
      </a>`;
  }

  function viewRecipe(id) {
    const r = recipes.find((x) => x.id === id);
    if (!r) return `<a class="back" href="#/">← 返回</a><div class="empty">找不到這道料理</div>`;
    const vs = dishVersions(r);
    const multi = vs.length > 1;
    const n = dishCount(r);
    const last = r.completions[r.completions.length - 1];
    // 完成紀錄合併整道菜的所有做法，新的在前
    const hist = vs.flatMap((x) => x.completions.map((c) => ({ ...c, v: x }))).sort((a, b) => b.date.localeCompare(a.date));
    const yt = r.video && r.video.youtubeId;

    return `
      <div class="detail-top">
        <a class="back" href="#/">← 返回食譜</a>
        ${multi ? `<nav class="versions" aria-label="做法">${vs.map((x) => `<a href="#/r/${encodeURIComponent(x.id)}"${x === r ? ' class="on" aria-current="page"' : ''}>${esc(versionName(x))}${x.completions.length ? ` <small>×${x.completions.length}</small>` : ''}</a>`).join('')}</nav>` : ''}
      </div>
      <div class="detail-head">
        <div>
          ${yt ? `<div class="video" id="video">
              <img src="${ytThumb(esc(yt))}" alt="" ${THUMB_FALLBACK}>
              <button class="play" id="play" aria-label="播放影片"><span>▶</span></button>
            </div>` : thumb(r) ? `<div class="video"><img src="${esc(thumb(r))}" alt="${esc(r.name)}" ${THUMB_FALLBACK}></div>`
              : `<div class="video placeholder"><span class="emoji">${r.emoji || '🍽️'}</span></div>`}
        </div>
        <div>
          <div class="eyebrow">${esc(r.category)}</div>
          <h1 class="h1">${esc(dishName(r))}</h1>
          <div class="meta-row">
            <div class="meta-chips">
              ${r.freestyle ? '<span class="chip ok">自由料理</span>' : ''}
              ${DIFF[r.difficulty] ? `<span class="chip">${DIFF[r.difficulty]}</span>` : ''}
              ${r.servings ? `<span class="chip">${esc(r.servings)}</span>` : ''}
              ${r.cost ? `<span class="chip">${esc(r.cost)}</span>` : ''}
              ${(r.techniques || []).map((x) => `<span class="chip blue">${esc(x)}</span>`).join('')}
              ${(r.seasons || []).map((x) => `<span class="chip">${esc(x)}季</span>`).join('')}
            </div>
            <div class="mastery" title="完成 ${n} 次">熟練度 ${starsHtml(starsFor(n))}</div>
          </div>
          ${canPlan(r) ? `<div class="plan-row">${planBtn(r, true)}</div>` : ''}
          ${last && last.improve ? `<div class="improve-note">📝 <b>上次想改進：</b>${esc(last.improve)}</div>` : ''}
          ${r.video ? `<div class="source">來源：<a href="${esc(r.video.url)}" target="_blank" rel="noopener">${esc(r.video.channel)} ↗</a></div>` : ''}
        </div>
      </div>

      ${detailBody(r)}

      <section class="section">
        <h2 class="h2">完成紀錄</h2>
        ${n ? `<div class="history">${hist.map((c) => `
          <div class="hist">
            ${c.photo ? `<button class="hist-photo" data-zoom="${esc(c.photo)}" aria-label="放大照片：${esc(c.v.name)} ${esc(c.date)}"><img src="${esc(c.photo)}" alt="${esc(c.v.name)} ${esc(c.date)}" loading="lazy"></button>` : ''}
            <div class="hist-body">
              <div class="date"><span>${fmtFull(c.date)}</span>${c.rating ? `<span class="stars">${'★'.repeat(c.rating)}</span>` : ''}</div>
              ${multi ? `<div class="hist-ver">${esc(versionName(c.v))}</div>` : ''}
              ${c.note ? `<p>${esc(c.note)}</p>` : ''}
              ${c.variation ? `<p>🎨 ${esc(c.variation)}</p>` : ''}
              ${c.improve ? `<p>📝 下次：${esc(c.improve)}</p>` : ''}
            </div>
          </div>`).join('')}</div>`
        : '<div class="empty">還沒做過這道菜<br>完成後把照片交給 Claude，就會解鎖圖鑑 ✨</div>'}
      </section>`;
  }

  function detailBody(r) {
    const ingCard = r.ingredients.length ? `
        <div class="card">
          <h2 class="h2">食材</h2>
          ${r.ingredients.map((g) => `
            <div class="ing-group">
              ${g.group ? `<h4>${esc(g.group)}</h4>` : ''}
              ${g.items.map((it) => `
                <div class="ing">
                  <span class="name">${esc(it.name)}${it.note ? `<small>${esc(it.note)}</small>` : ''}</span>
                  <span class="amt">${esc(it.amount || '')}</span>
                </div>`).join('')}
            </div>`).join('')}
        </div>` : '';
    const stepsCard = r.steps.length ? `
          <div class="card">
            <h2 class="h2">步驟</h2>
            <ol class="steps">${r.steps.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>
          </div>` : '';
    const storyCard = r.freestyle ? `
          <div class="card">
            <h2 class="h2">自由發揮的料理</h2>
            <p class="muted" style="margin:0">${r.description ? esc(r.description) : '沒有照著食譜，憑感覺做出來的一道菜。'}</p>
          </div>` : '';
    const tipsCard = r.tips.length ? `<div class="card tips-card"><h2 class="h2">小技巧</h2><ul class="tips">${r.tips.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : '';
    const right = [storyCard, stepsCard, tipsCard].filter(Boolean).join('');
    if (!ingCard && !right) return '';
    return `
      <div class="detail-body${ingCard && right ? '' : ' single'}">
        ${ingCard}
        ${right ? `<div class="stack">${right}</div>` : ''}
      </div>`;
  }

  function bindRecipe(id) {
    const play = document.getElementById('play');
    const r = recipes.find((x) => x.id === id);
    if (play && r) play.onclick = () => {
      document.getElementById('video').innerHTML =
        `<iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(r.video.youtubeId)}?autoplay=1&rel=0" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen title="${esc(r.video.title)}"></iframe>`;
    };
  }

  // 購物清單：合併計劃中所有料理的食材；調味料另外列，水類不列
  const SKIP_ING = /^(水|冰水|開水|冰塊水|熱水)$/;
  const PANTRY = /(鹽|糖|醬油|胡椒|醋|酒|油|味醂|味噌|太白粉|地瓜粉|麵粉|咖哩粉|雞粉|鰹魚粉|高湯粉|魚露|蠔油|番茄醬|美乃滋|芝麻|辣椒粉|甜椒粉|芥末|出汁|風味露|月桂葉|起司粉|泡打粉)/;
  const parseAmt = (a) => {
    const m = String(a || '').replace(/^約\s*/, '').match(/^(\d+(?:\.\d+)?)\s*([^\d\s（(，、–~＋+]+)$/);
    return m ? { n: parseFloat(m[1]), unit: m[2] } : null;
  };
  function shoppingList(plan) {
    const map = new Map();
    plan.forEach(({ id }) => {
      const r = recipes.find((x) => x.id === id);
      allIngredients(r).forEach((it) => {
        if (SKIP_ING.test(it.name)) return;
        if (!map.has(it.name)) map.set(it.name, { name: it.name, uses: [], pantry: PANTRY.test(it.name) && !/奶油|豆腐/.test(it.name) });
        map.get(it.name).uses.push({ amount: it.amount || '適量', dish: r.name });
      });
    });
    return [...map.values()].map((x) => {
      const parsed = x.uses.map((u) => parseAmt(u.amount));
      const sameUnit = parsed.every((p) => p && p.unit === parsed[0].unit);
      const total = x.uses.length > 1 && sameUnit ? `${+parsed.reduce((a, p) => a + p.n, 0).toFixed(2)} ${parsed[0].unit}` : '';
      return { ...x, total };
    });
  }

  function viewPlan() {
    const plan = getPlan();
    const need = local.get(NEED_KEY, {});
    const items = shoppingList(plan);
    const doneSince = (r, since) => r.completions.some((c) => c.date >= since);
    const row = (x) => `
      <label class="shop-item${need[x.name] ? ' need' : ''}">
        <input type="checkbox" data-need="${esc(x.name)}" ${need[x.name] ? 'checked' : ''}>
        <span class="shop-name">${esc(x.name)}${x.total ? ` <span class="shop-total">共 ${esc(x.total)}</span>` : ''}
          <small>${x.uses.map((u) => `${esc(u.amount)}（${esc(u.dish)}）`).join('＋')}</small>
        </span>
      </label>`;
    const group = (title, list, hint) => {
      if (!list.length) return '';
      const n = list.filter((x) => need[x.name]).length;
      return `
      <div class="card shop-card">
        <h2 class="h2">${title} <span class="chip${n ? ' violet' : ''}">${n ? `要買 ${n} 項` : '尚未勾選'}</span></h2>
        <p class="muted shop-hint">${hint}</p>
        ${[...list.filter((x) => need[x.name]), ...list.filter((x) => !need[x.name])].map(row).join('')}
      </div>`;
    };
    const buy = items.filter((x) => !x.pantry);
    const pantry = items.filter((x) => x.pantry);

    return `
      <div class="eyebrow">計劃</div>
      <h1 class="h1">本週計劃</h1>
      <section class="section">
        <h2 class="h2">要做的料理 <span class="chip">${plan.length} 道</span></h2>
        ${plan.length ? `<div class="grid">${plan.map((p) => {
          const r = recipes.find((x) => x.id === p.id);
          return cardHtml(dishVersions(r), r).replace('<div class="rcard-tags">', `<div class="rcard-tags">${doneSince(r, p.addedAt) ? '<span class="chip ok">已完成</span>' : ''}`);
        }).join('')}</div>`
        : '<div class="empty">還沒有加入任何料理<br>到食譜頁按卡片右上角的「＋」加入</div>'}
      </section>
      ${plan.length ? `
      <section class="section">
        <div class="shop-head">
          <h2 class="h2">購物清單</h2>
          <div class="shop-actions">
            <button class="btn ghost" id="shop-clear">清除勾選</button>
            <button class="btn" id="shop-copy">複製要買的</button>
          </div>
        </div>
        <div class="shop-grid">
          ${group('食材', buy, '勾選家裡沒有、這次要買的')}
          ${group('調味料', pantry, '家裡沒有的再勾選')}
        </div>
      </section>` : ''}`;
  }

  function bindPlan() {
    app.querySelectorAll('[data-need]').forEach((el) => {
      el.onchange = () => {
        const need = local.get(NEED_KEY, {});
        if (el.checked) need[el.dataset.need] = true; else delete need[el.dataset.need];
        local.set(NEED_KEY, need);
        rerender();
      };
    });
    const clear = document.getElementById('shop-clear');
    if (clear) clear.onclick = () => { local.set(NEED_KEY, {}); rerender(); };
    const copy = document.getElementById('shop-copy');
    if (copy) copy.onclick = async () => {
      const need = local.get(NEED_KEY, {});
      const items = shoppingList(getPlan()).filter((x) => need[x.name]);
      const flash = (t) => { copy.textContent = t; setTimeout(() => { copy.textContent = '複製要買的'; }, 1600); };
      if (!items.length) return flash('請先勾選要買的');
      const line = (x) => `□ ${x.name} ${x.total || x.uses.map((u) => u.amount).join('＋')}`;
      const text = ['【購物清單】', ...items.filter((x) => !x.pantry).map(line),
        ...(items.some((x) => x.pantry) ? ['', '【調味料】', ...items.filter((x) => x.pantry).map(line)] : [])].join('\n');
      let ok = false;
      try { await navigator.clipboard.writeText(text); ok = true; } catch {
        const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
        try { ok = document.execCommand('copy'); } catch { ok = false; } ta.remove();
      }
      flash(ok ? '✓ 已複製' : '複製失敗');
    };
  }

  // 重新繪製目前頁面，保留捲動位置
  function rerender() {
    const y = window.scrollY;
    if (document.getElementById('list')) renderList(); else render();
    window.scrollTo(0, y);
  }

  function viewAchievements() {
    const s = S;
    const yr = s.t.getFullYear();
    const yearPeriods = s.periods.filter((p) => p.yr === yr);
    const att = s.attendance.find((a) => a.year === yr);
    const seasonSet = s.seasonsByYear[yr] || new Set();

    const rewardRow = (r) => {
      const cls = r.claim ? 'claimed' : r.earned ? 'ready' : 'locked';
      const state = r.claim ? `<span class="state claimed">✓ 已兌現${r.claim.date ? `<br><span class="muted" style="font-weight:500">${fmtFull(r.claim.date)}</span>` : ''}</span>`
        : r.earned ? '<span class="state ready">🎉 待兌現</span>' : `<span class="state muted num">${r.progress} / ${r.goal}</span>`;
      return `<div class="reward ${cls}${r.major ? ' major' : ''}">
        <span class="ico">${r.icon}</span>
        <div class="txt">
          <b>${esc(r.title)}${r.year ? `（${r.year}）` : ''}</b>
          <div class="sub">${r.type === 'count' ? `累計完成 ${r.at} 次${!r.earned ? ` · 約 ${Math.round(((r.at - s.total) * config.periodDays) / 30)} 個月後` : ''}` : esc(r.desc)}</div>
          ${!r.earned && r.type === 'count' ? `<div class="bar"><span style="width:${pct(r.progress, r.goal)}%"></span></div>` : ''}
        </div>
        ${state}
      </div>`;
    };
    const recurring = config.rewards.filter((r) => r.type !== 'count');

    return `
      ${demoBanner()}
      <div class="eyebrow">成就</div>
      <h1 class="h1">料理人之路 <span class="grad-text">${config.titles[s.titleIdx].icon}</span></h1>

      <section class="section">
        <h2 class="h2">🧭 稱號</h2>
        <div class="title-path">
          ${config.titles.map((ti, i) => `<div class="tp ${i < s.titleIdx ? 'on' : ''}${i === s.titleIdx ? ' current' : ''}">
            <div class="ico">${ti.icon}</div><div class="nm">${esc(ti.name)}</div><div class="at">${ti.at === 0 ? '起點' : `${ti.at} 次`}</div></div>`).join('')}
        </div>
      </section>

      <section class="section">
        <h2 class="h2">🎁 里程碑獎勵</h2>
        <div class="rewards">
          ${s.rewards.filter((r) => r.type !== 'count').map(rewardRow).join('')}
          ${s.countRewards.map(rewardRow).join('')}
        </div>
        ${recurring.length ? `<h3 class="h2" style="font-size:16px;margin-top:22px">🔄 每年可以拿一次</h3>` : ''}
        <div class="rewards">
          ${recurring.map((r) => {
            const prog = r.type === 'attendance'
              ? (att ? (att.broken ? '今年已中斷，明年再挑戰' : '今年全勤中 💪') : '尚未開始')
              : `今年 ${seasonSet.size} / 4 季`;
            return `<div class="reward locked"><span class="ico">${r.icon}</span><div class="txt"><b>${esc(r.title)}</b><div class="sub">${esc(r.desc)} · ${prog}</div></div></div>`;
          }).join('')}
        </div>
      </section>

      <section class="section two-col">
        <div class="card">
          <h2 class="h2">📅 ${yr} 雙週節奏</h2>
          <div class="rhythm-grid">${yearPeriods.map((p) => `<i class="dot ${p.status}${p.isCur ? ' current' : ''}" title="${fmt(p.s)}–${fmt(p.e)}"></i>`).join('')}</div>
          <div class="legend">
            <span><i class="dot done"></i>完成</span><span><i class="dot vacation"></i>休假券</span>
            <span><i class="dot missed"></i>中斷</span><span><i class="dot"></i>未來</span>
          </div>
          <p class="muted" style="font-size:13.5px;margin:12px 0 0">目前連續 <b>${s.streak}</b> 期 · 最佳 <b>${s.best}</b> 期 · 今年休假券剩 <b>${Math.max(0, s.vacLeft)}</b> 張（沒做的那期會自動使用）</p>
        </div>
        <div class="card">
          <h2 class="h2">🍃 ${yr} 四季徽章</h2>
          <div class="season-row" style="gap:12px">${SEASONS.map((x) => `<span class="season${seasonSet.has(x.key) ? ' on' : ''}" style="width:64px;height:64px;font-size:30px;border-radius:18px">${x.icon}</span>`).join('')}</div>
          <p class="muted" style="font-size:13.5px;margin:12px 0 0">在該季節做一道標有該季節的當季料理，就能點亮。集滿四季可以兌換獎勵 🌸</p>
        </div>
      </section>

      <section class="section">
        <h2 class="h2">🌳 技能樹</h2>
        <div class="skills">
          ${TECHNIQUES.map((x) => {
            const c = s.techCount[x.key] || 0;
            const lv = [...SKILL_LV].reverse().find((l) => c >= l.at);
            return `<div class="skill${c ? ' on' : ''}"><div class="ico">${x.icon}</div><div class="nm">${x.key}</div>
              <div class="lv">${lv ? lv.name : '未解鎖'} · ${c} 次</div>
              <div class="pips">${SKILL_LV.map((l) => `<i class="${c >= l.at ? 'on' : ''}"></i>`).join('')}</div></div>`;
          }).join('')}
        </div>
      </section>

      <section class="section">
        <h2 class="h2">🏅 徽章 <span class="chip violet">${s.badges.filter((b) => b.on).length} / ${s.badges.length}</span></h2>
        <div class="badges">
          ${s.badges.map((b) => `<div class="bdg${b.on ? ' on' : ''}"><div class="ico">${b.icon}</div><div class="nm">${esc(b.name)}</div><div class="ds">${esc(b.desc)}</div>
            ${b.on ? '' : `<div class="bar"><span style="width:${pct(b.v, b.g)}%"></span></div><div class="ds num">${Math.min(b.v, b.g)} / ${b.g}</div>`}</div>`).join('')}
        </div>
      </section>`;
  }

  function viewCollection() {
    const s = S;
    const byYear = {};
    s.comps.forEach((c) => { (byYear[c.d.getFullYear()] = byYear[c.d.getFullYear()] || []).push(c); });
    const years = Object.keys(byYear).map(Number).sort((a, b) => b - a);
    const seen = new Set();
    const newByYear = {};
    [...years].reverse().forEach((y) => {
      newByYear[y] = 0;
      byYear[y].forEach((c) => { if (!seen.has(c.recipe.id)) { seen.add(c.recipe.id); newByYear[y]++; } });
    });
    const ings = Object.entries(s.ingMap).sort((a, b) => b[1] - a[1]);

    return `
      ${demoBanner()}
      <div class="eyebrow">收藏</div>
      <h1 class="h1">年度回顧</h1>
      <section class="section">
        ${years.length ? years.map((y) => `
          <div class="year-block">
            <div class="year-head">
              <span class="yr grad-text">${y}</span>
              <span class="muted">完成 <b>${byYear[y].length}</b> 次 · 新料理 <b>${newByYear[y]}</b> 道</span>
            </div>
            <div class="mosaic">
              ${[...byYear[y]].reverse().map((c) => c.photo
                ? `<button data-zoom="${esc(c.photo)}" title="${esc(c.recipe.name)}" aria-label="放大照片：${esc(c.recipe.name)} ${fmt(c.d)}">
                <img src="${esc(c.photo)}" alt="${esc(c.recipe.name)} ${fmt(c.d)}" loading="lazy">
                <span class="cap">${esc(c.recipe.name)} · ${fmt(c.d)}</span></button>`
                : `<a href="#/r/${encodeURIComponent(c.recipe.id)}" title="${esc(c.recipe.name)}">
                <span class="emoji">${c.recipe.emoji || '🍽️'}</span>
                <span class="cap">${esc(c.recipe.name)} · ${fmt(c.d)}</span></a>`).join('')}
            </div>
          </div>`).join('') : '<div class="empty">第一道料理完成後，這裡會開始累積你的年度回顧 📸</div>'}
      </section>
      <section class="section">
        <h2 class="h2">🧺 食材圖鑑 <span class="chip violet">${ings.length} 種</span></h2>
        ${ings.length ? `<div class="ing-cloud">${ings.map(([k, v]) => `<span class="chip">${esc(k)}<b>×${v}</b></span>`).join('')}</div>`
          : '<div class="empty">完成料理後，用過的食材會收集到這裡</div>'}
      </section>`;
  }

  const demoBanner = () => (isDemo ? '<div class="demo-banner">👀 預覽模式：以下是假資料，用來展示成就系統。拿掉網址上的 ?demo 就是真實資料。</div>' : '');

  /* ---------- router ---------- */
  function render() {
    const h = location.hash.replace(/^#\/?/, '');
    const [route, arg] = h.split('/');
    document.querySelectorAll('[data-nav]').forEach((a) => {
      a.classList.toggle('active', (a.dataset.nav === 'home' && (route === '' || route === 'r')) || a.dataset.nav === route);
    });
    if (route === 'r') {
      app.innerHTML = viewRecipe(decodeURIComponent(arg || ''));
      bindRecipe(decodeURIComponent(arg || ''));
      const r = recipes.find((x) => x.id === decodeURIComponent(arg || ''));
      document.title = r ? `${r.name}｜料理紀錄` : '料理紀錄';
    } else if (route === 'plan') {
      app.innerHTML = viewPlan(); document.title = '計劃｜料理紀錄';
      bindPlan();
    } else if (route === 'achievements') {
      app.innerHTML = viewAchievements(); document.title = '成就｜料理紀錄';
    } else if (route === 'collection') {
      app.innerHTML = viewCollection(); document.title = '收藏｜料理紀錄';
    } else {
      app.innerHTML = viewHome(); document.title = '料理紀錄';
      bindHome();
    }
  }

  function bindHome() {
    renderList();
    const q = document.getElementById('q');
    q.oninput = () => { ui.q = q.value; ui.page = 1; renderList(); };
    app.querySelectorAll('[data-status]').forEach((b) => {
      b.onclick = () => {
        ui.status = b.dataset.status;
        app.querySelectorAll('[data-status]').forEach((x) => x.classList.toggle('on', x === b));
        document.getElementById('status').value = ui.status;
        ui.page = 1;
        renderList();
      };
    });
    document.getElementById('status').onchange = (e) => {
      ui.status = e.target.value;
      app.querySelectorAll('[data-status]').forEach((x) => x.classList.toggle('on', x.dataset.status === ui.status));
      ui.page = 1;
      renderList();
    };
    document.getElementById('cat').onchange = (e) => { ui.category = e.target.value; ui.page = 1; renderList(); };
    document.getElementById('diff').onchange = (e) => { ui.difficulty = e.target.value; ui.page = 1; renderList(); };
  }

  // 完成紀錄照片：點擊放大，點任何地方、按 Esc 或按上一頁關閉
  function openLightbox(src, alt) {
    const box = document.createElement('div');
    box.className = 'lightbox';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-label', alt);
    box.innerHTML = `<img src="${esc(src)}" alt="${esc(alt)}"><button class="lightbox-close" aria-label="關閉">✕</button>`;
    // 開啟時推一筆 history，讓手機的上一頁只關掉照片、不離開頁面
    const remove = () => {
      box.remove(); document.body.style.overflow = '';
      document.removeEventListener('keydown', onKey); window.removeEventListener('popstate', remove);
    };
    const close = () => { if (history.state && history.state.lightbox) history.back(); else remove(); };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    box.onclick = close;
    history.pushState({ lightbox: true }, '');
    window.addEventListener('popstate', remove);
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    document.body.appendChild(box);
    box.querySelector('.lightbox-close').focus();
  }

  app.addEventListener('click', (e) => {
    const z = e.target.closest('[data-zoom]');
    if (z) { openLightbox(z.dataset.zoom, z.querySelector('img').alt); return; }
    const b = e.target.closest('[data-plan]');
    if (!b) return;
    e.preventDefault();
    e.stopPropagation();
    togglePlan(b.dataset.plan);
    rerender();
  });

  let lastRoute = '';
  window.addEventListener('hashchange', () => {
    render();
    const route = location.hash;
    if (route !== lastRoute) window.scrollTo(0, 0);
    lastRoute = route;
  });

  /* ---------- demo data ---------- */
  function makeDemo() {
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const D = [
      ['紅燒肉', '🍖', '中式', ['燉', '滷'], 3, ['冬']], ['蒜香義大利麵', '🍝', '西式', ['煮', '炒'], 1, []],
      ['日式馬鈴薯燉肉', '🥔', '日式', ['燉'], 2, ['秋', '冬']], ['清蒸鱸魚', '🐟', '中式', ['蒸'], 2, ['秋']],
      ['韓式拌飯', '🍚', '韓式', ['拌', '炒'], 2, []], ['酥炸雞塊', '🍗', '家常菜', ['炸'], 2, []],
      ['烤雞腿', '🍗', '西式', ['烤'], 1, []], ['香煎鮭魚', '🐟', '家常菜', ['煎'], 1, ['秋']],
      ['涼拌小黃瓜', '🥒', '家常菜', ['拌'], 1, ['夏']], ['香蕉磅蛋糕', '🍌', '甜點', ['烘焙'], 3, []],
      ['竹筍排骨湯', '🍲', '湯品', ['煮'], 2, ['夏']], ['草莓鬆餅', '🍓', '甜點', ['煎'], 2, ['春']],
      ['麻婆豆腐', '🌶️', '中式', ['炒'], 2, []], ['味噌湯', '🍜', '日式', ['煮'], 1, []],
    ];
    const base = recipes[0];
    const extra = D.map(([name, emoji, category, techniques, difficulty, seasons], i) => ({
      ...base, id: `demo-${i}`, name, emoji, category, techniques, difficulty, seasons,
      video: null, addedAt: `2025-0${(i % 9) + 1}-01`, completions: [],
      ingredients: [{ group: '食材', items: [{ name: ['豬五花', '義大利麵', '馬鈴薯', '鱸魚', '白飯', '雞腿肉', '雞腿', '鮭魚', '小黃瓜', '香蕉', '竹筍', '草莓', '豆腐', '味噌'][i], amount: '適量' }, { name: '蒜頭', amount: '3 瓣' }, { name: ['醬油', '橄欖油', '洋蔥', '薑', '雞蛋', '麵粉', '迷迭香', '檸檬', '辣椒', '奶油', '排骨', '牛奶', '絞肉', '豆腐'][i], amount: '適量' }] }],
    }));
    recipes = [{ ...base, completions: [] }, ...extra];
    const t = today();
    const start = addDays(t, -14 * 30);
    config = { ...config, startDate: `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-${String(start.getDate()).padStart(2, '0')}`, claims: { c1: { date: '2025-09-01' }, c6: { date: '2025-12-01' } } };
    for (let p = 0; p < 30; p++) {
      if (rnd() < 0.12) continue;
      const d = addDays(start, p * 14 + Math.floor(rnd() * 13));
      if (d > t) break;
      const pool = rnd() < 0.35 ? recipes.slice(0, 4) : recipes;
      const r = pool[Math.floor(rnd() * pool.length)];
      r.completions.push({
        date: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`,
        rating: 3 + Math.floor(rnd() * 3), note: '好吃！', improve: rnd() < 0.4 ? '火可以再小一點' : '',
      });
    }
  }

  /* ---------- boot ---------- */
  Promise.all([
    fetch('data/recipes.json', { cache: 'no-cache' }).then((r) => r.json()),
    fetch('data/config.json', { cache: 'no-cache' }).then((r) => r.json()),
  ]).then(([rs, cfg]) => {
    recipes = rs.map((r) => ({
      ingredients: [], steps: [], tips: [], techniques: [], seasons: [], ...r,
      completions: [...(r.completions || [])].sort((a, b) => a.date.localeCompare(b.date)),
    }));
    config = cfg;
    if (isDemo) makeDemo();
    S = compute();
    render();
  }).catch((err) => {
    app.innerHTML = `<div class="empty">資料載入失敗：${esc(err.message)}<br>（需要透過網頁伺服器開啟，不能直接雙擊 index.html）</div>`;
  });
})();
