from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from moi_toi.app import Settings, create_app

H = {"x-moitoi": "1"}


class Clock:
    """Đồng hồ chỉnh tay. Mặc định 21:00 thứ Hai 28/12/2026, giờ Việt Nam."""

    def __init__(self):
        self.at = datetime(2026, 12, 28, 14, 0, tzinfo=UTC)

    def __call__(self):
        return self.at

    def days(self, n):
        self.at += timedelta(days=n)


@pytest.fixture
def clock():
    return Clock()


@pytest.fixture
def make(tmp_path, clock):
    def build(**kw):
        return create_app(Settings(db=str(tmp_path / "t.db"), now=clock, **kw))

    return build


@pytest.fixture
def app(make):
    return make()


def client(app):
    return TestClient(app, headers=H)


@pytest.fixture
def api(app):
    with client(app) as c:
        assert c.post("/api/guest", json={}).status_code == 200
        yield c


# --- trình duyệt thật ---


class Live:
    """Máy chủ thật trong một luồng, dùng chung đồng hồ chỉnh tay."""

    def __init__(self, folder, **kw):
        import socket
        import threading
        import time

        import uvicorn

        self.clock = Clock()
        self.app = create_app(Settings(db=str(folder / "live.db"), now=self.clock, **kw))
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            port = s.getsockname()[1]
        self.server = uvicorn.Server(uvicorn.Config(self.app, port=port, log_level="error"))
        self.thread = threading.Thread(target=self.server.run, daemon=True)
        self.thread.start()
        while not self.server.started:
            time.sleep(0.02)
        self.url = f"http://127.0.0.1:{port}"

    def stop(self):
        self.server.should_exit = True
        self.thread.join(10)


class FakeSmtp:
    """Máy chủ SMTP tối giản chạy trong một luồng, giữ lại các thư đã nhận."""

    def __init__(self):
        import email
        import email.policy
        import socketserver
        import threading

        self.mails = mails = []

        class Handler(socketserver.StreamRequestHandler):
            def handle(self):
                self.wfile.write(b"220 test\r\n")
                while line := self.rfile.readline():
                    word = line[:4].upper()
                    if word == b"DATA":
                        self.wfile.write(b"354 go\r\n")
                        data = b""
                        while (part := self.rfile.readline()) != b".\r\n":
                            data += part
                        mails.append(email.message_from_bytes(data, policy=email.policy.default))
                    self.wfile.write(b"221 bye\r\n" if word == b"QUIT" else b"250 ok\r\n")
                    if word == b"QUIT":
                        return

        self.server = socketserver.ThreadingTCPServer(("127.0.0.1", 0), Handler)
        self.server.daemon_threads = True
        self.port = self.server.server_address[1]
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def link(self, n=-1, wait=5):
        """Mã trong liên kết của thư thứ n."""
        import re
        import time

        end = time.time() + wait
        while time.time() < end and not self.mails:
            time.sleep(0.02)
        return re.search(r"#/dat-lai/(\S+)", self.mails[n].get_content()).group(1)


@pytest.fixture
def smtp():
    fake = FakeSmtp()
    yield fake
    fake.server.shutdown()
    fake.server.server_close()


def mailer(smtp):
    from moi_toi.mail import Mailer

    return Mailer("127.0.0.1", smtp.port, "Mỗi Tối <moitoi@vidu.vn>", security="none")
