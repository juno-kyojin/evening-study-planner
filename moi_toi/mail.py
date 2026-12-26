"""Gửi email qua một máy chủ SMTP bất kỳ. Chưa cấu hình thì tính năng email tự ẩn."""

import logging
import smtplib
import ssl
from dataclasses import dataclass
from email.message import EmailMessage

log = logging.getLogger("moi_toi.mail")


@dataclass(frozen=True)
class Mailer:
    host: str
    port: int
    sender: str
    user: str = ""
    password: str = ""
    security: str = "starttls"  # starttls, ssl, hoặc none khi thử trên máy mình

    def send(self, to: str, subject: str, text: str) -> None:
        msg = EmailMessage()
        msg["From"], msg["To"], msg["Subject"] = self.sender, to, subject
        msg["Auto-Submitted"] = "auto-generated"
        msg.set_content(text)
        tls = ssl.create_default_context()
        if self.security == "ssl":
            server = smtplib.SMTP_SSL(self.host, self.port, timeout=20, context=tls)
        else:
            server = smtplib.SMTP(self.host, self.port, timeout=20)
        with server:
            if self.security == "starttls":
                server.starttls(context=tls)
            if self.user:
                server.login(self.user, self.password)
            server.send_message(msg)

    def send_quietly(self, to: str, subject: str, text: str) -> None:
        """Dùng ở nền: lỗi được ghi lại, không kèm địa chỉ người nhận."""
        try:
            self.send(to, subject, text)
        except (OSError, smtplib.SMTPException) as e:
            log.error("Không gửi được email: %s", type(e).__name__)


def reset_text(link: str) -> str:
    return (
        "Chào bạn,\n\n"
        "Có người vừa yêu cầu đặt lại mật khẩu Mỗi Tối cho email này. "
        "Mở liên kết dưới đây để đặt mật khẩu mới. Liên kết dùng được một lần, trong một giờ:\n\n"
        f"{link}\n\n"
        "Nếu không phải bạn, hãy bỏ qua email này. Mật khẩu cũ vẫn giữ nguyên.\n"
    )
