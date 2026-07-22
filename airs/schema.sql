PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS companies (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    name_en TEXT DEFAULT '',
    ticker TEXT DEFAULT '',
    country TEXT NOT NULL,
    segment TEXT NOT NULL,
    positioning TEXT DEFAULT '',
    products TEXT DEFAULT '[]',
    catalysts TEXT DEFAULT '[]',
    risks TEXT DEFAULT '[]',
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS sources (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    tier INTEGER NOT NULL CHECK (tier BETWEEN 1 AND 5),
    kind TEXT NOT NULL,
    base_url TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS research_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_date TEXT NOT NULL,
    title TEXT NOT NULL,
    summary TEXT NOT NULL,
    category TEXT NOT NULL,
    impact_level INTEGER NOT NULL CHECK (impact_level BETWEEN 1 AND 3),
    stars INTEGER NOT NULL CHECK (stars BETWEEN 1 AND 5),
    direction INTEGER NOT NULL DEFAULT 0 CHECK (direction BETWEEN -1 AND 1),
    rumor INTEGER NOT NULL DEFAULT 0 CHECK (rumor IN (0, 1)),
    source_name TEXT NOT NULL,
    source_url TEXT DEFAULT '',
    source_tier INTEGER NOT NULL CHECK (source_tier BETWEEN 1 AND 5),
    companies TEXT DEFAULT '[]',
    affected_segments TEXT DEFAULT '[]',
    rationale TEXT DEFAULT '',
    impact TEXT DEFAULT '',
    logic_change INTEGER NOT NULL DEFAULT 0 CHECK (logic_change IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_events_date ON research_events(event_date DESC);
CREATE INDEX IF NOT EXISTS idx_events_category ON research_events(category);

CREATE TABLE IF NOT EXISTS capex_records (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    company TEXT NOT NULL,
    period TEXT NOT NULL,
    amount_usd_bn REAL,
    yoy_pct REAL,
    guidance_low_usd_bn REAL,
    guidance_high_usd_bn REAL,
    source_name TEXT NOT NULL,
    source_url TEXT DEFAULT '',
    notes TEXT DEFAULT '',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(company, period, source_url)
);

CREATE TABLE IF NOT EXISTS gpu_orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    buyer TEXT NOT NULL,
    supplier TEXT NOT NULL,
    order_date TEXT NOT NULL,
    product TEXT DEFAULT '',
    quantity TEXT DEFAULT '',
    amount_cny_bn REAL,
    source_name TEXT NOT NULL,
    source_url TEXT DEFAULT '',
    impact TEXT DEFAULT '',
    rumor INTEGER NOT NULL DEFAULT 0 CHECK (rumor IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS compute_projects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_name TEXT NOT NULL,
    province TEXT NOT NULL,
    city TEXT NOT NULL,
    announced_date TEXT NOT NULL,
    compute_p REAL,
    investment_cny_bn REAL,
    status TEXT NOT NULL,
    operator TEXT DEFAULT '',
    source_name TEXT NOT NULL,
    source_url TEXT DEFAULT '',
    notes TEXT DEFAULT '',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(project_name, announced_date)
);

CREATE TABLE IF NOT EXISTS index_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    score_date TEXT NOT NULL,
    segment TEXT NOT NULL,
    score REAL NOT NULL CHECK (score BETWEEN 1 AND 5),
    delta REAL NOT NULL DEFAULT 0,
    reason TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(score_date, segment)
);

CREATE TABLE IF NOT EXISTS risks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_date TEXT NOT NULL,
    title TEXT NOT NULL,
    category TEXT NOT NULL,
    severity INTEGER NOT NULL CHECK (severity BETWEEN 1 AND 5),
    status TEXT NOT NULL DEFAULT '监控中',
    detail TEXT NOT NULL,
    source_url TEXT DEFAULT '',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS upcoming_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_date TEXT NOT NULL,
    event_time TEXT DEFAULT '',
    title TEXT NOT NULL,
    category TEXT NOT NULL,
    importance INTEGER NOT NULL CHECK (importance BETWEEN 1 AND 5),
    status TEXT NOT NULL DEFAULT '待发生',
    source_url TEXT DEFAULT '',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    report_type TEXT NOT NULL CHECK (report_type IN ('daily', 'weekly', 'monthly')),
    period_start TEXT NOT NULL,
    period_end TEXT NOT NULL,
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    generated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(report_type, period_start, period_end)
);

