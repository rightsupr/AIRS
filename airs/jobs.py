"""AIRS 周期性研究任务入口。

每天执行一次会生成当日日报；周日额外生成周报；月末额外生成月报。
"""

import argparse
import json
from calendar import monthrange
from datetime import date

from .db import database, init_db
from .research import generate_daily_report, generate_period_report


def run_cycle(anchor=None, force_all=False):
    run_date = date.fromisoformat(anchor) if isinstance(anchor, str) else (anchor or date.today())
    generated = []
    init_db()
    with database() as connection:
        daily = generate_daily_report(connection, run_date, persist=True)
        generated.append({"type": "daily", "title": daily["title"]})

        if force_all or run_date.weekday() == 6:
            weekly = generate_period_report(connection, "weekly", run_date, persist=True)
            generated.append({"type": "weekly", "title": weekly["title"]})

        last_day = monthrange(run_date.year, run_date.month)[1]
        if force_all or run_date.day == last_day:
            monthly = generate_period_report(connection, "monthly", run_date, persist=True)
            generated.append({"type": "monthly", "title": monthly["title"]})
    return generated


def main():
    parser = argparse.ArgumentParser(description="生成 AIRS 日报、周报与月报")
    parser.add_argument("--date", help="研究日期，格式 YYYY-MM-DD")
    parser.add_argument("--all", action="store_true", help="同时生成日报、周报和月报")
    args = parser.parse_args()
    print(json.dumps(run_cycle(args.date, args.all), ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()

