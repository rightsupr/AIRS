import tempfile
import unittest
from datetime import date
from pathlib import Path

from airs import db
from airs.app import create_app


class AirsApiTest(unittest.TestCase):
    def setUp(self):
        self.tempdir = tempfile.TemporaryDirectory()
        self.original_path = db.DB_PATH
        db.DB_PATH = Path(self.tempdir.name) / "test.db"
        self.app = create_app({"TESTING": True})
        self.client = self.app.test_client()

    def tearDown(self):
        db.DB_PATH = self.original_path
        self.tempdir.cleanup()

    def test_health_and_seeded_companies(self):
        self.assertEqual(self.client.get("/api/health").status_code, 200)
        companies = self.client.get("/api/companies").get_json()
        self.assertGreaterEqual(len(companies), 20)
        self.assertTrue(any(company["name"] == "英伟达" for company in companies))

    def test_event_updates_report_and_score(self):
        today = date.today().isoformat()
        payload = {
            "event_date": today,
            "title": "验证用产业订单",
            "summary": "这是测试数据库中的结构化证据。",
            "category": "GPU",
            "impact_level": 1,
            "stars": 5,
            "direction": 1,
            "rumor": False,
            "source_name": "公司公告/财报",
            "source_tier": 5,
            "source_url": "https://example.com/official",
            "companies": ["华为"],
            "affected_segments": ["国产GPU"],
            "rationale": "半年以上订单能见度验证。",
            "impact": "提高国产 GPU 景气判断。",
            "logic_change": True,
        }
        response = self.client.post("/api/events", json=payload)
        self.assertEqual(response.status_code, 201)

        report = self.client.get(f"/api/reports/daily?date={today}").get_json()
        self.assertEqual(len(report["levels"]["1"]), 1)
        self.assertTrue(report["logic_summary"]["changed"])
        gpu_score = next(item for item in report["scores"] if item["segment"] == "国产GPU")
        self.assertGreater(gpu_score["score"], 3.0)

    def test_rumor_is_explicitly_labeled(self):
        payload = {
            "event_date": date.today().isoformat(),
            "title": "未经确认的扩产信息",
            "summary": "测试传闻标识。",
            "category": "HBM/存储",
            "impact_level": 2,
            "stars": 3,
            "direction": 1,
            "rumor": True,
            "source_name": "一般来源",
            "source_tier": 2,
        }
        response = self.client.post("/api/events", json=payload)
        self.assertEqual(response.status_code, 201)
        self.assertTrue(response.get_json()["display_title"].startswith("【传闻】"))

    def test_all_structured_databases_accept_records(self):
        today = date.today().isoformat()
        cases = [
            ("capex", {"company": "测试云厂商", "period": "2026Q2", "source_name": "公司财报"}),
            ("gpu-orders", {"buyer": "测试采购方", "supplier": "测试供应商", "order_date": today, "source_name": "公司公告"}),
            ("compute-projects", {"project_name": "测试智算中心", "province": "上海", "city": "上海", "announced_date": today, "status": "规划", "source_name": "政府公告"}),
            ("risks", {"event_date": today, "title": "测试风险", "category": "全产业链", "severity": 3, "detail": "测试风险说明"}),
            ("upcoming", {"event_date": today, "title": "测试发布会", "category": "发布会", "importance": 4}),
        ]
        for resource, payload in cases:
            with self.subTest(resource=resource):
                self.assertEqual(self.client.post(f"/api/data/{resource}", json=payload).status_code, 201)
                self.assertEqual(len(self.client.get(f"/api/data/{resource}").get_json()), 1)

    def test_weekly_and_monthly_reports(self):
        for report_type in ("weekly", "monthly"):
            response = self.client.post(
                "/api/reports/generate",
                json={"type": report_type, "date": date.today().isoformat()},
            )
            self.assertEqual(response.status_code, 201)
            self.assertEqual(response.get_json()["report_type"], report_type)


if __name__ == "__main__":
    unittest.main()

