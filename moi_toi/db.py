"""SQLite: lược đồ, kết nối và nâng cấp."""

import sqlite3
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import date
from pathlib import Path

# Bản đã phát hành thì không sửa, chỉ thêm bước mới ở cuối.
MIGRATIONS = [
    """
    CREATE TABLE users(
      id INTEGER PRIMARY KEY, email TEXT UNIQUE COLLATE NOCASE, pw TEXT, name TEXT NOT NULL,
      tz TEXT NOT NULL, created TEXT NOT NULL, onboarded INTEGER NOT NULL DEFAULT 0,
      ics_token TEXT UNIQUE, demo INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE logins(
      token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
      expires INTEGER NOT NULL);
    CREATE INDEX logins_user ON logins(user_id);
    CREATE TABLE goals(
      id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
      icon TEXT NOT NULL, name TEXT NOT NULL, color INTEGER NOT NULL, minutes INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','paused')),
      target REAL, exam_date TEXT, cert_date TEXT, valid_months INTEGER,
      ref TEXT);  -- mã do trình duyệt đặt cho môn mới, để gửi lại không tạo trùng
    CREATE INDEX goals_user ON goals(user_id);
    CREATE TABLE topics(
      id INTEGER PRIMARY KEY, goal_id INTEGER NOT NULL REFERENCES goals ON DELETE CASCADE,
      section TEXT NOT NULL, title TEXT NOT NULL, done TEXT);
    CREATE INDEX topics_goal ON topics(goal_id);
    CREATE TABLE scores(
      id INTEGER PRIMARY KEY, goal_id INTEGER NOT NULL REFERENCES goals ON DELETE CASCADE,
      date TEXT NOT NULL, score REAL NOT NULL, note TEXT NOT NULL DEFAULT '');
    CREATE INDEX scores_goal ON scores(goal_id, date);
    CREATE TABLE slots(
      id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
      weekday INTEGER NOT NULL, start INTEGER NOT NULL, "end" INTEGER NOT NULL,
      buffer INTEGER NOT NULL DEFAULT 0);
    CREATE INDEX slots_user ON slots(user_id);
    CREATE TABLE blocks(
      id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
      goal_id INTEGER NOT NULL REFERENCES goals ON DELETE CASCADE,
      weekday INTEGER NOT NULL, start INTEGER NOT NULL, minutes INTEGER NOT NULL);
    CREATE INDEX blocks_user ON blocks(user_id);
    -- AUTOINCREMENT: mã buổi học không dùng lại, để trang mở từ trước không sửa nhầm buổi khác.
    CREATE TABLE study(
      id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
      goal_id INTEGER NOT NULL REFERENCES goals ON DELETE CASCADE,
      date TEXT NOT NULL, start INTEGER NOT NULL, minutes INTEGER NOT NULL,
      kind TEXT NOT NULL DEFAULT 'plan' CHECK(kind IN ('plan','makeup','extra')),
      status TEXT NOT NULL DEFAULT 'planned' CHECK(status IN ('planned','done','skipped')),
      actual INTEGER, note TEXT NOT NULL DEFAULT '', moved INTEGER NOT NULL DEFAULT 0,
      topic_id INTEGER REFERENCES topics ON DELETE SET NULL,
      makes_up INTEGER REFERENCES study ON DELETE SET NULL,
      slot_date TEXT, slot_start INTEGER);  -- chỗ ban đầu trong lịch tuần, giữ nguyên khi dời buổi
    CREATE INDEX study_user ON study(user_id, date);
    CREATE INDEX study_slot ON study(user_id, slot_date);
    CREATE INDEX study_goal ON study(goal_id);
    CREATE INDEX study_topic ON study(topic_id) WHERE topic_id IS NOT NULL;
    CREATE INDEX study_makes_up ON study(makes_up) WHERE makes_up IS NOT NULL;
    CREATE INDEX blocks_goal ON blocks(goal_id);
    CREATE TABLE weeks(
      user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE, monday TEXT NOT NULL,
      PRIMARY KEY(user_id, monday)) WITHOUT ROWID;
    CREATE TABLE breaks(
      id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
      start TEXT NOT NULL, "end" TEXT NOT NULL, label TEXT NOT NULL);
    CREATE INDEX breaks_user ON breaks(user_id);
    CREATE TABLE resets(
      token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
      expires INTEGER NOT NULL);
    CREATE INDEX resets_user ON resets(user_id);
    """,
]


