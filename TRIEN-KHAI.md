# Đưa Mỗi Tối lên máy chủ

Hướng dẫn cho một máy ảo Ubuntu hoặc Debian nhỏ, có tên miền đã trỏ về máy. Các bước này **chưa được chạy thử trên máy chủ thật**, vì máy phát triển là Windows. Hãy thử với một tên miền phụ trước.

## 1. Cài đặt

Trên máy phát triển, đóng gói:

```powershell
uv build --wheel
```

Chép tệp trong `dist/` lên máy chủ, rồi trên máy chủ:

```bash
sudo useradd --system --home /opt/moi-toi moitoi
sudo mkdir -p /opt/moi-toi
sudo python3 -m venv /opt/moi-toi/venv          # cần Python 3.11 trở lên
sudo /opt/moi-toi/venv/bin/pip install moi_toi-0.3.0-py3-none-any.whl
```

## 2. Cấu hình

1. Chép `deploy/moi-toi.env.example` thành `/etc/moi-toi.env`, điền giá trị, rồi `sudo chmod 600 /etc/moi-toi.env`.
2. Chép `deploy/moi-toi.service` vào `/etc/systemd/system/`, rồi `sudo systemctl enable --now moi-toi`.
3. Cài Caddy, chép `deploy/Caddyfile` vào `/etc/caddy/Caddyfile`, đổi tên miền, rồi `sudo systemctl reload caddy`.
4. Cài lệnh quản trị: `sudo install -m 755 deploy/moi-toi-admin /usr/local/bin/`. Luôn dùng `sudo moi-toi-admin ...` trên máy chủ, vì gọi thẳng `moi-toi` sẽ không đọc được cấu hình.
5. Chỉ mở cổng 80 và 443. Không mở 8600 ra ngoài.

Kiểm tra: `https://ten-mien/api/health` phải trả về `{"ok":true,...}`.

## 3. Email

Dùng SMTP của bất kỳ nhà cung cấp nào. Cấu hình SPF và DKIM cho tên miền theo hướng dẫn của họ, nếu không thư dễ vào mục rác. Thử bằng nút Quên mật khẩu với tài khoản của bạn.

## 4. Sao lưu

Mỗi ngày ứng dụng tự chép một bản vào thư mục `backup` cạnh cơ sở dữ liệu và giữ 14 bản. Bản đó vẫn nằm trên cùng máy, nên **phải chép thêm ra nơi khác**, ví dụ bằng `rclone` hoặc `rsync` chạy hằng ngày.

Khôi phục: dừng dịch vụ, xoá `moitoi.db-wal` và `moitoi.db-shm`, chép bản sao lưu đè lên `moitoi.db`, rồi chạy lại. Hãy thử khôi phục một lần trước khi có người dùng.

## 5. Cập nhật

Sao lưu trước bằng `sudo moi-toi-admin backup /var/lib/moi-toi/truoc-cap-nhat.db`. Chép bản đóng gói mới lên, chạy `sudo /opt/moi-toi/venv/bin/pip install --force-reinstall --no-deps <tệp .whl>` (chỉ `--upgrade` thì pip bỏ qua bản cùng số phiên bản), rồi `sudo systemctl restart moi-toi`. Cơ sở dữ liệu tự nâng cấp khi khởi động.

## Dùng Docker

`Dockerfile` có sẵn nhưng chưa dựng thử. Đặt `MOITOI_PROXY` là địa chỉ mạng của container chạy proxy, và gắn ổ đĩa vào `/data`.
