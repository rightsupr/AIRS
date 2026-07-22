"""将 AIRS 核心数据库导出为便于备份和二次分析的 JSON 文件。"""

import argparse
import json
import sys
from datetime import datetime
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from airs.db import database, init_db, rows_to_dicts  # noqa: E402


TABLES = [
    "companies",
    "sources",
    "research_events",
    "capex_records",
    "gpu_orders",
    "compute_projects",
    "index_history",
    "risks",
    "upcoming_events",
    "reports",
]


def export(output_path):
    init_db()
    payload = {"exported_at": datetime.now().isoformat(timespec="seconds"), "schema_version": 1, "tables": {}}
    with database() as connection:
        for table in TABLES:
            payload["tables"][table] = rows_to_dicts(connection.execute(f"SELECT * FROM {table}").fetchall())
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    return output_path


def main():
    default = ROOT / "exports" / f"airs-{datetime.now().strftime('%Y%m%d-%H%M%S')}.json"
    parser = argparse.ArgumentParser(description="导出 AIRS 数据库")
    parser.add_argument("--output", type=Path, default=default, help="导出文件路径")
    args = parser.parse_args()
    result = export(args.output.resolve())
    print(f"已导出：{result}")


if __name__ == "__main__":
    main()

