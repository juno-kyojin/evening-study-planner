# Mỗi Tối

[English](README.md)

Web xếp lịch học cho người đi làm, chỉ rảnh buổi tối và cuối tuần. Bạn khai giờ rảnh và tự đặt các môn đang học. Mỗi Tối xếp buổi nào học môn nào, theo dõi tiến độ và nhắc khi nên bù bài.

![Lịch tuần với dữ liệu mẫu](docs/tuan.png)

## Có gì

- **Lịch tự xếp quanh giờ rảnh.** Kéo thả để dời buổi. Khoảng giữa ngày bạn đi làm được gấp gọn.
- **Môn học do bạn đặt.** Tên, biểu tượng, chủ đề, điểm mục tiêu và ngày thi đều tự nhập. Dán được cả mục lục sách vào làm danh sách chủ đề.
- **Không dồn nợ.** Lỡ một buổi thì bù vào khung dự phòng. Lỡ nhiều thì cho qua.
- **Đồng hồ học.** Tải lại trang hay học qua nửa đêm vẫn đếm đúng.
- **Tiến độ.** Số giờ mỗi tuần, các buổi đã giữ được, điểm đề thử, hạn chứng chỉ.
- **Lịch Việt Nam.** Có âm lịch và nút nghỉ Tết.
- **Lịch trên điện thoại.** Buổi học hiện trong Google Calendar hoặc lịch iPhone, nhắc trước 10 phút.

Dùng ngay không cần tài khoản. Muốn mở trên máy khác thì lưu bằng email.

## Chạy thử

Cần [uv](https://docs.astral.sh/uv/). Giao diện đã dựng sẵn nên không cần Node.

```bash
git clone https://github.com/juno-kyojin/evening-study-planner.git
cd evening-study-planner
uv sync
uv run moi-toi serve
```

Mở http://127.0.0.1:8600. Dữ liệu nằm ở `data/moitoi.db`. Trên Windows, sau `uv sync` có thể bấm đúp `chay.cmd`.

## Kiểm thử

```bash
uv run pytest -n 6
```

Bộ test gồm phần lõi, API, thao tác ngẫu nhiên nhiều tuần liền, và các luồng dùng trên Chrome thật: máy tính, điện thoại, nền tối, chữ phóng to, khả năng tiếp cận (axe) và mất mạng. Máy không có Chrome thì phần trình duyệt tự bỏ qua.

## Cấu trúc

Máy chủ dùng Python, FastAPI và SQLite. Giao diện dùng React, TypeScript, Tailwind, Radix, Recharts và dnd-kit.

| Tệp | Việc |
|---|---|
| `moi_toi/planner.py` | Xếp môn vào khung giờ, không phụ thuộc gì khác |
| `moi_toi/stats.py` | Đánh giá điểm thử, mốc chứng chỉ |
| `moi_toi/lunar.py` | Âm lịch và ngày Tết |
| `moi_toi/service.py` | Nghiệp vụ: lịch, buổi học, học bù, tiến độ, lịch điện thoại |
| `moi_toi/auth.py` | Mật khẩu, phiên đăng nhập, giới hạn số lần thử |
| `moi_toi/app.py` | Địa chỉ HTTP và kiểm tra dữ liệu vào |
| `moi_toi/db.py` | SQLite, nâng cấp lược đồ, sao lưu |
| `moi_toi/mail.py` | Gửi email đặt lại mật khẩu |
| `ui/src/` | Mã nguồn giao diện |
| `moi_toi/web/` | Giao diện đã dựng từ `ui/`. Đừng sửa tay |

### Lịch được xếp thế nào

Khung từ 2,5 giờ được cắt làm hai, khung ngắn hơn giữ một môn. Thuật toán giao buổi dài nhất cho môn còn thiếu giờ nhất, rồi đổi hoặc hoán vị từng buổi chừng nào tổng sai lệch còn giảm. Sai lệch gồm số giờ lệch so với mong muốn, học trùng môn trong một ngày và học một môn hai ngày liền. Cùng đầu vào luôn cho cùng lịch.

## Sửa giao diện

Cần Node 22 trở lên. Chạy máy chủ Python trước, rồi:

```bash
cd ui
npm install
npm run dev      # xem thay đổi ngay khi sửa
npm run build    # kiểm tra kiểu, dựng và ghi vào moi_toi/web
npm test
```

## Cấu hình

Chạy cho riêng mình thì không cần đặt gì. Mở cho người khác dùng thì xem [TRIEN-KHAI.md](TRIEN-KHAI.md).

| Biến môi trường | Ý nghĩa |
|---|---|
| `MOITOI_DB` | Đường dẫn cơ sở dữ liệu |
| `MOITOI_BACKUP` | Thư mục sao lưu hằng ngày, mặc định là `backup` cạnh cơ sở dữ liệu |
| `MOITOI_SECURE=1` | Cookie chỉ gửi qua HTTPS. Bắt buộc khi có tên miền |
| `MOITOI_PROXY` | Địa chỉ của proxy ngược, ví dụ `127.0.0.1` |
| `MOITOI_URL` | Địa chỉ công khai, dùng trong email |
| `MOITOI_CONTACT` | Địa chỉ liên hệ hiện ở trang Riêng tư |
| `MOITOI_SMTP_HOST`, `_PORT`, `_USER`, `_PASSWORD`, `_FROM`, `_SECURITY` | Máy chủ gửi email đặt lại mật khẩu |

Chỉ chạy một tiến trình, vì giới hạn số lần thử và hàng đợi ghi nằm trong bộ nhớ.

## Chưa có

- Thông báo đẩy. Hiện nhắc giờ học qua lịch điện thoại.
- Chưa chạy thử trên máy chủ thật, `Dockerfile` cũng chưa dựng thử.

## Giấy phép

[MIT](LICENSE). Những phần của bên khác giữ giấy phép riêng:

- Phông chữ Hanken Grotesk: SIL OFL 1.1, xem `ui/public/font-OFL.txt`
- Biểu tượng Phosphor: MIT
- axe-core, chỉ dùng khi test: MPL 2.0
