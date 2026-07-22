import json
from datetime import date
from pathlib import Path

from flask import Flask, jsonify, render_template, request

from .db import database, init_db, rows_to_dicts
from .research import (
    company_dict,
    dashboard_payload,
    event_dict,
    generate_daily_report,
    generate_period_report,
)


ROOT = Path(__file__).resolve().parents[1]


def create_app(test_config=None):
    app = Flask(
        __name__,
        template_folder=str(ROOT / "templates"),
        static_folder=str(ROOT / "static"),
    )
    app.config.update(JSON_AS_ASCII=False)
    if test_config:
        app.config.update(test_config)
    init_db()

    @app.get("/")
    def index():
        return render_template("index.html")

    @app.get("/api/health")
    def health():
        return jsonify({"status": "ok", "service": "AIRS", "date": date.today().isoformat()})

    @app.get("/api/dashboard")
    def dashboard():
        with database() as connection:
            return jsonify(dashboard_payload(connection, request.args.get("date")))

    @app.get("/api/events")
    def list_events():
        conditions = []
        values = []
        for key in ("category", "event_date"):
            if request.args.get(key):
                conditions.append(f"{key} = ?")
                values.append(request.args[key])
        if request.args.get("level"):
            conditions.append("impact_level = ?")
            values.append(int(request.args["level"]))
        if request.args.get("q"):
            conditions.append("(title LIKE ? OR summary LIKE ? OR companies LIKE ?)")
            needle = f"%{request.args['q']}%"
            values.extend([needle, needle, needle])
        where = " WHERE " + " AND ".join(conditions) if conditions else ""
        with database() as connection:
            rows = connection.execute(
                f"SELECT * FROM research_events{where} ORDER BY event_date DESC, impact_level, id DESC LIMIT 300",
                values,
            ).fetchall()
            return jsonify([event_dict(row) for row in rows])

    @app.post("/api/events")
    def create_event():
        payload = request.get_json(force=True)
        required = ["event_date", "title", "summary", "category", "impact_level", "stars", "source_name", "source_tier"]
        missing = [field for field in required if payload.get(field) in (None, "")]
        if missing:
            return jsonify({"error": f"缺少字段：{', '.join(missing)}"}), 400
        rumor = bool(payload.get("rumor", False))
        if rumor and not payload.get("title", "").startswith("【传闻】"):
            payload["title"] = payload["title"].removeprefix("【传闻】").strip()
        affected = payload.get("affected_segments", [])
        companies = payload.get("companies", [])
        with database() as connection:
            cursor = connection.execute(
                """INSERT INTO research_events
                (event_date, title, summary, category, impact_level, stars, direction, rumor,
                 source_name, source_url, source_tier, companies, affected_segments, rationale,
                 impact, logic_change)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    payload["event_date"], payload["title"], payload["summary"], payload["category"],
                    int(payload["impact_level"]), int(payload["stars"]), int(payload.get("direction", 0)),
                    int(rumor), payload["source_name"], payload.get("source_url", ""), int(payload["source_tier"]),
                    json.dumps(companies, ensure_ascii=False), json.dumps(affected, ensure_ascii=False),
                    payload.get("rationale", ""), payload.get("impact", ""), int(bool(payload.get("logic_change", False))),
                ),
            )
            row = connection.execute("SELECT * FROM research_events WHERE id = ?", (cursor.lastrowid,)).fetchone()
            generate_daily_report(connection, payload["event_date"], persist=True)
            return jsonify(event_dict(row)), 201

    @app.get("/api/companies")
    def list_companies():
        segment = request.args.get("segment")
        with database() as connection:
            if segment:
                rows = connection.execute("SELECT * FROM companies WHERE segment = ? ORDER BY name", (segment,)).fetchall()
            else:
                rows = connection.execute("SELECT * FROM companies ORDER BY segment, name").fetchall()
            return jsonify([company_dict(row) for row in rows])

    @app.get("/api/companies/<int:company_id>")
    def get_company(company_id):
        with database() as connection:
            row = connection.execute("SELECT * FROM companies WHERE id = ?", (company_id,)).fetchone()
            if row is None:
                return jsonify({"error": "公司不存在"}), 404
            company = company_dict(row)
            company["events"] = [
                event_dict(event)
                for event in connection.execute(
                    "SELECT * FROM research_events WHERE companies LIKE ? ORDER BY event_date DESC LIMIT 30",
                    (f'%"{company["name"]}"%',),
                ).fetchall()
            ]
            return jsonify(company)

    @app.get("/api/reports")
    def list_reports():
        report_type = request.args.get("type")
        with database() as connection:
            if report_type:
                rows = connection.execute(
                    "SELECT * FROM reports WHERE report_type = ? ORDER BY period_end DESC", (report_type,)
                ).fetchall()
            else:
                rows = connection.execute("SELECT * FROM reports ORDER BY period_end DESC").fetchall()
            result = []
            for row in rows:
                item = dict(row)
                item["content"] = json.loads(item["content"])
                result.append(item)
            return jsonify(result)

    @app.get("/api/reports/daily")
    def daily_report():
        report_date = request.args.get("date", date.today().isoformat())
        with database() as connection:
            return jsonify(generate_daily_report(connection, report_date, persist=True))

    @app.post("/api/reports/generate")
    def generate_report():
        payload = request.get_json(silent=True) or {}
        report_type = payload.get("type", "daily")
        anchor = payload.get("date", date.today().isoformat())
        with database() as connection:
            if report_type == "daily":
                report = generate_daily_report(connection, anchor, persist=True)
            else:
                report = generate_period_report(connection, report_type, anchor, persist=True)
            return jsonify(report), 201

    register_database_routes(app)

    @app.errorhandler(ValueError)
    def bad_value(error):
        return jsonify({"error": str(error)}), 400

    return app


def register_database_routes(app):
    resources = {
        "capex": {
            "table": "capex_records",
            "order": "period DESC, company",
            "fields": ["company", "period", "amount_usd_bn", "yoy_pct", "guidance_low_usd_bn", "guidance_high_usd_bn", "source_name", "source_url", "notes"],
            "required": ["company", "period", "source_name"],
        },
        "gpu-orders": {
            "table": "gpu_orders",
            "order": "order_date DESC, id DESC",
            "fields": ["buyer", "supplier", "order_date", "product", "quantity", "amount_cny_bn", "source_name", "source_url", "impact", "rumor"],
            "required": ["buyer", "supplier", "order_date", "source_name"],
        },
        "compute-projects": {
            "table": "compute_projects",
            "order": "announced_date DESC, id DESC",
            "fields": ["project_name", "province", "city", "announced_date", "compute_p", "investment_cny_bn", "status", "operator", "source_name", "source_url", "notes"],
            "required": ["project_name", "province", "city", "announced_date", "status", "source_name"],
        },
        "risks": {
            "table": "risks",
            "order": "severity DESC, event_date DESC",
            "fields": ["event_date", "title", "category", "severity", "status", "detail", "source_url"],
            "required": ["event_date", "title", "category", "severity", "detail"],
        },
        "upcoming": {
            "table": "upcoming_events",
            "order": "event_date, event_time, importance DESC",
            "fields": ["event_date", "event_time", "title", "category", "importance", "status", "source_url"],
            "required": ["event_date", "title", "category", "importance"],
        },
    }

    @app.route("/api/data/<resource>", methods=["GET", "POST"])
    def database_resource(resource):
        config = resources.get(resource)
        if config is None:
            return jsonify({"error": "未知数据表"}), 404
        with database() as connection:
            if request.method == "GET":
                rows = connection.execute(
                    f"SELECT * FROM {config['table']} ORDER BY {config['order']} LIMIT 500"
                ).fetchall()
                return jsonify(rows_to_dicts(rows))

            payload = request.get_json(force=True)
            missing = [field for field in config["required"] if payload.get(field) in (None, "")]
            if missing:
                return jsonify({"error": f"缺少字段：{', '.join(missing)}"}), 400
            fields = config["fields"]
            placeholders = ", ".join("?" for _ in fields)
            values = [int(bool(payload.get(field))) if field == "rumor" else payload.get(field, "") for field in fields]
            cursor = connection.execute(
                f"INSERT INTO {config['table']} ({', '.join(fields)}) VALUES ({placeholders})", values
            )
            row = connection.execute(f"SELECT * FROM {config['table']} WHERE id = ?", (cursor.lastrowid,)).fetchone()
            return jsonify(dict(row)), 201