def in_memory() -> sqlite3.Connection:
    """Cơ sở dữ liệu trống trong bộ nhớ, dùng để tính số liệu mẫu."""
    con = sqlite3.connect(":memory:", isolation_level=None, check_same_thread=False)
    con.row_factory = sqlite3.Row
    for script in MIGRATIONS:
        con.executescript(script)
    return con


class Database:
    """Mỗi yêu cầu mở một kết nối riêng.

    FastAPI có thể chạy các bước của cùng một yêu cầu ở nhiều luồng khác nhau, lần lượt
    chứ không đồng thời, nên kết nối phải được phép đổi luồng.
    """

    def __init__(self, path: str | Path):
        self.path = str(path)
        Path(self.path).parent.mkdir(parents=True, exist_ok=True)
        with self.connect() as con:
            con.execute("PRAGMA journal_mode=WAL")
            version = con.execute("PRAGMA user_version").fetchone()[0]
        if version > len(MIGRATIONS):
            raise sqlite3.DatabaseError(f"{self.path} thuộc một bản Mỗi Tối khác.")
        for n, script in enumerate(MIGRATIONS[version:], version + 1):
            with self.connect() as con:
                con.execute("PRAGMA foreign_keys=OFF")  # dựng lại bảng mà không xoá lây bảng khác
                con.executescript(f"BEGIN; {script}; PRAGMA user_version={n}; COMMIT;")
                if con.execute("PRAGMA foreign_key_check").fetchone():
                    raise sqlite3.IntegrityError(f"Nâng cấp cơ sở dữ liệu bước {n} làm hỏng liên kết.")

    @contextmanager
    def connect(self) -> Iterator[sqlite3.Connection]:
        con = sqlite3.connect(self.path, timeout=10, isolation_level=None, check_same_thread=False)
        con.row_factory = sqlite3.Row
        con.execute("PRAGMA foreign_keys=ON")
        con.execute("PRAGMA synchronous=NORMAL")
        try:
            yield con
        finally:
            con.close()

    @contextmanager
    def transaction(self) -> Iterator[sqlite3.Connection]:
        with self.connect() as con:
            con.execute("BEGIN IMMEDIATE")
            try:
                yield con
            except BaseException:
                con.execute("ROLLBACK")
                raise
            con.execute("COMMIT")

    def backup(self, target: str | Path) -> None:
        """Chép cơ sở dữ liệu đang chạy, kiểm tra bản chép rồi mới đặt đúng tên."""
        target = Path(target)
        target.parent.mkdir(parents=True, exist_ok=True)
        part = target.with_name(target.name + ".part")
        with self.connect() as con:
            dst = sqlite3.connect(part)
            try:
                con.backup(dst)
                if dst.execute("PRAGMA quick_check").fetchone()[0] != "ok":
                    raise sqlite3.DatabaseError("Bản sao lưu bị hỏng.")
            finally:
                dst.close()
        part.replace(target)

    def daily_backup(self, folder: str | Path, today: date, keep: int = 14) -> Path | None:
        """Mỗi ngày một bản, giữ `keep` bản mới nhất. Trả về None nếu hôm nay đã có."""
        target = Path(folder) / f"moitoi-{today.isoformat()}.db"
        if target.exists():
            return None
        self.backup(target)
        for old in sorted(Path(folder).glob("moitoi-????-??-??.db"))[:-keep]:
            old.unlink()
        return target
