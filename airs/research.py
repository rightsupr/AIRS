import json
from calendar import monthrange
from datetime import date, datetime, timedelta

from .db import SEGMENTS, rows_to_dicts


CATEGORY_SEGMENTS = {
    "CapEx": SEGMENTS,
    "国产算力": ["国产GPU", "AI服务器", "交换机"],
    "GPU": ["国产GPU", "AI服务器"],
    "AI服务器": ["AI服务器"],
    "高速互联": ["交换机", "CPO"],
    "HBM/存储": ["HBM", "存储"],
    "半导体设备": ["半导体设备"],
    "政策": ["国产GPU", "AI服务器", "半导体设备"],
}

SOURCE_LABELS = {5: "★★★★★", 4: "★★★★☆", 3: "★★★☆☆", 2: "★★☆☆☆", 1: "★☆☆☆☆"}
LEVEL_LABELS = {1: "一级消息", 2: "二级消息", 3: "三级消息"}


def clamp(value, low=1.0, high=5.0):
    return max(low, min(high, value))


def loads(value, fallback=None):
    if fallback is None:
        fallback = []
    if value in (None, ""):
        return fallback
    if isinstance(value, (list, dict)):
        return value
    try:
        return json.loads(value)
    except (TypeError, json.JSONDecodeError):
        return fallback


def event_dict(row):
    item = dict(row)
    item["rumor"] = bool(item["rumor"])
    item["logic_change"] = bool(item["logic_change"])
    item["companies"] = loads(item.get("companies"))
    item["affected_segments"] = loads(item.get("affected_segments"))
    item["source_stars"] = SOURCE_LABELS.get(item["source_tier"], "")
    item["level_label"] = LEVEL_LABELS.get(item["impact_level"], "")
    item["display_title"] = f"【传闻】{item['title']}" if item["rumor"] else item["title"]
    return item


def company_dict(row):
    item = dict(row)
    for field in ("products", "catalysts", "risks"):
        item[field] = loads(item.get(field))
    return item


def calculate_scores(connection, as_of=None, persist=True):
    as_of_date = date.fromisoformat(as_of) if isinstance(as_of, str) else (as_of or date.today())
    since = (as_of_date - timedelta(days=89)).isoformat()
    rows = connection.execute(
        """SELECT * FROM research_events
           WHERE event_date BETWEEN ? AND ?
           ORDER BY event_date DESC, stars DESC""",
        (since, as_of_date.isoformat()),
    ).fetchall()
    events = [event_dict(row) for row in rows]
    active_risks = rows_to_dicts(
        connection.execute(
            "SELECT * FROM risks WHERE event_date <= ? AND status != '已解除' ORDER BY severity DESC",
            (as_of_date.isoformat(),),
        ).fetchall()
    )
    previous_date = (as_of_date - timedelta(days=1)).isoformat()
    previous_rows = connection.execute(
        """SELECT segment, score FROM index_history
           WHERE score_date = (SELECT MAX(score_date) FROM index_history WHERE score_date <= ?)""",
        (previous_date,),
    ).fetchall()
    previous = {row["segment"]: row["score"] for row in previous_rows}

    result = []
    impact_weights = {1: 0.42, 2: 0.20, 3: 0.06}
    for segment in SEGMENTS:
        score = 3.0
        explanations = []
        for event in events:
            affected = event["affected_segments"] or CATEGORY_SEGMENTS.get(event["category"], [])
            if segment not in affected or event["direction"] == 0:
                continue
            event_day = date.fromisoformat(event["event_date"])
            age = max(0, (as_of_date - event_day).days)
            recency = max(0.18, 1 - age / 105)
            confidence = (0.55 + event["source_tier"] * 0.09) * (0.45 if event["rumor"] else 1)
            contribution = impact_weights[event["impact_level"]] * event["direction"] * recency * confidence
            score += contribution
            if abs(contribution) >= 0.08:
                prefix = "+" if contribution > 0 else "−"
                explanations.append((abs(contribution), f"{prefix} {event['display_title']}"))

        for risk in active_risks:
            if risk["category"] in (segment, "全产业链", "CapEx"):
                penalty = risk["severity"] * 0.035
                score -= penalty
                explanations.append((penalty, f"− 风险：{risk['title']}"))

        score = round(clamp(score), 1)
        old_score = previous.get(segment, 3.0)
        delta = round(score - old_score, 1)
        explanations.sort(reverse=True, key=lambda value: value[0])
        reason = "；".join(text for _, text in explanations[:3]) or "暂无新增有效证据，维持系统基线"
        item = {"segment": segment, "score": score, "delta": delta, "reason": reason}
        result.append(item)
        if persist:
            connection.execute(
                """INSERT INTO index_history (score_date, segment, score, delta, reason)
                   VALUES (?, ?, ?, ?, ?)
                   ON CONFLICT(score_date, segment) DO UPDATE SET
                     score=excluded.score, delta=excluded.delta, reason=excluded.reason""",
                (as_of_date.isoformat(), segment, score, delta, reason),
            )
    return result


