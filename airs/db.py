import json
import sqlite3
from contextlib import contextmanager
from datetime import date, timedelta
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = ROOT / "data"
DB_PATH = DATA_DIR / "airs.db"
SCHEMA_PATH = Path(__file__).with_name("schema.sql")

SEGMENTS = ["国产GPU", "AI服务器", "交换机", "CPO", "HBM", "存储", "半导体设备"]


def connect():
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    connection = sqlite3.connect(DB_PATH)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys = ON")
    return connection


@contextmanager
def database():
    connection = connect()
    try:
        yield connection
        connection.commit()
    except Exception:
        connection.rollback()
        raise
    finally:
        connection.close()


def rows_to_dicts(rows):
    return [dict(row) for row in rows]


def init_db():
    with database() as connection:
        connection.executescript(SCHEMA_PATH.read_text(encoding="utf-8"))
        seed_database(connection)


def seed_database(connection):
    company_count = connection.execute("SELECT COUNT(*) FROM companies").fetchone()[0]
    if company_count == 0:
        companies = [
            ("英伟达", "NVIDIA", "NVDA", "美国", "GPU", "全球 AI 加速计算平台核心供应商", ["GPU", "NVLink", "Spectrum-X", "CUDA"], ["新品放量", "云厂商资本开支"], ["出口限制", "客户自研芯片"]),
            ("AMD", "Advanced Micro Devices", "AMD", "美国", "GPU", "AI GPU 第二供应平台", ["Instinct GPU", "EPYC CPU", "ROCm"], ["MI 系列放量"], ["生态成熟度", "供应约束"]),
            ("华为", "Huawei", "", "中国", "国产GPU", "国产 AI 算力平台与系统生态核心", ["昇腾", "鲲鹏", "超节点"], ["国产替代", "政企算力建设"], ["先进制程供应", "生态迁移成本"]),
            ("海光信息", "Hygon", "688041.SH", "中国", "国产GPU", "国产 CPU/DCU 算力供应商", ["DCU", "服务器 CPU"], ["AI 订单增长"], ["研发进度", "供应链限制"]),
            ("寒武纪", "Cambricon", "688256.SH", "中国", "国产GPU", "国产 AI 芯片与加速卡供应商", ["思元系列", "加速卡"], ["产品迭代", "集群订单"], ["盈利兑现", "客户集中"]),
            ("工业富联", "Fii", "601138.SH", "中国", "AI服务器", "全球 AI 服务器制造与交付核心厂商", ["AI 服务器", "云网络设备"], ["GPU 平台升级", "大客户订单"], ["客户集中", "毛利率波动"]),
            ("浪潮信息", "Inspur", "000977.SZ", "中国", "AI服务器", "国内服务器与智算系统主要供应商", ["AI 服务器", "液冷", "算力集群"], ["国产算力建设"], ["上游芯片供应", "行业竞争"]),
            ("中科曙光", "Sugon", "603019.SH", "中国", "AI服务器", "高性能计算和智算中心系统供应商", ["服务器", "液冷", "算力服务"], ["智算中心项目"], ["项目回款", "供应限制"]),
            ("紫光股份", "Unisplendour", "000938.SZ", "中国", "交换机", "企业网与数据中心网络设备供应商", ["交换机", "路由器", "服务器"], ["高速交换机升级"], ["竞争加剧", "运营商投资波动"]),
            ("锐捷网络", "Ruijie Networks", "301165.SZ", "中国", "交换机", "数据中心交换机和企业网络供应商", ["数据中心交换机", "园区网"], ["800G 网络升级"], ["产品价格压力"]),
            ("中际旭创", "InnoLight", "300308.SZ", "中国", "CPO", "高速光模块全球核心供应商", ["800G 光模块", "1.6T 光模块"], ["1.6T 放量", "CPO 演进"], ["客户集中", "技术路线变化"]),
            ("新易盛", "Eoptolink", "300502.SZ", "中国", "CPO", "高速光模块主要供应商", ["800G 光模块", "1.6T 光模块"], ["海外需求增长"], ["贸易限制", "扩产节奏"]),
            ("天孚通信", "TFC", "300394.SZ", "中国", "CPO", "光器件与光引擎平台供应商", ["光引擎", "无源器件"], ["高速率升级", "CPO"], ["新产品良率", "客户认证"]),
            ("SK海力士", "SK hynix", "000660.KS", "韩国", "HBM", "全球 HBM 核心供应商", ["HBM3E", "HBM4", "DDR5"], ["HBM 扩产", "新代际认证"], ["资本开支过快", "良率"]),
            ("美光", "Micron", "MU", "美国", "HBM", "存储与 HBM 主要供应商", ["HBM", "DRAM", "NAND"], ["HBM 份额提升", "存储涨价"], ["周期反转", "认证进度"]),
            ("长鑫存储", "CXMT", "", "中国", "存储", "国产 DRAM 核心供应商", ["DDR", "LPDDR"], ["国产替代", "扩产"], ["设备限制", "技术代差"]),
            ("北方华创", "NAURA", "002371.SZ", "中国", "半导体设备", "国产半导体设备平台型供应商", ["刻蚀", "薄膜沉积", "清洗", "炉管"], ["先进制程验证", "国产替代"], ["验证周期", "下游扩产波动"]),
            ("中微公司", "AMEC", "688012.SH", "中国", "半导体设备", "刻蚀与薄膜设备核心供应商", ["刻蚀设备", "MOCVD", "薄膜设备"], ["先进制程份额提升"], ["研发投入", "出口管制"]),
            ("拓荆科技", "Piotech", "688072.SH", "中国", "半导体设备", "国产薄膜沉积设备供应商", ["PECVD", "ALD", "SACVD"], ["新品验证", "先进封装"], ["客户验证", "订单波动"]),
            ("华海清科", "Hwatsing", "688120.SH", "中国", "半导体设备", "国产 CMP 设备与耗材供应商", ["CMP", "减薄设备"], ["先进封装", "耗材放量"], ["新业务爬坡"]),
        ]
        connection.executemany(
            """INSERT INTO companies
            (name, name_en, ticker, country, segment, positioning, products, catalysts, risks)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            [row[:6] + tuple(json.dumps(value, ensure_ascii=False) for value in row[6:]) for row in companies],
        )

    source_count = connection.execute("SELECT COUNT(*) FROM sources").fetchone()[0]
    if source_count == 0:
        connection.executemany(
            "INSERT INTO sources (name, tier, kind, base_url) VALUES (?, ?, ?, ?)",
            [
                ("公司公告/财报", 5, "官方", ""),
                ("公司官方博客", 5, "官方", ""),
                ("政府公告", 5, "官方", ""),
                ("Reuters", 4, "国际媒体", "https://www.reuters.com"),
                ("Bloomberg", 4, "国际媒体", "https://www.bloomberg.com"),
                ("Financial Times", 4, "国际媒体", "https://www.ft.com"),
                ("TrendForce", 4, "产业研究", "https://www.trendforce.com"),
                ("SemiAnalysis", 4, "产业研究", "https://semianalysis.com"),
                ("财联社", 3, "国内媒体", "https://www.cls.cn"),
                ("证券时报", 3, "国内媒体", "https://www.stcn.com"),
                ("第一财经", 3, "国内媒体", "https://www.yicai.com"),
            ],
        )

    history_count = connection.execute("SELECT COUNT(*) FROM index_history").fetchone()[0]
    if history_count == 0:
        today = date.today()
        baseline = []
        for offset in range(13, -1, -1):
            score_date = (today - timedelta(days=offset)).isoformat()
            for segment in SEGMENTS:
                baseline.append((score_date, segment, 3.0, 0.0, "系统初始基线，待录入有效证据"))
        connection.executemany(
            "INSERT INTO index_history (score_date, segment, score, delta, reason) VALUES (?, ?, ?, ?, ?)",
            baseline,
        )

