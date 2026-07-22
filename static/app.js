const state = {
  dashboard: null,
  events: [],
  companies: [],
  reports: [],
  datasets: {},
  currentTable: "events",
  reportFilter: "",
};

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

function escapeHtml(value = "") {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function formatDate(value, withYear = true) {
  if (!value) return "—";
  const date = new Date(`${value}T00:00:00`);
  return new Intl.DateTimeFormat("zh-CN", withYear
    ? { year: "numeric", month: "2-digit", day: "2-digit" }
    : { month: "2-digit", day: "2-digit" }).format(date);
}

function shortDate(value) {
  if (!value) return "—";
  return value.slice(5).replace("-", ".");
}

async function api(url, options = {}) {
  const response = await fetch(url, {
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || `请求失败（${response.status}）`);
  return payload;
}

function toast(message, type = "success") {
  const node = $("#toast");
  node.textContent = message;
  node.className = `toast show ${type === "error" ? "error" : ""}`;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => node.className = "toast", 2800);
}

function empty(message, detail = "录入有效信息后，系统会自动在这里形成记录。") {
  return `<div class="empty-state"><div class="empty-icon">∅</div><strong>${escapeHtml(message)}</strong><p>${escapeHtml(detail)}</p></div>`;
}

function miniEmpty(message = "暂无有效信息") {
  return `<div class="mini-empty">${escapeHtml(message)}</div>`;
}

function stars(score, bars = false) {
  if (bars) {
    return `<div class="star-row">${[1, 2, 3, 4, 5].map((n) => {
      const cls = score >= n ? "filled" : score >= n - .5 ? "partial" : "";
      return `<i class="star ${cls}"></i>`;
    }).join("")}</div>`;
  }
  return `<span class="importance">${"★".repeat(Math.round(score))}${"☆".repeat(5 - Math.round(score))}</span>`;
}

function switchView(view) {
  $$(".view").forEach((item) => item.classList.toggle("active", item.id === `view-${view}`));
  $$(".nav-item").forEach((item) => item.classList.toggle("active", item.dataset.view === view));
  const labels = { overview: "产业总览", daily: "每日作战室", database: "产业数据库", reports: "研究报告" };
  $("#current-view-label").textContent = labels[view];
  if (view === "daily") loadDailyReport();
  if (view === "database") renderDatabase();
  if (view === "reports") loadReports();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function renderKpis(counts) {
  const cards = [
    ["覆盖公司", counts.companies, "家", "核心产业链跟踪池", "CO"],
    ["研究事件", counts.events, "条", "已归档证据与判断", "EV"],
    ["CapEx 记录", counts.capex, "期", "云厂商资本开支时间线", "CX"],
    ["国产算力", Number(counts.compute_p || 0).toLocaleString(), "P", "已记录新增算力规模", "CP"],
  ];
  $("#kpi-grid").innerHTML = cards.map(([title, value, unit, sub, icon]) => `
    <article class="kpi-card">
      <div class="kpi-top"><span>${title}</span><i class="kpi-icon">${icon}</i></div>
      <div class="kpi-value">${value}<small>${unit}</small></div>
      <div class="kpi-sub">${sub}</div>
    </article>`).join("");
}

function renderIndices(scores) {
  $("#index-grid").innerHTML = scores.map((item) => {
    const direction = item.delta > 0 ? "up" : item.delta < 0 ? "down" : "";
    const delta = item.delta > 0 ? `+${item.delta.toFixed(1)}` : item.delta.toFixed(1);
    return `<article class="index-card">
      <div class="index-name"><span>${escapeHtml(item.segment)}</span><i class="index-delta ${direction}">${delta}</i></div>
      <div class="index-score">${item.score.toFixed(1)}<small>/ 5.0</small></div>
      ${stars(item.score, true)}
      <div class="index-reason">${escapeHtml(item.reason)}</div>
    </article>`;
  }).join("");
}

function renderTrend(segment) {
  const points = state.dashboard.history[segment] || [];
  const score = state.dashboard.scores.find((item) => item.segment === segment) || { score: 3, delta: 0 };
  $("#trend-current").textContent = score.score.toFixed(1);
  $("#trend-delta").textContent = `${score.delta > 0 ? "+" : ""}${score.delta.toFixed(1)} 今日`;
  $("#trend-delta").style.color = score.delta < 0 ? "var(--red)" : score.delta > 0 ? "var(--lime)" : "var(--muted)";
  if (!points.length) {
    $("#trend-chart").innerHTML = miniEmpty("暂无趋势数据");
    return;
  }
  const width = 840, height = 235, pad = { x: 44, y: 24, bottom: 28 };
  const values = points.map((point) => point.score);
  const min = Math.max(1, Math.min(...values) - .35), max = Math.min(5, Math.max(...values) + .35);
  const x = (i) => pad.x + i * ((width - pad.x * 1.25) / Math.max(1, points.length - 1));
  const y = (value) => pad.y + (max - value) * ((height - pad.y - pad.bottom) / Math.max(.2, max - min));
  const coords = points.map((point, index) => [x(index), y(point.score)]);
  const line = coords.map((p, index) => `${index ? "L" : "M"} ${p[0]} ${p[1]}`).join(" ");
  const area = `${line} L ${coords.at(-1)[0]} ${height - pad.bottom} L ${coords[0][0]} ${height - pad.bottom} Z`;
  const gridValues = [min, min + (max - min) / 2, max];
  $("#trend-chart").innerHTML = `<svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" role="img" aria-label="${escapeHtml(segment)}14日景气趋势">
    <defs><linearGradient id="areaGradient" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#c7f36b" stop-opacity=".19"/><stop offset="100%" stop-color="#c7f36b" stop-opacity="0"/></linearGradient></defs>
    ${gridValues.map((value) => `<line class="chart-grid" x1="${pad.x}" y1="${y(value)}" x2="${width - 10}" y2="${y(value)}"/><text class="chart-label" x="4" y="${y(value) + 3}">${value.toFixed(1)}</text>`).join("")}
    <path class="chart-area" d="${area}"/><path class="chart-line" d="${line}"/>
    ${coords.map((p, i) => `<circle class="chart-dot" cx="${p[0]}" cy="${p[1]}" r="${i === coords.length - 1 ? 4 : 2.2}"/>`).join("")}
    ${points.map((point, index) => (index === 0 || index === points.length - 1 || index % 3 === 0) ? `<text class="chart-label" text-anchor="middle" x="${x(index)}" y="${height - 5}">${shortDate(point.date)}</text>` : "").join("")}
  </svg>`;
}

function renderRisks(risks) {
  $("#risk-list").innerHTML = risks.length ? risks.map((risk) => `
    <article class="risk-item">
      <div class="risk-meter">${risk.severity}/5</div>
      <div class="risk-copy"><strong>${escapeHtml(risk.title)}</strong><small>${escapeHtml(risk.detail)}</small></div>
      <span class="risk-status">${escapeHtml(risk.status)}</span>
    </article>`).join("") : miniEmpty("风险库暂无活跃预警");
}

function renderSignals(events) {
  $("#signal-feed").innerHTML = events.length ? events.slice(0, 7).map((event) => `
    <article class="signal-row">
      <span class="signal-level level-${event.impact_level}">${event.level_label}</span>
      <time class="signal-date">${formatDate(event.event_date, false)}</time>
      <div class="signal-copy"><strong>${event.rumor ? '<i class="rumor-badge">传闻</i>' : ""}${escapeHtml(event.title)}</strong><small>${escapeHtml(event.summary)}</small></div>
      <span class="source-rank" title="来源可信度">${event.source_stars}</span>
    </article>`).join("") : miniEmpty("尚未录入研究事件");
}

function renderUpcoming(events) {
  $("#upcoming-list").innerHTML = events.length ? events.map((event) => {
    const date = new Date(`${event.event_date}T00:00:00`);
    return `<article class="upcoming-item">
      <div class="calendar-chip"><span>${date.toLocaleDateString("zh-CN", { month: "short" })}</span><strong>${String(date.getDate()).padStart(2, "0")}</strong></div>
      <div class="upcoming-copy"><strong>${escapeHtml(event.title)}</strong><small>${escapeHtml(event.category)} · ${event.event_time || "时间待定"} · ${stars(event.importance)}</small></div>
    </article>`;
  }).join("") : miniEmpty("未来 72 小时暂无已知重要事件");
}

function renderOverview() {
  const data = state.dashboard;
  $("#as-of-date").textContent = formatDate(data.as_of);
  $("#logic-pill").classList.toggle("changed", data.logic_summary.changed);
  $("#logic-pill span").textContent = data.logic_summary.text;
  renderKpis(data.counts);
  renderIndices(data.scores);
  const select = $("#trend-segment");
  select.innerHTML = data.scores.map((item) => `<option>${escapeHtml(item.segment)}</option>`).join("");
  renderTrend(select.value);
  renderRisks(data.risks);
  renderSignals(data.latest_events);
  renderUpcoming(data.upcoming);
}

function renderReportEvent(event, level) {
  const explanation = event.rationale || (level === 3 ? "信息持续时间短、缺少订单或业绩传导证据，暂不改变中长期判断。" : "暂无补充判断依据。");
  return `<article class="report-event">
    <div class="report-event-head"><h4>${event.rumor ? '<i class="rumor-badge">传闻</i>' : ""}${escapeHtml(event.title)}</h4><span class="category-tag">${escapeHtml(event.category)}</span></div>
    <p>${escapeHtml(event.summary)}</p>
    <div class="report-rationale"><strong>${level === 3 ? "为何可忽略：" : "判断依据："}</strong>${escapeHtml(explanation)}</div>
    <div class="report-meta"><span>${escapeHtml(event.source_name)} · ${event.source_stars}</span><span>${event.direction > 0 ? "正向" : event.direction < 0 ? "负向" : "中性"}</span></div>
  </article>`;
}

function renderDaily(report) {
  const levels = [
    [1, "一级消息", "影响未来半年以上", "★★★★★", "level-one"],
    [2, "二级消息", "产业催化与边际变化", "★★★★☆", ""],
    [3, "三级消息", "短期噪音与低置信度信息", "★★★☆☆", ""],
  ];
  $("#daily-report").innerHTML = `
    <section class="report-masthead"><span>AI INDUSTRY WAR ROOM · DAILY</span><h2>${escapeHtml(report.title)}</h2><p>${escapeHtml(report.evidence_status)} · 生成于 ${report.generated_at.replace("T", " ")}</p><div class="logic-banner"><i></i>${escapeHtml(report.logic_summary.text)}</div></section>
    <div class="level-grid">${levels.map(([level, title, sub, rating, cls]) => `<section class="panel level-panel ${cls}"><header class="level-head"><div><span class="panel-kicker">LEVEL ${level}</span><h3>${title}</h3><p>${sub}</p></div><span class="big-stars">${rating}</span></header>${report.levels[level].length ? report.levels[level].map((event) => renderReportEvent(event, level)).join("") : miniEmpty(level === 3 ? "今天没有需要过滤的噪音" : "暂无符合本级别的有效信息")}</section>`).join("")}</div>
    <div class="report-bottom-grid">
      <section class="panel"><div class="panel-head"><div><span class="panel-kicker">SECTOR SCORECARD</span><h2>产业景气度评分</h2></div><small class="panel-kicker">1—5 STARS</small></div><table class="score-table"><thead><tr><th>产业</th><th>评分</th><th>变化</th><th>变化原因</th></tr></thead><tbody>${report.scores.map((item) => `<tr><td>${escapeHtml(item.segment)}</td><td>${item.score.toFixed(1)} ${stars(item.score)}</td><td class="score-change ${item.delta > 0 ? "up" : item.delta < 0 ? "down" : ""}">${item.delta > 0 ? "+" : ""}${item.delta.toFixed(1)}</td><td>${escapeHtml(item.reason)}</td></tr>`).join("")}</tbody></table></section>
      <section class="panel radar-section"><div class="panel-head"><div><span class="panel-kicker">WATCHLIST</span><h2>风险雷达与明日关注</h2></div></div><div class="radar-duo"><div class="radar-column"><h4>风险雷达</h4>${report.risks.length ? report.risks.map((risk) => `<div class="mini-list-item"><strong>${escapeHtml(risk.title)}</strong><small>${escapeHtml(risk.category)} · 风险 ${risk.severity}/5 · ${escapeHtml(risk.status)}</small></div>`).join("") : `<div class="mini-list-item"><small>暂无活跃风险记录</small></div>`}</div><div class="radar-column"><h4>未来 24 小时</h4>${report.upcoming.length ? report.upcoming.map((item) => `<div class="mini-list-item"><strong>${escapeHtml(item.title)}</strong><small>${formatDate(item.event_date)} · ${escapeHtml(item.category)}</small></div>`).join("") : `<div class="mini-list-item"><small>暂无已知重要事件</small></div>`}</div></div></section>
    </div>`;
}

async function loadDailyReport() {
  const dateInput = $("#report-date");
  if (!dateInput.value) dateInput.value = state.dashboard?.as_of || new Date().toISOString().slice(0, 10);
  $("#daily-report").innerHTML = `<section class="panel">${miniEmpty("正在生成日报…")}</section>`;
  try {
    const report = await api(`/api/reports/daily?date=${encodeURIComponent(dateInput.value)}`);
    renderDaily(report);
  } catch (error) {
    $("#daily-report").innerHTML = empty("日报生成失败", error.message);
  }
}

const tableConfig = {
  events: {
    title: "情报事件",
    columns: [["日期", "event_date"], ["等级", "level"], ["标题", "title"], ["产业", "category"], ["方向", "direction"], ["来源", "source"], ["影响判断", "impact"]],
  },
  capex: {
    title: "CapEx 数据库",
    columns: [["公司", "company"], ["期间", "period"], ["CapEx（十亿美元）", "amount_usd_bn"], ["同比", "yoy_pct"], ["指引区间", "guidance"], ["来源", "source_name"], ["备注", "notes"]],
  },
  "gpu-orders": {
    title: "GPU 订单数据库",
    columns: [["日期", "order_date"], ["采购方", "buyer"], ["供应商", "supplier"], ["产品", "product"], ["数量", "quantity"], ["金额（十亿元）", "amount_cny_bn"], ["来源", "source_name"], ["影响", "impact"]],
  },
  "compute-projects": {
    title: "国产算力数据库",
    columns: [["公告日期", "announced_date"], ["项目", "project_name"], ["城市", "location"], ["新增算力（P）", "compute_p"], ["投资（十亿元）", "investment_cny_bn"], ["状态", "status"], ["运营方", "operator"], ["来源", "source_name"]],
  },
  companies: {
    title: "公司知识库",
    columns: [["公司", "company"], ["代码", "ticker"], ["产业定位", "segment"], ["国家/地区", "country"], ["核心定位", "positioning"], ["核心产品", "products"]],
  },
};

function cellValue(row, key, table) {
  if (table === "events") {
    if (key === "level") return `<span class="cell-tag">${escapeHtml(row.level_label)}</span>`;
    if (key === "title") return `<strong>${row.rumor ? '<span class="cell-rumor">【传闻】</span>' : ""}${escapeHtml(row.title)}</strong>`;
    if (key === "category") return `<span class="cell-tag">${escapeHtml(row.category)}</span>`;
    if (key === "direction") return row.direction > 0 ? `<span class="score-change up">正向 ↑</span>` : row.direction < 0 ? `<span class="score-change down">负向 ↓</span>` : "中性 —";
    if (key === "source") return row.source_url ? `<a href="${escapeHtml(row.source_url)}" target="_blank" rel="noreferrer">${escapeHtml(row.source_name)}</a> <span class="source-rank">${row.source_stars}</span>` : `${escapeHtml(row.source_name)} <span class="source-rank">${row.source_stars}</span>`;
  }
  if (table === "capex" && key === "guidance") {
    return row.guidance_low_usd_bn || row.guidance_high_usd_bn ? `${row.guidance_low_usd_bn ?? "—"}–${row.guidance_high_usd_bn ?? "—"}` : "—";
  }
  if (table === "compute-projects" && key === "location") return `${escapeHtml(row.province)} · ${escapeHtml(row.city)}`;
  if (table === "companies") {
    if (key === "company") return `<strong>${escapeHtml(row.name)}</strong><br><small>${escapeHtml(row.name_en)}</small>`;
    if (key === "products") return row.products.map((item) => `<span class="cell-tag">${escapeHtml(item)}</span>`).join(" ");
  }
  const value = row[key];
  if (value === null || value === undefined || value === "") return "—";
  if (key === "yoy_pct") return `${Number(value).toFixed(1)}%`;
  if (["amount_usd_bn", "amount_cny_bn", "compute_p", "investment_cny_bn"].includes(key)) return Number(value).toLocaleString();
  if (["event_date", "order_date", "announced_date"].includes(key)) return formatDate(value);
  if (key === "source_name" && row.source_url) return `<a href="${escapeHtml(row.source_url)}" target="_blank" rel="noreferrer">${escapeHtml(value)}</a>`;
  return escapeHtml(value);
}

async function ensureDataset(table) {
  if (table === "events" || table === "companies" || state.datasets[table]) return;
  state.datasets[table] = await api(`/api/data/${table}`);
}

async function renderDatabase() {
  const table = state.currentTable;
  try {
    await ensureDataset(table);
    const config = tableConfig[table];
    let rows = table === "events" ? state.events : table === "companies" ? state.companies : state.datasets[table] || [];
    const query = $("#table-search").value.trim().toLowerCase();
    const category = $("#category-filter").value;
    if (category && table === "events") rows = rows.filter((row) => row.category === category);
    if (query) rows = rows.filter((row) => JSON.stringify(row).toLowerCase().includes(query));
    $("#category-filter").style.display = table === "events" ? "block" : "none";
    $("#table-title").textContent = config.title;
    $("#table-count").textContent = `${rows.length} 条记录`;
    $("#data-table thead").innerHTML = `<tr>${config.columns.map(([title]) => `<th>${title}</th>`).join("")}</tr>`;
    $("#data-table tbody").innerHTML = rows.map((row) => `<tr class="${table === "companies" ? "company-row" : ""}" ${table === "companies" ? `data-company-id="${row.id}"` : ""}>${config.columns.map(([, key]) => `<td>${cellValue(row, key, table)}</td>`).join("")}</tr>`).join("");
    const hasRows = rows.length > 0;
    $(".table-scroll").classList.toggle("hidden", !hasRows);
    $("#table-empty").classList.toggle("hidden", hasRows);
    if (!hasRows) $("#table-empty").innerHTML = empty(`暂无${config.title}记录`);
    $$(".company-row").forEach((row) => row.addEventListener("click", () => openCompany(Number(row.dataset.companyId))));
  } catch (error) {
    toast(error.message, "error");
  }
}

function reportTypeLabel(type) {
  return ({ daily: "DAILY / 日报", weekly: "WEEKLY / 周报", monthly: "MONTHLY / 月报" })[type] || type;
}

async function loadReports() {
  try {
    state.reports = await api(`/api/reports${state.reportFilter ? `?type=${state.reportFilter}` : ""}`);
    renderReportList();
  } catch (error) { toast(error.message, "error"); }
}

function renderReportList() {
  $("#report-list").innerHTML = state.reports.length ? state.reports.map((report, index) => `<button class="report-list-item ${index === 0 ? "active" : ""}" data-report-id="${report.id}"><span>${reportTypeLabel(report.report_type)}</span><strong>${escapeHtml(report.title)}</strong><small>${formatDate(report.period_start)} · ${report.generated_at.slice(0,16).replace("T"," ")}</small></button>`).join("") : miniEmpty("尚未生成研究报告");
  $$(".report-list-item").forEach((button) => button.addEventListener("click", () => {
    $$(".report-list-item").forEach((item) => item.classList.remove("active"));
    button.classList.add("active");
    renderReportReader(state.reports.find((report) => report.id === Number(button.dataset.reportId)));
  }));
  if (state.reports[0]) renderReportReader(state.reports[0]);
}

function renderReportReader(report) {
  const content = report.content;
  const events = content.key_events || [...(content.levels?.["1"] || []), ...(content.levels?.["2"] || [])];
  $("#report-reader").innerHTML = `<article class="reader-content"><span>${reportTypeLabel(report.report_type)}</span><h2>${escapeHtml(report.title)}</h2><div class="reader-date">研究期间 ${formatDate(report.period_start)} — ${formatDate(report.period_end)} · ${escapeHtml(content.evidence_status || "")}</div><div class="reader-verdict">${escapeHtml(content.logic_summary?.text || "产业判断待生成。")}</div><section class="reader-section"><h3>核心证据</h3>${events.length ? events.map((event) => `<div class="reader-event"><strong>${event.rumor ? "【传闻】" : ""}${escapeHtml(event.title)}</strong><p>${escapeHtml(event.summary)}</p></div>`).join("") : `<div class="reader-event"><p>本期暂无改变产业判断的一级消息。</p></div>`}</section><section class="reader-section"><h3>产业景气度</h3><table class="score-table"><tbody>${(content.scores || []).map((score) => `<tr><td>${escapeHtml(score.segment)}</td><td>${score.score.toFixed(1)}</td><td>${stars(score.score)}</td><td>${escapeHtml(score.reason)}</td></tr>`).join("")}</tbody></table></section></article>`;
}

function input(name, label, type = "text", options = {}) {
  const attrs = `${options.required ? "required" : ""} ${options.step ? `step="${options.step}"` : ""} ${options.min ? `min="${options.min}"` : ""} ${options.max ? `max="${options.max}"` : ""}`;
  const cls = options.full ? "full" : "";
  const placeholder = options.placeholder ? `placeholder="${escapeHtml(options.placeholder)}"` : "";
  return `<label class="${cls}"><span>${label}${options.required ? " *" : ""}</span><input type="${type}" name="${name}" ${attrs} ${placeholder} value="${escapeHtml(options.value || "")}"></label>`;
}

function selectField(name, label, values, options = {}) {
  return `<label class="${options.full ? "full" : ""}"><span>${label}${options.required ? " *" : ""}</span><select name="${name}" ${options.required ? "required" : ""}>${values.map((value) => Array.isArray(value) ? `<option value="${escapeHtml(value[0])}">${escapeHtml(value[1])}</option>` : `<option>${escapeHtml(value)}</option>`).join("")}</select></label>`;
}

function textarea(name, label, options = {}) {
  return `<label class="${options.full ? "full" : ""}"><span>${label}${options.required ? " *" : ""}</span><textarea name="${name}" ${options.required ? "required" : ""} placeholder="${escapeHtml(options.placeholder || "")}"></textarea></label>`;
}

function checkbox(name, label) {
  return `<label class="check-label"><input type="checkbox" name="${name}"><span>${label}</span></label>`;
}

function sourceFields() {
  return input("source_name", "来源名称", "text", { required: true, placeholder: "公司公告 / Reuters / 政府公告" }) + input("source_url", "原始来源链接", "url", { placeholder: "https://…" });
}

function renderEntryFields() {
  const type = $("#entry-type").value;
  const today = state.dashboard?.as_of || new Date().toISOString().slice(0, 10);
  const categories = ["CapEx", "国产算力", "GPU", "AI服务器", "高速互联", "HBM/存储", "半导体设备", "政策"];
  const segments = ["国产GPU", "AI服务器", "交换机", "CPO", "HBM", "存储", "半导体设备"];
  let html = "";
  if (type === "event") html = [
    input("event_date", "事件日期", "date", { required: true, value: today }),
    selectField("category", "产业分类", categories, { required: true }),
    input("title", "事件标题", "text", { required: true, full: true, placeholder: "用一句话记录发生了什么" }),
    textarea("summary", "事实摘要", { required: true, full: true, placeholder: "只写已被来源支持的事实，不把判断混入事实。" }),
    selectField("impact_level", "消息等级", [[1, "一级 · 影响未来半年以上"], [2, "二级 · 产业催化"], [3, "三级 · 噪音"]], { required: true }),
    selectField("direction", "产业方向", [[0, "中性"], [1, "正向"], [-1, "负向"]], { required: true }),
    selectField("stars", "事件重要度", [[5, "★★★★★"], [4, "★★★★☆"], [3, "★★★☆☆"], [2, "★★☆☆☆"], [1, "★☆☆☆☆"]], { required: true }),
    selectField("source_tier", "来源可信度", [[5, "★★★★★ 官方/财报"], [4, "★★★★☆ 国际媒体/产业研究"], [3, "★★★☆☆ 国内权威媒体"], [2, "★★☆☆☆ 一般来源"], [1, "★☆☆☆☆ 未验证"]], { required: true }),
    sourceFields(),
    input("companies", "关联公司", "text", { full: true, placeholder: "多家公司用逗号分隔" }),
    selectField("affected_segments", "主要影响板块", segments, { full: true }),
    textarea("rationale", "分级与判断依据", { full: true, placeholder: "为什么是这个级别？传导链条是什么？" }),
    textarea("impact", "对产业的影响", { full: true, placeholder: "订单、供需、技术路线或景气度如何变化？" }),
    checkbox("rumor", "未经官方确认，标记为【传闻】"),
    checkbox("logic_change", "这条证据足以改变产业逻辑"),
  ].join("");
  if (type === "capex") html = [input("company", "公司", "text", { required: true }), input("period", "财务期间", "text", { required: true, placeholder: "2026Q2 / FY2026" }), input("amount_usd_bn", "CapEx（十亿美元）", "number", { step: "0.01" }), input("yoy_pct", "同比变化（%）", "number", { step: "0.1" }), input("guidance_low_usd_bn", "指引下限（十亿美元）", "number", { step: "0.01" }), input("guidance_high_usd_bn", "指引上限（十亿美元）", "number", { step: "0.01" }), sourceFields(), textarea("notes", "备注与口径", { full: true, placeholder: "说明是否含融资租赁、数据中心设备等口径差异" })].join("");
  if (type === "gpu-orders") html = [input("order_date", "订单日期", "date", { required: true, value: today }), input("buyer", "采购方", "text", { required: true }), input("supplier", "供应商", "text", { required: true }), input("product", "产品", "text", { placeholder: "GPU / 加速卡 / 超节点" }), input("quantity", "数量", "text", { placeholder: "允许用“未披露”等原文口径" }), input("amount_cny_bn", "金额（十亿元）", "number", { step: "0.01" }), sourceFields(), textarea("impact", "影响判断", { full: true }), checkbox("rumor", "未经官方确认，标记为【传闻】")].join("");
  if (type === "compute-projects") html = [input("project_name", "项目名称", "text", { required: true, full: true }), input("announced_date", "公告日期", "date", { required: true, value: today }), input("status", "项目状态", "text", { required: true, placeholder: "规划 / 在建 / 投运" }), input("province", "省份", "text", { required: true }), input("city", "城市", "text", { required: true }), input("operator", "建设/运营方", "text"), input("compute_p", "新增算力（P）", "number", { step: "0.1" }), input("investment_cny_bn", "投资额（十亿元）", "number", { step: "0.01" }), sourceFields(), textarea("notes", "备注", { full: true })].join("");
  if (type === "risks") html = [input("event_date", "风险日期", "date", { required: true, value: today }), input("title", "风险标题", "text", { required: true }), selectField("category", "影响板块", ["全产业链", "CapEx", ...segments], { required: true }), selectField("severity", "风险等级", [[5, "5 · 极高"], [4, "4 · 高"], [3, "3 · 中"], [2, "2 · 较低"], [1, "1 · 低"]], { required: true }), input("status", "状态", "text", { value: "监控中" }), input("source_url", "来源链接", "url"), textarea("detail", "风险说明", { required: true, full: true })].join("");
  if (type === "upcoming") html = [input("event_date", "事件日期", "date", { required: true, value: today }), input("event_time", "时间", "time"), input("title", "事件标题", "text", { required: true, full: true }), selectField("category", "事件分类", ["财报", "发布会", "政策", "产业会议", "GPU发布", "其他"], { required: true }), selectField("importance", "重要度", [[5, "★★★★★"], [4, "★★★★☆"], [3, "★★★☆☆"], [2, "★★☆☆☆"], [1, "★☆☆☆☆"]], { required: true }), input("status", "状态", "text", { value: "待发生" }), input("source_url", "来源链接", "url", { full: true })].join("");
  $("#dynamic-fields").innerHTML = html;
  $("#form-note").style.display = ["event", "gpu-orders"].includes(type) ? "flex" : "none";
}

function openEntry(type = "event") {
  $("#entry-form").reset();
  $("#entry-type").value = type;
  renderEntryFields();
  $("#entry-modal").classList.add("open");
  $("#entry-modal").setAttribute("aria-hidden", "false");
}

function closeEntry() {
  $("#entry-modal").classList.remove("open");
  $("#entry-modal").setAttribute("aria-hidden", "true");
}

function formPayload(form) {
  const data = new FormData(form);
  const payload = Object.fromEntries(data.entries());
  const type = payload.entry_type;
  delete payload.entry_type;
  ["rumor", "logic_change"].forEach((field) => payload[field] = data.has(field));
  ["impact_level", "stars", "source_tier", "direction", "severity", "importance"].forEach((field) => {
    if (field in payload) payload[field] = Number(payload[field]);
  });
  ["amount_usd_bn", "yoy_pct", "guidance_low_usd_bn", "guidance_high_usd_bn", "amount_cny_bn", "compute_p", "investment_cny_bn"].forEach((field) => {
    if (field in payload) payload[field] = payload[field] === "" ? null : Number(payload[field]);
  });
  if (type === "event") {
    payload.companies = (payload.companies || "").split(/[，,]/).map((item) => item.trim()).filter(Boolean);
    payload.affected_segments = payload.affected_segments ? [payload.affected_segments] : [];
  }
  return { type, payload };
}

async function submitEntry(event) {
  event.preventDefault();
  const button = $("#submit-entry");
  button.disabled = true;
  button.textContent = "正在保存…";
  try {
    const { type, payload } = formPayload(event.currentTarget);
    const url = type === "event" ? "/api/events" : `/api/data/${type}`;
    await api(url, { method: "POST", body: JSON.stringify(payload) });
    closeEntry();
    state.datasets[type] = null;
    await refreshAll();
    toast("记录已保存，景气度与报告已同步更新");
  } catch (error) {
    toast(error.message, "error");
  } finally {
    button.disabled = false;
    button.textContent = "保存并更新模型";
  }
}

async function openCompany(id) {
  try {
    const company = await api(`/api/companies/${id}`);
    $("#company-modal-title").textContent = company.name;
    $("#company-detail").innerHTML = `<div class="company-hero"><div><h3>${escapeHtml(company.name)} <small>${escapeHtml(company.name_en)}</small></h3><p>${escapeHtml(company.positioning)}</p></div><span class="ticker-chip">${escapeHtml(company.ticker || company.country)}</span></div><div class="company-sections"><section class="company-section"><h4>核心产品</h4>${company.products.map((item) => `<span>${escapeHtml(item)}</span>`).join("") || "—"}</section><section class="company-section"><h4>核心催化</h4>${company.catalysts.map((item) => `<span>${escapeHtml(item)}</span>`).join("") || "—"}</section><section class="company-section"><h4>关键风险</h4>${company.risks.map((item) => `<span>${escapeHtml(item)}</span>`).join("") || "—"}</section></div><div class="reader-section"><h3>公司时间线</h3>${company.events.length ? company.events.map((item) => `<div class="reader-event"><strong>${formatDate(item.event_date)} · ${escapeHtml(item.display_title)}</strong><p>${escapeHtml(item.summary)}</p></div>`).join("") : `<div class="reader-event"><p>暂无关联事件。</p></div>`}</div>`;
    $("#company-modal").classList.add("open");
  } catch (error) { toast(error.message, "error"); }
}

async function refreshAll() {
  [state.dashboard, state.events, state.companies] = await Promise.all([
    api("/api/dashboard"), api("/api/events"), api("/api/companies"),
  ]);
  renderOverview();
  if ($("#view-database").classList.contains("active")) renderDatabase();
  if ($("#view-daily").classList.contains("active")) loadDailyReport();
}

function bindEvents() {
  $$(".nav-item").forEach((button) => button.addEventListener("click", () => switchView(button.dataset.view)));
  $$("[data-go]").forEach((button) => button.addEventListener("click", () => switchView(button.dataset.go)));
  $("#trend-segment").addEventListener("change", (event) => renderTrend(event.target.value));
  $("#refresh-report").addEventListener("click", loadDailyReport);
  $("#report-date").addEventListener("change", loadDailyReport);
  $("#open-entry").addEventListener("click", () => openEntry());
  $$('[data-open-entry]').forEach((button) => button.addEventListener("click", () => openEntry(state.currentTable === "events" || state.currentTable === "companies" ? "event" : state.currentTable)));
  $$('[data-close-modal]').forEach((button) => button.addEventListener("click", closeEntry));
  $("#entry-modal").addEventListener("click", (event) => { if (event.target === event.currentTarget) closeEntry(); });
  $("#entry-type").addEventListener("change", renderEntryFields);
  $("#entry-form").addEventListener("submit", submitEntry);
  $$('[data-close-company]').forEach((button) => button.addEventListener("click", () => $("#company-modal").classList.remove("open")));
  $("#company-modal").addEventListener("click", (event) => { if (event.target === event.currentTarget) event.currentTarget.classList.remove("open"); });
  $$(".database-tabs button").forEach((button) => button.addEventListener("click", async () => {
    $$(".database-tabs button").forEach((item) => item.classList.remove("active"));
    button.classList.add("active");
    state.currentTable = button.dataset.table;
    $("#table-search").value = "";
    $("#category-filter").value = "";
    await renderDatabase();
  }));
  $("#table-search").addEventListener("input", renderDatabase);
  $("#category-filter").addEventListener("change", renderDatabase);
  $("#global-search").addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      switchView("database");
      state.currentTable = "events";
      $("#table-search").value = event.currentTarget.value;
      $$(".database-tabs button").forEach((item) => item.classList.toggle("active", item.dataset.table === "events"));
      renderDatabase();
    }
  });
  document.addEventListener("keydown", (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") { event.preventDefault(); $("#global-search").focus(); }
    if (event.key === "Escape") { closeEntry(); $("#company-modal").classList.remove("open"); }
  });
  $$(".coverage-list button").forEach((button) => button.addEventListener("click", () => {
    switchView("database"); state.currentTable = "companies"; $("#table-search").value = button.dataset.segment;
    $$(".database-tabs button").forEach((item) => item.classList.toggle("active", item.dataset.table === "companies")); renderDatabase();
  }));
  $$("[data-report-filter]").forEach((button) => button.addEventListener("click", () => {
    $$("[data-report-filter]").forEach((item) => item.classList.remove("active")); button.classList.add("active"); state.reportFilter = button.dataset.reportFilter; loadReports();
  }));
  $$("[data-generate]").forEach((button) => button.addEventListener("click", async () => {
    const original = button.textContent; button.disabled = true; button.textContent = "正在生成…";
    try { await api("/api/reports/generate", { method: "POST", body: JSON.stringify({ type: button.dataset.generate, date: state.dashboard.as_of }) }); await loadReports(); toast("研究报告已生成并归档"); }
    catch (error) { toast(error.message, "error"); }
    finally { button.disabled = false; button.textContent = original; }
  }));
}

async function init() {
  bindEvents();
  try {
    await refreshAll();
    $("#report-date").value = state.dashboard.as_of;
  } catch (error) {
    toast(`系统初始化失败：${error.message}`, "error");
    $("#kpi-grid").innerHTML = empty("无法连接研究数据库", error.message);
  }
}

document.addEventListener("DOMContentLoaded", init);