def _logic_summary(events):
    changed = [event for event in events if event["logic_change"]]
    if not changed:
        return {"changed": False, "text": "产业逻辑没有变化。"}
    evidence = "；".join(event["display_title"] for event in changed[:2])
    return {"changed": True, "text": f"产业逻辑发生变化：{evidence}。"}


def generate_daily_report(connection, report_date=None, persist=True):
    report_day = date.fromisoformat(report_date) if isinstance(report_date, str) else (report_date or date.today())
    rows = connection.execute(
        "SELECT * FROM research_events WHERE event_date = ? ORDER BY impact_level, stars DESC, id DESC",
        (report_day.isoformat(),),
    ).fetchall()
    events = [event_dict(row) for row in rows]
    grouped = {str(level): [item for item in events if item["impact_level"] == level] for level in (1, 2, 3)}
    scores = calculate_scores(connection, report_day, persist=persist)
    risks = rows_to_dicts(
        connection.execute(
            """SELECT * FROM risks WHERE event_date <= ? AND status != '已解除'
               ORDER BY severity DESC, event_date DESC LIMIT 8""",
            (report_day.isoformat(),),
        ).fetchall()
    )
    tomorrow = report_day + timedelta(days=1)
    upcoming = rows_to_dicts(
        connection.execute(
            """SELECT * FROM upcoming_events WHERE event_date BETWEEN ? AND ?
               ORDER BY event_date, event_time, importance DESC""",
            (report_day.isoformat(), tomorrow.isoformat()),
        ).fetchall()
    )
    report = {
        "report_type": "daily",
        "date": report_day.isoformat(),
        "title": f"AI产业链作战室 · {report_day.strftime('%Y.%m.%d')}",
        "levels": grouped,
        "scores": scores,
        "risks": risks,
        "upcoming": upcoming,
        "logic_summary": _logic_summary(events),
        "evidence_status": "已纳入有效证据" if events else "暂无足够证据支持新的产业判断。",
        "generated_at": datetime.now().isoformat(timespec="seconds"),
    }
    if persist:
        connection.execute(
            """INSERT INTO reports (report_type, period_start, period_end, title, content, generated_at)
               VALUES ('daily', ?, ?, ?, ?, ?)
               ON CONFLICT(report_type, period_start, period_end) DO UPDATE SET
                 title=excluded.title, content=excluded.content, generated_at=excluded.generated_at""",
            (
                report_day.isoformat(),
                report_day.isoformat(),
                report["title"],
                json.dumps(report, ensure_ascii=False),
                report["generated_at"],
            ),
        )
    return report


