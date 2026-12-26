"""Dòng lệnh: chạy máy chủ và các việc quản trị."""

import argparse
import os
import sys
from datetime import UTC, date, datetime, timedelta

from . import auth, service
from .app import Settings, create_app
from .db import Database


def main(argv: list[str] | None = None) -> int:
    for stream in (sys.stdout, sys.stderr):  # cửa sổ lệnh Windows có thể không in được tiếng Việt
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", errors="replace")
    p = argparse.ArgumentParser(prog="moi_toi", description=__doc__)
    sub = p.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("serve", help="chạy web")
    s.add_argument("--host", default="127.0.0.1")
    s.add_argument("--port", type=int, default=8600)
    s.add_argument(
        "--proxy",
        default=os.environ.get("MOITOI_PROXY", ""),
        help="địa chỉ của proxy ngược, chỉ tin X-Forwarded-For từ đây, ví dụ 127.0.0.1",
    )
    s = sub.add_parser("reset-password", help="đặt lại mật khẩu, in ra mật khẩu tạm")
    s.add_argument("email")
    s = sub.add_parser("backup", help="sao lưu cơ sở dữ liệu khi web đang chạy")
    s.add_argument("file")
    sub.add_parser("clean", help="xoá khách bỏ dở và tài khoản mẫu quá 7 ngày")
    a = p.parse_args(argv)

    cfg = Settings.from_env()
    if a.cmd == "serve":
        import uvicorn

        print(f"Mỗi Tối đang chạy: http://{a.host}:{a.port}")
        uvicorn.run(
            create_app(cfg),
            host=a.host,
            port=a.port,
            log_level="warning",
            proxy_headers=bool(a.proxy),
            forwarded_allow_ips=a.proxy or None,
        )
        return 0

    # Gõ nhầm chỗ mà tạo ra một cơ sở dữ liệu trống thì mọi câu trả lời đều sai.
    if not os.path.exists(cfg.db):
        print(f"Không có cơ sở dữ liệu ở {cfg.db}. Đặt MOITOI_DB như lúc chạy web.", file=sys.stderr)
        return 1
    print(f"Cơ sở dữ liệu: {cfg.db}", file=sys.stderr)
    db, today = Database(cfg.db), datetime.now(UTC).date()
    try:
        return admin(a, db, today)
    except ValueError as e:
        print(e, file=sys.stderr)
        return 1


def admin(a: argparse.Namespace, db: Database, today: date) -> int:
    if a.cmd == "backup":
        db.backup(a.file)
        print("Đã sao lưu:", a.file)
        return 0
    with db.transaction() as con:

        def find(email: str) -> int:
            row = con.execute("SELECT id FROM users WHERE email=?", (email,)).fetchone()
            if row is None:
                raise ValueError("Không có tài khoản này.")
            return row["id"]

        if a.cmd == "reset-password":
            import secrets

            uid, temp = find(a.email), secrets.token_urlsafe(9)
            con.execute("UPDATE users SET pw=? WHERE id=?", (auth.hash_password(temp), uid))
            auth.close_others(con, uid, None)
            print("Mật khẩu tạm:", temp)
        elif a.cmd == "clean":
            print("Đã xoá:", service.drop_empty_guests(con, today - timedelta(days=7)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
