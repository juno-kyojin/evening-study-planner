"""Những phần cần khi chạy cho nhiều người: email, cấu hình, sao lưu."""

import sqlite3
import time
from datetime import date

import pytest
from conftest import client, mailer

from moi_toi.app import Settings
from moi_toi.db import Database

CRED = {"email": "an@vidu.vn", "password": "matkhau-dai"}


# --- đặt lại mật khẩu ---


def test_reset_password_by_email(make, smtp):
    app = make(mailer=mailer(smtp), url="https://moitoi.vidu.vn")
    with client(app) as c, client(app) as other:
        c.post("/api/register", json=CRED)
        assert other.post("/api/forgot", json={"email": "AN@vidu.vn"}).json() == {"ok": True}
        token = smtp.link()
        mail = smtp.mails[0]
        assert mail["To"] == "an@vidu.vn" and "Đặt lại mật khẩu" in mail["Subject"]
        assert "https://moitoi.vidu.vn/app#/dat-lai/" in mail.get_content()
        new = {"token": token, "password": "matkhau-moi-tinh"}
        assert other.post("/api/reset", json=new).json()["user"]["email"] == "an@vidu.vn"
        assert other.get("/api/plan").status_code == 200
        assert c.get("/api/plan").status_code == 401  # máy cũ bị đăng xuất
        assert other.post("/api/reset", json=new).status_code == 422  # chỉ dùng được một lần
        assert c.post("/api/login", json=CRED).status_code == 401
        assert c.post("/api/login", json={**CRED, "password": "matkhau-moi-tinh"}).status_code == 200


def test_unknown_email_gets_the_same_answer_and_no_mail(make, smtp):
    with client(make(mailer=mailer(smtp), url="https://x.vn")) as c:
        assert c.post("/api/forgot", json={"email": "la@vidu.vn"}).json() == {"ok": True}
        time.sleep(0.2)
        assert smtp.mails == []


def test_new_link_cancels_the_old_one_and_links_expire(make, smtp, monkeypatch):
    app = make(mailer=mailer(smtp), url="https://x.vn")
    with client(app) as c:
        c.post("/api/register", json=CRED)
        c.post("/api/forgot", json={"email": CRED["email"]})
        c.post("/api/forgot", json={"email": CRED["email"]})
        old, new = smtp.link(0), smtp.link(1)
        assert c.post("/api/reset", json={"token": old, "password": "matkhau-moi"}).status_code == 422
        real = time.time
        monkeypatch.setattr("moi_toi.auth.time.time", lambda: real() + 3700)
        assert c.post("/api/reset", json={"token": new, "password": "matkhau-moi"}).status_code == 422


def test_forgot_is_limited_per_email(make, smtp):
    with client(make(mailer=mailer(smtp), url="https://x.vn")) as c:
        c.post("/api/register", json=CRED)
        for _ in range(6):
            assert c.post("/api/forgot", json={"email": CRED["email"]}).status_code == 200
        time.sleep(0.2)
        assert len(smtp.mails) == 3


def test_mail_failure_does_not_break_the_request(make):
    from moi_toi.mail import Mailer

    with client(make(mailer=Mailer("127.0.0.1", 1, "a@b.vn", security="none"), url="https://x.vn")) as c:
        c.post("/api/register", json=CRED)
        assert c.post("/api/forgot", json={"email": CRED["email"]}).status_code == 200


def test_mail_settings_need_a_public_address(monkeypatch):
    monkeypatch.setenv("MOITOI_SMTP_HOST", "smtp.vidu.vn")
    monkeypatch.delenv("MOITOI_URL", raising=False)
    with pytest.raises(ValueError, match="MOITOI_URL"):
        Settings.from_env()
    monkeypatch.setenv("MOITOI_URL", "https://moitoi.vidu.vn/")
    assert Settings.from_env().url == "https://moitoi.vidu.vn"


# --- sao lưu ---


def test_daily_backups_rotate(tmp_path):
    db = Database(tmp_path / "a.db")
    folder = tmp_path / "backup"
    for day in range(1, 21):
        assert db.daily_backup(folder, date(2027, 1, day)) is not None
    assert db.daily_backup(folder, date(2027, 1, 20)) is None
    names = sorted(p.name for p in folder.iterdir())
    assert len(names) == 14 and names[0] == "moitoi-2027-01-07.db" and names[-1] == "moitoi-2027-01-20.db"


def test_running_app_backs_up_and_backup_restores(make, tmp_path):
    app = make(backup=str(tmp_path / "bk"))
    with app.state.db.transaction() as con:
        con.execute(
            "INSERT INTO users(email,name,tz,created) VALUES('a@b.vn','','Asia/Ho_Chi_Minh','2026-12-28')"
        )
    with client(app) as c:
        for _ in range(100):
            if files := list((tmp_path / "bk").glob("*.db")):
                break
            time.sleep(0.05)
        assert c.get("/api/health").status_code == 200
    assert [f.name for f in files] == ["moitoi-2026-12-28.db"]
    restored = Database(files[0])
    with restored.connect() as con:
        assert con.execute("SELECT email FROM users").fetchone()[0] == "a@b.vn"


def test_broken_copy_never_replaces_a_good_backup(tmp_path, monkeypatch):
    db = Database(tmp_path / "a.db")
    good = tmp_path / "b.db"
    db.backup(good)
    size = good.stat().st_size
    monkeypatch.setattr(
        sqlite3, "connect", lambda *a, **k: (_ for _ in ()).throw(sqlite3.DatabaseError("hỏng"))
    )
    with pytest.raises(sqlite3.DatabaseError):
        db.backup(good)
    assert good.stat().st_size == size


def test_smtp_security_typo_is_refused(monkeypatch):
    monkeypatch.setenv("MOITOI_SMTP_HOST", "smtp.vidu.vn")
    monkeypatch.setenv("MOITOI_URL", "https://x.vn")
    for value, want in (("STARTTLS", "starttls"), (" SSL ", "ssl")):
        monkeypatch.setenv("MOITOI_SMTP_SECURITY", value)
        assert Settings.from_env().mailer.security == want
    monkeypatch.setenv("MOITOI_SMTP_SECURITY", "tls")
    with pytest.raises(ValueError, match="MOITOI_SMTP_SECURITY"):
        Settings.from_env()


def test_changing_password_cancels_reset_links(make, smtp):
    with client(make(mailer=mailer(smtp), url="https://x.vn")) as c:
        c.post("/api/register", json=CRED)
        c.post("/api/forgot", json={"email": CRED["email"]})
        token = smtp.link()
        c.patch("/api/me", json={"password": "matkhau-khac", "old_password": CRED["password"]})
        assert c.post("/api/reset", json={"token": token, "password": "ke-trom-dat"}).status_code == 422


def test_database_of_another_version_is_left_alone(tmp_path):
    path = tmp_path / "moi-hon.db"
    con = sqlite3.connect(path)
    con.executescript("CREATE TABLE a(x); PRAGMA user_version=99;")
    con.close()
    with pytest.raises(sqlite3.DatabaseError, match="bản Mỗi Tối khác"):
        Database(path)
    con = sqlite3.connect(path)
    assert con.execute("PRAGMA user_version").fetchone()[0] == 99
    con.close()