def generate_period_report(connection, report_type, anchor=None, persist=True):
    anchor_date = date.fromisoformat(anchor) if isinstance(anchor, str) else (anchor or date.today())
    if report_type == "weekly":
        start = anchor_date - timedelta(days=anchor_date.weekday())
        end = start + timedelta(days=6)
        label = f"AIRS产业周报 · {start.isoformat()}—{end.isoformat()}"
    elif report_type == "monthly":
        start = anchor_date.replace(day=1)
        end = anchor_date.replace(day=monthrange(anchor_date.year, anchor_date.month)[1])
        label = f"AIRS产业月报 · {anchor_date.strftime('%Y年%m月')}"
    else:
        raise ValueError("report_type 必须是 weekly 或 monthly")

    rows = connection.execute(
        """SELECT * FROM research_events WHERE event_date BETWEEN ? AND ?
           ORDER BY impact_level, event_date DESC, stars DESC""",
        (start.isoformat(), min(end, anchor_date).isoformat()),
    ).fetchall()
    events = [event_dict(row) for row in rows]
    scores = calculate_scores(connection, min(end, anchor_date), persist=persist)
    category_counts = {}
    for event in events:
        category_counts[event["category"]] = category_counts.get(event["category"], 0) + 1
    report = {
        "report_type": report_type,
        "period_start": start.isoformat(),
        "period_end": end.isoformat(),
        "title": label,
        "key_events": [event for event in events if event["impact_level"] == 1],
        "catalysts": [event for event in events if event["impact_level"] == 2],
        "noise_count": len([event for event in events if event["impact_level"] == 3]),
        "category_counts": category_counts,
        "scores": scores,
        "logic_summary": _logic_summary(events),
        "evidence_status": "已形成阶段判断" if events else "暂无足够证据支持新的阶段判断。",
        "generated_at": datetime.now().isoformat(timespec="seconds"),
    }
    if persist:
        connection.execute(
            """INSERT INTO reports (report_type, period_start, period_end, title, content, generated_at)
               VALUES (?, ?, ?, ?, ?, ?)
               ON CONFLICT(report_type, period_start, period_end) DO UPDATE SET
                 title=excluded.title, content=excluded.content, generated_at=excluded.generated_at""",
            (report_type, start.isoformat(), end.isoformat(), label, json.dumps(report, ensure_ascii=False), report["generated_at"]),
        )
    return report


def dashboard_payload(connection, as_of=None):
    as_of_date = date.fromisoformat(as_of) if isinstance(as_of, str) else (as_of or date.today())
    scores = calculate_scores(connection, as_of_date, persist=True)
    start = (as_of_date - timedelta(days=13)).isoformat()
    history_rows = connection.execute(
        """SELECT score_date, segment, score FROM index_history
           WHERE score_date BETWEEN ? AND ? ORDER BY score_date, segment""",
        (start, as_of_date.isoformat()),
    ).fetchall()
    history = {segment: [] for segment in SEGMENTS}
    for row in history_rows:
        history[row["segment"]].append({"date": row["score_date"], "score": row["score"]})

    latest_events = [
        event_dict(row)
        for row in connection.execute(
            "SELECT * FROM research_events WHERE event_date <= ? ORDER BY event_date DESC, impact_level, stars DESC LIMIT 12",
            (as_of_date.isoformat(),),
        ).fetchall()
    ]
    risks = rows_to_dicts(
        connection.execute(
            "SELECT * FROM risks WHERE status != '已解除' ORDER BY severity DESC, event_date DESC LIMIT 6"
        ).fetchall()
    )
    upcoming = rows_to_dicts(
        connection.execute(
            "SELECT * FROM upcoming_events WHERE event_date >= ? ORDER BY event_date, importance DESC LIMIT 6",
            (as_of_date.isoformat(),),
        ).fetchall()
    )
    counts = {
        "companies": connection.execute("SELECT COUNT(*) FROM companies").fetchone()[0],
        "events": connection.execute("SELECT COUNT(*) FROM research_events").fetchone()[0],
        "capex": connection.execute("SELECT COUNT(*) FROM capex_records").fetchone()[0],
        "gpu_orders": connection.execute("SELECT COUNT(*) FROM gpu_orders").fetchone()[0],
        "compute_p": connection.execute("SELECT COALESCE(SUM(compute_p), 0) FROM compute_projects").fetchone()[0],
    }
    return {
        "as_of": as_of_date.isoformat(),
        "scores": scores,
        "history": history,
        "latest_events": latest_events,
        "risks": risks,
        "upcoming": upcoming,
        "counts": counts,
        "logic_summary": _logic_summary([event for event in latest_events if event["event_date"] == as_of_date.isoformat()]),
    }

