# -*- coding: utf-8 -*-
"""
mysql_store.py —— 世界存档（MySQL / SQLite 降级）
================================================================
存什么：AI 生成过的世界、用户收藏的作品、时间与来源。
特点：要长期保留、要能列表查询，所以走关系库。

降级策略：没有配置 MySQL 时用本地 SQLite，表结构与 SQL 尽量保持一致，
这样从"本地开发"切到"云上 RDS"只需要改一个连接串。
"""
import json
import os
import sqlite3
import time


DDL_SQLITE = """
CREATE TABLE IF NOT EXISTS worlds (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    story TEXT DEFAULT '',
    source TEXT DEFAULT 'ai',
    world_json TEXT NOT NULL,
    created_at TEXT NOT NULL
)
"""

# 迁移脚本目录：RDS 表结构变更一律以 .sql 文件提交到此处，
# 启动时按文件名升序执行，已执行版本记录在 schema_migrations 表，保证幂等。
MIGRATIONS_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "migrations")


def _split_sql(text):
    """按分号拆分多条 DDL 语句并过滤空段。本项目 DDL 简单，无需处理存储过程。"""
    return [stmt.strip() for stmt in text.split(";") if stmt.strip()]


def _apply_migrations(conn):
    """对 MySQL 执行 migrations 目录下尚未执行过的 .sql，并登记版本。"""
    os.makedirs(MIGRATIONS_DIR, exist_ok=True)
    now = time.strftime("%Y-%m-%d %H:%M:%S")
    with conn.cursor() as cur:
        cur.execute(
            "CREATE TABLE IF NOT EXISTS schema_migrations ("
            "version VARCHAR(128) PRIMARY KEY, applied_at DATETIME NOT NULL)")
        cur.execute("SELECT version FROM schema_migrations")
        applied = {row[0] for row in cur.fetchall()}
        for name in sorted(os.listdir(MIGRATIONS_DIR)):
            if not name.endswith(".sql") or name in applied:
                continue
            with open(os.path.join(MIGRATIONS_DIR, name), "r", encoding="utf-8") as f:
                sql = f.read()
            for stmt in _split_sql(sql):
                cur.execute(stmt)
            cur.execute(
                "INSERT INTO schema_migrations (version, applied_at) VALUES (%s, %s)",
                (name, now))
            print("[storage] 已应用迁移脚本：%s" % name)


def _parse_mysql_url(url):
    """mysql://user:pass@host:3306/dbname -> dict"""
    from urllib.parse import urlparse
    u = urlparse(url)
    return {
        "host": u.hostname or "127.0.0.1",
        "port": u.port or 3306,
        "user": u.username or "root",
        "password": u.password or "",
        "db": (u.path or "/petverse").lstrip("/"),
    }


class ArchiveStore:
    def __init__(self, url="", sqlite_path=""):
        self.url = url
        self.kind = "sqlite"
        self._conn = None
        self._err = ""
        self.sqlite_path = sqlite_path or os.path.join(
            os.path.expanduser("~"), ".petverse", "petverse.db")

        if url:
            try:
                import pymysql
                c = _parse_mysql_url(url)
                self._conn = pymysql.connect(
                    host=c["host"], port=c["port"], user=c["user"],
                    password=c["password"], database=c["db"],
                    charset="utf8mb4", autocommit=True, connect_timeout=5)
                self.kind = "mysql"
                _apply_migrations(self._conn)
                return
            except Exception as e:
                self._err = "%s: %s" % (type(e).__name__, e)
                print("[storage] MySQL 不可用，降级到 SQLite：%s" % self._err)

        os.makedirs(os.path.dirname(self.sqlite_path), exist_ok=True)
        self._conn = sqlite3.connect(self.sqlite_path, check_same_thread=False)
        self._conn.execute(DDL_SQLITE)
        self._conn.commit()

    # ---------------- 写入 ----------------
    def save_world(self, title, story, world, source="ai"):
        now = time.strftime("%Y-%m-%d %H:%M:%S")
        payload = json.dumps(world, ensure_ascii=False)
        if self.kind == "mysql":
            with self._conn.cursor() as cur:
                cur.execute(
                    "INSERT INTO worlds (title, story, source, world_json, created_at) "
                    "VALUES (%s,%s,%s,%s,%s)", (title, story, source, payload, now))
                return {"id": cur.lastrowid, "created_at": now}
        cur = self._conn.execute(
            "INSERT INTO worlds (title, story, source, world_json, created_at) "
            "VALUES (?,?,?,?,?)", (title, story, source, payload, now))
        self._conn.commit()
        return {"id": cur.lastrowid, "created_at": now}

    # ---------------- 查询 ----------------
    def list_worlds(self, limit=20):
        limit = max(1, min(100, int(limit)))
        sql = "SELECT id, title, story, source, created_at FROM worlds ORDER BY id DESC LIMIT %d" % limit
        if self.kind == "mysql":
            with self._conn.cursor() as cur:
                cur.execute(sql)
                rows = cur.fetchall()
        else:
            rows = self._conn.execute(sql).fetchall()
        return [{"id": r[0], "title": r[1], "story": r[2], "source": r[3], "created_at": str(r[4])}
                for r in rows]

    def get_world(self, wid):
        if self.kind == "mysql":
            with self._conn.cursor() as cur:
                cur.execute("SELECT id, title, world_json FROM worlds WHERE id=%s", (wid,))
                row = cur.fetchone()
        else:
            row = self._conn.execute(
                "SELECT id, title, world_json FROM worlds WHERE id=?", (wid,)).fetchone()
        if not row:
            return None
        return {"id": row[0], "title": row[1], "world": json.loads(row[2])}

    def count(self):
        if self.kind == "mysql":
            with self._conn.cursor() as cur:
                cur.execute("SELECT COUNT(*) FROM worlds")
                return cur.fetchone()[0]
        return self._conn.execute("SELECT COUNT(*) FROM worlds").fetchone()[0]

    def health(self):
        try:
            n = self.count()
            return {"ok": True, "backend": self.kind, "worlds": n,
                    "detail": ("" if self.kind == "mysql" else
                               "未配置 MySQL 或连接失败，运行在 SQLite 降级模式" +
                               (("：" + self._err) if self._err else ""))}
        except Exception as e:
            return {"ok": False, "backend": self.kind, "error": str(e)}
