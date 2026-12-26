"""Chạy ứng dụng thật trong Chrome, thao tác như người dùng."""

import json
import re
from datetime import date
from pathlib import Path

import pytest
from conftest import Live, mailer
from playwright.sync_api import Error, expect, sync_playwright

from moi_toi.stats import certificate

pytestmark = pytest.mark.e2e
AXE = (Path(__file__).parent / "axe.min.js").read_text(encoding="utf8")


@pytest.fixture(scope="session")
def chrome():
    with sync_playwright() as p:
        try:
            browser = p.chromium.launch(channel="chrome")
        except Error:
            pytest.skip("Máy này chưa có Chrome.")
        yield browser
        browser.close()


@pytest.fixture
def live(tmp_path, smtp):
    server = Live(tmp_path, mailer=mailer(smtp), url="http://dia-chi-that")
    yield server
    server.stop()


@pytest.fixture
def new_page(chrome, live):
    """Mọi trang mở ra đều phải sạch lỗi JavaScript và lỗi CSP."""
    problems, contexts = [], []

    def make(width=1280, height=860, scheme="light", **kw):
        kw.setdefault("reduced_motion", "reduce")
        ctx = chrome.new_context(
            base_url=live.url, viewport={"width": width, "height": height}, color_scheme=scheme, **kw
        )
        contexts.append(ctx)
        page = ctx.new_page()
        page.set_default_timeout(8000)
        page.on("pageerror", lambda e: problems.append(str(e)))
        page.on(
            "console",
            lambda m: (
                problems.append(m.text)
                if m.type == "error" and "Failed to load resource" not in m.text
                else None
            ),
        )
        return page

    yield make
    for ctx in contexts:
        ctx.close()
    assert problems == []


@pytest.fixture
def page(new_page):
    return new_page()


def button(page, name, **kw):
    return page.get_by_role("button", name=name, **kw)


def name_subjects(page, *names):
    """Gõ tên các môn. Dòng đầu có sẵn, các dòng sau bấm Thêm môn."""
    page.goto("/app#/xep-lich")
    for i, name in enumerate(names):
        if i:
            button(page, "Thêm môn").click()
        page.get_by_label("Tên môn học").nth(i).fill(name)


def onboard(page, *names):
    name_subjects(page, *(names or ("Tiếng Anh", "Lập trình", "Thiết kế")))
    button(page, "Tiếp tục").click()
    button(page, "Tiếp tục").click()
    expect(button(page, "Dùng lịch này")).to_be_enabled()
    button(page, "Dùng lịch này").click()
    expect(page.get_by_role("heading", name="Lịch hôm nay")).to_be_visible()


def send(page, method, path, body):
    r = page.request.fetch(
        "/api" + path,
        method=method,
        data=json.dumps(body),
        headers={"x-moitoi": "1", "content-type": "application/json"},
    )
    assert r.ok, r.text()


def give_topics(page, count=5):
    for g in page.request.get("/api/plan").json()["goals"]:
        send(page, "POST", f"/goals/{g['id']}/topics", {"titles": [f"Bài {i + 1}" for i in range(count)]})


def demo(page):
    page.goto("/")
    button(page, "Xem lịch mẫu").click()
    expect(page.get_by_text("Đây là lịch mẫu.")).to_be_visible()


def pick_date(page, label, iso):
    """Mở lịch chọn ngày, đổi tháng năm bằng hộp chọn rồi bấm ngày."""
    y, m, d = map(int, iso.split("-"))
    page.get_by_label(label, exact=True).last.click()
    pop = page.locator("[data-radix-popper-content-wrapper]").last
    pop.locator("select").nth(1).select_option(str(y))
    pop.locator("select").nth(0).select_option(str(m - 1))
    pop.locator(f'[data-day="{iso}"]:not([data-outside]) button').click()
    expect(page.get_by_label(label, exact=True).last).to_have_text(f"{d}/{m}/{y}")


def choose(page, label, option):
    page.get_by_label(label, exact=True).last.click()
    page.get_by_role("option", name=option, exact=True).click()


# --- trang giới thiệu ---


def test_landing_is_readable_without_javascript(new_page):
    page = new_page(java_script_enabled=False)
    page.goto("/")
    expect(page.get_by_role("heading", level=1)).to_contain_text("Lịch học buổi tối")
    expect(page.get_by_role("link", name="Xếp lịch của tôi").first).to_be_visible()
    assert page.locator("meta[name=description]").get_attribute("content")


def test_landing_planner_is_live(page):
    page.goto("/")
    section = page.locator("#cach-dung")
    expect(section.locator("ol > li", has_text="Lập trình")).to_have_count(2)
    button(section, "Thứ Sáu").click()
    expect(section.locator("ol > li", has_text="Thứ Sáu")).not_to_contain_text("Nghỉ")
    for d in ("Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy", "Chủ nhật"):
        button(section, d).click()
    expect(section).to_contain_text("Cần ít nhất một khung giờ học")


def test_landing_numbers_match_the_server(page):
    page.goto("/")
    shown = page.locator("[data-verdict]")
    expect(shown).to_have_text("Còn thiếu 2,5")
    for want in ("Gần đủ, thêm một đề nữa", "Đủ sức đăng ký thi"):
        button(page, "Thêm điểm đề trước").click()
        expect(shown).to_have_text(want)
    for got in ("2027-01-31", "2028-02-29"):
        pick_date(page, "Ngày thi đạt", got)
        for months, label in ((24, "2 năm"), (36, "3 năm")):
            page.get_by_role("radio", name=label).click()
            c = certificate(date.fromisoformat(got), months, date.fromisoformat(got))
            days = [date.fromisoformat(c[k]) for k in ("got", "review", "retake", "expires")]
            assert page.locator("#chung-chi li p:last-child").all_inner_texts() == [
                f"{d.day}/{d.month}/{d.year}" for d in days
            ]


def test_landing_demos_respond(page):
    page.goto("/")
    page.get_by_role("radio", name="Lỡ ba buổi").click()
    expect(page.get_by_text("Tuần này lỡ 3 buổi.")).to_be_visible()
    button(page, re.compile("Đồng hồ chạy, bạn học")).click()
    expect(page.get_by_text("42:10")).to_be_visible()
    expect(page.locator("#tet")).to_contain_text("Nghỉ")
    button(page, "Bỏ kỳ nghỉ Tết").click()
    expect(page.locator("#tet")).not_to_contain_text("Nghỉ")


# --- buổi học hằng ngày ---


def test_first_evening(page):
    onboard(page)
    give_topics(page)
    page.clock.install()
    page.reload()
    button(page, "Bắt đầu học").click()
    face = page.get_by_role("timer")
    page.clock.fast_forward("25:00")
    expect(face).to_have_text(re.compile("^2[45]:"))
    page.reload()
    expect(face).to_have_text(re.compile("^2[45]:"))
    button(page, "Tạm dừng").click()
    page.clock.fast_forward("30:00")
    expect(face).to_have_text(re.compile("^2[45]:"))
    button(page, "Học tiếp").click()
    page.clock.fast_forward("35:00")
    button(page, "Học xong").click()
    box = page.get_by_role("dialog")
    assert int(box.get_by_label("Số phút đã học").input_value()) in (59, 60, 61)
    box.get_by_label("Tôi đã nắm chủ đề này").check()
    box.get_by_label("Ghi chú").fill("khó đoạn cuối")
    button(box, "Ghi buổi học").click()
    expect(page.get_by_text("Xong buổi học hôm nay")).to_be_visible()
    page.goto("/app#/tien-do")
    expect(page.get_by_text(re.compile("^1 / 5$"))).to_be_visible()


def test_bad_minutes_are_explained(page):
    onboard(page)
    button(page, "Đã học rồi").click()
    for bad in ("", "0", "abc", "9999"):
        page.get_by_label("Số phút đã học").fill(bad)
        button(page, "Ghi buổi học").click()
        expect(page.get_by_text("Nhập số phút từ 1 đến 720.")).to_be_visible()
    page.get_by_label("Số phút đã học").fill("45")
    button(page, "Ghi buổi học").click()
    expect(page.get_by_text("Bạn đã học 45 phút")).to_be_visible()


def test_timer_across_midnight_keeps_the_session(page, live):
    onboard(page)
    page.clock.install()
    page.reload()
    button(page, "Bắt đầu học").click()
    expect(page.get_by_role("timer")).to_be_visible()
    live.clock.days(1)
    page.clock.fast_forward("01:20:00")
    page.reload()
    expect(page.get_by_text("Buổi học hôm qua chưa ghi")).to_be_visible()
    button(page, "Học xong").click()
    assert int(page.get_by_label("Số phút đã học").input_value()) in (79, 80, 81)
    button(page, "Ghi buổi học").click()
    expect(page.get_by_text("chưa ghi")).to_have_count(0)
    expect(page.get_by_text("Bạn lỡ buổi")).to_have_count(0)
    expect(page.get_by_text("1 trên 1 buổi đã học")).to_have_count(1)


def test_timer_survives_a_new_plan(page):
    onboard(page)
    page.clock.install()
    page.reload()
    button(page, "Bắt đầu học").click()
    expect(page.get_by_role("timer")).to_be_visible()
    page.clock.fast_forward("40:00")
    page.goto("/app#/xep-lich")
    button(page, "Tiếp tục").click()
    button(page, "Tiếp tục").click()
    button(page, "Lưu lịch").click()
    expect(page.get_by_role("heading", name="Tuần này")).to_be_visible()
    page.goto("/app#/")
    expect(page.get_by_role("timer")).to_have_text(re.compile("^(39|40|41):"))


def test_timer_of_a_removed_session_is_never_dropped_silently(page):
    onboard(page)
    page.clock.install()
    page.reload()
    button(page, "Bắt đầu học").click()
    expect(page.get_by_role("timer")).to_be_visible()
    page.clock.fast_forward("30:00")
    send(page, "POST", "/breaks", {"start": "2026-12-28", "end": "2026-12-29", "label": "Ốm"})
    page.reload()
    expect(page.get_by_text("Đồng hồ đã đo 30 phút")).to_be_visible()
    button(page, "Ghi thành buổi học thêm").click()
    expect(page.get_by_text("Đã học 30 phút", exact=True)).to_be_visible()


def test_missed_session_make_up(page, live):
    onboard(page)
    live.clock.days(1)
    page.reload()
    button(page, "Học bù buổi này").click()
    expect(page.get_by_text("Bạn lỡ buổi")).to_have_count(0)
    live.clock.days(3)
    page.reload()
    expect(page.get_by_text("Buổi học bù")).to_be_visible()


def test_many_missed_sessions_let_go(page, live):
    onboard(page)
    live.clock.days(3)
    page.reload()
    expect(page.get_by_text("Tuần này lỡ 3 buổi.")).to_be_visible()
    button(page, "Cho qua tuần này").click()
    expect(page.get_by_text("Tuần này lỡ")).to_have_count(0)


# --- lịch tuần ---


def test_week_drag_move_change_and_skip(page):
    onboard(page)
    page.goto("/app#/tuan")
    tue = page.get_by_role("button", name=re.compile("Thứ Ba, 20:30"))
    box = tue.bounding_box()
    # kéo sang phải ba cột và lên một giờ: thứ Sáu, 19:30 bị gấp nên dừng ở vùng nhìn thấy
    page.mouse.move(box["x"] + 30, box["y"] + 20)
    page.mouse.down()
    page.mouse.move(box["x"] + 30 + box["width"] * 1.5, box["y"] + 30, steps=5)
    page.mouse.move(box["x"] + 30 + (box["width"] + 8) * 3, box["y"] + 46, steps=5)
    page.mouse.up()
    expect(page.get_by_role("button", name=re.compile("Thứ Sáu, 21:00 đến 22:30"))).to_be_visible()
    expect(tue).to_have_count(0)
    page.reload()
    fri = page.get_by_role("button", name=re.compile("Thứ Sáu, 21:00"))
    fri.click()
    button(page, "Dời buổi này").click()
    pick_date(page, "Ngày", "2027-01-02")
    choose(page, "Bắt đầu", "09:00")
    button(page, "Dời buổi học").click()
    expect(page.get_by_role("alert").last).to_contain_text("đã có buổi học khác")
    choose(page, "Bắt đầu", "14:00")
    button(page, "Dời buổi học").click()
    expect(page.get_by_role("button", name=re.compile("Thứ Bảy, 14:00"))).to_be_visible()

    thu = page.get_by_role("button", name=re.compile("Thứ Năm, 20:30"))
    old = thu.locator(".sr-only").inner_text().split(",")[0]
    thu.click()
    other = "Thiết kế" if old != "Thiết kế" else "Lập trình"
    choose(page, "Môn cố định vào thứ Năm lúc 20:30", other)
    expect(page.get_by_role("button", name=re.compile(f"{other}, Thứ Năm, 20:30"))).to_be_visible()

    page.get_by_role("button", name=re.compile("Thứ Tư, 20:30")).click()
    button(page, "Bỏ qua buổi này").click()
    expect(page.get_by_role("button", name=re.compile("Thứ Tư.*đã bỏ qua"))).to_be_visible()

    button(page, "Thêm buổi").click()
    button(page, "Thêm buổi học").click()
    expect(page.get_by_role("button", name=re.compile("Thứ Hai, 19:30"))).to_be_visible()
    button(page, "Tuần sau").click()
    expect(page.locator("h1")).to_have_text("Tuần 4/1 đến 10/1")


def test_drag_onto_a_busy_hour_is_refused(page):
    onboard(page)
    page.goto("/app#/tuan")
    tue = page.get_by_role("button", name=re.compile("Thứ Ba, 20:30"))
    box = tue.bounding_box()
    page.mouse.move(box["x"] + 30, box["y"] + 20)
    page.mouse.down()
    page.mouse.move(box["x"] + 30 + box["width"] + 8, box["y"] + 20, steps=6)
    page.mouse.up()
    expect(page.get_by_text("Giờ này thứ Tư đã có buổi học khác.")).to_be_visible()
    expect(tue).to_be_visible()


def test_phone_week_is_a_list(new_page):
    page = new_page(390, 844)
    onboard(page)
    page.goto("/app#/tuan")
    page.get_by_role("button", name=re.compile("Thiết kế")).first.click()
    expect(page.get_by_role("dialog")).to_contain_text("Thiết kế")
    button(page, "Đóng").click()
    expect(page.get_by_role("dialog")).to_have_count(0)


# --- xếp lịch ---


def test_new_subject_and_planner_errors(page):
    page.goto("/app#/xep-lich")
    expect(page.get_by_label("Tên môn học")).to_be_focused()
    expect(button(page, "Tiếp tục")).to_be_disabled()
    button(page, "Bỏ môn mới").click()
    expect(page.locator("[data-pick]")).to_have_count(0)
    button(page, "Thêm môn").click()
    page.get_by_label("Tên môn học").fill("Tiếng Nhật N3")
    button(page, re.compile("^Đổi biểu tượng Tiếng Nhật N3")).click()
    button(page, "Ngôn ngữ").click()
    expect(button(page, re.compile("đang là Ngôn ngữ$"))).to_be_visible()
    button(page, "Thêm giờ Tiếng Nhật N3").click()
    button(page, "Tiếp tục").click()
    choose(page, "Bắt đầu Thứ Hai", "19:00")
    choose(page, "Kết thúc Thứ Hai", "20:00")
    button(page, "Thêm khung giờ Thứ Hai").click()
    page.get_by_label("Bắt đầu Thứ Hai").last.click()
    page.get_by_role("option", name="19:30", exact=True).click()
    expect(page.get_by_role("alert")).to_contain_text("chồng lên nhau")
    expect(button(page, "Tiếp tục")).to_be_disabled()
    button(page, "Bỏ khung giờ Thứ Hai").last.click()
    button(page, "Tiếp tục").click()
    button(page, "Dùng lịch này").click()
    expect(page.get_by_role("heading", name="Lịch hôm nay")).to_be_visible()
    expect(page.locator("main")).to_contain_text("Tiếng Nhật N3")
    expect(page.locator("main")).to_contain_text("19:00")


def test_pause_and_delete_subject(page):
    onboard(page)
    page.goto("/app#/xep-lich")
    button(page, "Tạm dừng Thiết kế").click()
    expect(button(page, re.compile("Học lại Thiết kế"))).to_be_visible()
    button(page, "Tiếp tục").click()
    button(page, "Tiếp tục").click()
    button(page, "Lưu lịch").click()
    expect(page.locator("h1")).to_have_text("Tuần này")
    expect(page.locator("main")).not_to_contain_text("Thiết kế")
    page.goto("/app#/muc-tieu")
    page.get_by_role("link", name=re.compile("Thiết kế")).click()
    button(page, "Xoá môn này").click()
    button(page, "Xoá môn học").click()
    expect(page.get_by_role("navigation", name="Các môn").get_by_role("link")).to_have_count(2)


# --- môn học ---


def test_scores_target_and_certificate(page):
    onboard(page)
    page.goto("/app#/muc-tieu")
    page.get_by_role("tab", name="Kỳ thi và chứng chỉ").click()
    page.get_by_label("Điểm mục tiêu").fill("6,5")
    page.get_by_label("Hiệu lực (tháng)").fill("24")
    pick_date(page, "Ngày thi đạt", "2026-12-20")
    button(page, "Lưu kỳ thi").click()
    expect(page.get_by_text("20/12/2028")).to_be_visible()
    page.get_by_role("tab", name="Điểm thử").click()
    for score in ("5,5", "6,5", "7"):
        button(page, "Ghi điểm").click()
        page.get_by_label("Điểm", exact=True).fill(score)
        button(page.get_by_role("dialog"), "Ghi điểm").click()
        expect(page.get_by_role("dialog")).to_have_count(0)
        expect(page.locator("tbody tr").first).to_contain_text(score)
    expect(page.get_by_role("heading", name="Đủ sức đăng ký thi")).to_be_visible()
    expect(page.get_by_text("Trung bình 3 đề gần nhất là 6,3")).to_be_visible()
    button(page, "Ghi điểm").click()
    for bad in ("", "-1", "abc"):
        page.get_by_label("Điểm", exact=True).fill(bad)
        button(page.get_by_role("dialog"), "Ghi điểm").click()
        expect(page.get_by_text("Nhập điểm bằng số.")).to_be_visible()


def test_paste_topics_and_keep_focus(page):
    onboard(page)
    page.goto("/app#/muc-tieu")
    page.get_by_label("Chủ đề mới").fill("- Bài 1\n\n  Bài 2\n* Bài 3\n")
    page.get_by_label("Nhóm").fill("Quyển 1")
    button(page, "Thêm 3 chủ đề").click()
    box = page.get_by_role("checkbox", name="Bài 2", exact=True)
    box.focus()
    page.keyboard.press("Space")
    expect(page.get_by_text(re.compile("^1 / 3 chủ đề"))).to_be_visible()
    expect(box).to_be_focused()
    expect(page.get_by_role("heading", name="Quyển 1")).to_be_visible()
    button(page, "Xoá chủ đề Bài 3").click()
    button(page, "Xoá chủ đề", exact=True).click()
    expect(page.get_by_text(re.compile("^1 / 2 chủ đề"))).to_be_visible()


def test_rename_a_subject(page):
    onboard(page)
    page.goto("/app#/muc-tieu")
    button(page, "Sửa Tiếng Anh").click()
    button(page, re.compile("^Đổi biểu tượng")).click()
    button(page, "Nhạc").click()
    page.get_by_label("Tên môn học").fill("Đàn guitar")
    button(page, "Lưu môn học").click()
    expect(page.get_by_role("heading", name="Đàn guitar")).to_be_visible()
    assert page.request.get("/api/plan").json()["goals"][0]["icon"] == "nhac"


# --- tài khoản và cài đặt ---


def save_with_email(page):
    page.goto("/app#/dang-nhap/luu")
    page.get_by_label("Email").fill("an@vidu.vn")
    page.get_by_label("Mật khẩu").fill("matkhau-dai")
    button(page, "Lưu lịch").click()
    expect(page.get_by_role("heading", name="Lịch hôm nay")).to_be_visible()


def test_save_with_email_then_open_on_another_device(page, new_page):
    onboard(page)
    page.goto("/app#/dang-nhap/luu")
    page.get_by_label("Email").fill("an@vidu.vn")
    page.get_by_label("Mật khẩu").fill("ngan")
    button(page, "Lưu lịch").click()
    expect(page.get_by_role("alert")).to_contain_text("8 ký tự")
    save_with_email(page)
    other = new_page(390, 844)
    other.goto("/app")
    other.get_by_label("Email").fill("an@vidu.vn")
    other.get_by_label("Mật khẩu").fill("matkhau-dai")
    button(other, "Đăng nhập").click()
    expect(other.locator("main")).to_contain_text("20:30")
    other.goto("/app#/cai-dat")
    button(other, "Đăng xuất").click()
    expect(other.get_by_role("heading", level=1)).to_contain_text("Lịch học buổi tối")
    other.goto("/app")
    expect(other.get_by_role("heading", name="Đăng nhập")).to_be_visible()


def test_settings(page, live):
    onboard(page)
    page.goto("/app#/cai-dat")
    button(page, "Nghỉ Tết 3/2/2027").click()
    expect(page.locator("[data-break]")).to_contain_text("3/2/2027 đến 12/2/2027")
    page.goto("/app#/tuan/2027-02-08")
    expect(page.locator("main")).to_contain_text("Nghỉ: Tết")
    page.goto("/app#/cai-dat")
    button(page, "Lấy địa chỉ lịch").click()
    url = page.get_by_label("Địa chỉ lịch").input_value()
    assert url.startswith(live.url + "/cal/") and "BEGIN:VEVENT" in page.request.get(url).text()
    page.get_by_role("radio", name="Tối", exact=True).click()
    assert page.evaluate("document.documentElement.dataset.theme") == "dark"
    with page.expect_download() as d:
        page.get_by_role("link", name="Tải dữ liệu của tôi").click()
    assert len(json.loads(Path(d.value.path()).read_text(encoding="utf8"))["goals"]) == 3
    button(page, "Xoá lịch này").click()
    button(page, "Giữ lại").click()
    expect(page.get_by_role("dialog")).to_have_count(0)
    button(page, "Xoá lịch này").click()
    button(page, "Xoá hết").click()
    expect(page.get_by_role("heading", level=1)).to_contain_text("Lịch học buổi tối")


def test_reset_password(page, new_page, smtp):
    onboard(page)
    save_with_email(page)
    other = new_page()
    other.goto("/app")
    other.get_by_role("link", name="Quên mật khẩu?").click()
    other.get_by_label("Email").fill("an@vidu.vn")
    button(other, "Gửi liên kết").click()
    expect(other.get_by_role("heading", name="Kiểm tra hộp thư")).to_be_visible()
    other.goto(f"/app#/dat-lai/{smtp.link()}")
    other.get_by_label("Mật khẩu mới").fill("matkhau-moi")
    button(other, "Đổi mật khẩu").click()
    expect(other.get_by_role("heading", name="Lịch hôm nay")).to_be_visible()
    assert "dat-lai" not in other.url
    page.reload()
    expect(page.get_by_role("heading", name="Đăng nhập")).to_be_visible()


def test_sample_plan_never_mixes_with_own_plan(page):
    demo(page)
    page.get_by_role("link", name="Xếp lịch của tôi").click()
    expect(page.get_by_role("heading", name="Bạn đang học gì?")).to_be_visible()
    expect(page.get_by_label("Tên môn học")).to_have_value("")
    onboard(page, "Kế toán")
    expect(page.get_by_text("Đây là lịch mẫu.")).to_have_count(0)
    page.goto("/app#/tien-do")
    expect(page.locator("h1")).to_have_text("Tiến độ")
    expect(page.locator("main")).not_to_contain_text("Tiếng Anh")


def test_guest_without_plan_can_still_log_in(page):
    page.goto("/")
    page.evaluate(
        "fetch('/api/guest',{method:'POST',headers:{'x-moitoi':'1','content-type':'application/json'},"
        "body:'{}'}).then(r=>r.status)"
    )
    page.goto("/app")
    page.get_by_role("link", name="Đăng nhập").click()
    expect(page.get_by_role("heading", name="Đăng nhập")).to_be_visible()


def test_user_text_is_never_html(page):
    evil = '<img src=x onerror="window.hacked=1">'
    name_subjects(page, evil)
    button(page, "Tiếp tục").click()
    button(page, "Tiếp tục").click()
    button(page, "Dùng lịch này").click()
    expect(page.get_by_role("heading", name="Lịch hôm nay")).to_be_visible()
    expect(page.locator("main")).to_contain_text("<img")
    page.goto("/app#/muc-tieu")
    page.get_by_role("tab", name="Chủ đề").click()
    page.get_by_label("Chủ đề mới").fill(evil)
    button(page, "Thêm chủ đề").click()
    expect(page.locator("main li")).to_contain_text(["<img"])
    for path in ("#/tuan", "#/tien-do"):
        page.goto("/app" + path)
        expect(page.locator("h1")).to_be_visible()
    assert page.evaluate("window.hacked") is None
    assert page.locator("img").count() == 0


def test_offline_message_and_recovery(page):
    onboard(page)
    page.goto("/app#/tuan")
    expect(page.locator("h1")).to_be_visible()
    page.context.set_offline(True)
    button(page, "Tuần sau").click()
    expect(page.get_by_text("Không có mạng")).to_be_visible(timeout=15000)
    page.context.set_offline(False)
    button(page, "Tải lại trang này").click()
    expect(page.locator("h1")).to_contain_text("Tuần")


def test_keyboard_only(page):
    onboard(page)
    page.goto("/app#/tuan")
    card = page.get_by_role("button", name=re.compile("Thứ Tư, 20:30"))
    card.focus()
    page.keyboard.press("Enter")
    expect(page.get_by_role("dialog")).to_be_visible()
    page.keyboard.press("Escape")
    expect(page.get_by_role("dialog")).to_have_count(0)
    expect(card).to_be_focused()


# --- lỗi do lần đọc lại thứ hai tìm ra ---


def test_sample_button_never_replaces_a_real_plan(page):
    onboard(page)
    page.route("**/api/me", lambda r: r.abort())  # trang chưa kịp biết người này đã có lịch
    page.goto("/")
    button(page, "Xem lịch mẫu").click()
    expect(page.get_by_text("Trình duyệt này đã có lịch của bạn.")).to_be_visible()
    page.unroute("**/api/me")
    page.goto("/app")
    expect(page.get_by_text("Đây là lịch mẫu.")).to_have_count(0)
    expect(page.get_by_role("heading", name="Lịch hôm nay")).to_be_visible()


def test_big_target_survives_saving(page):
    onboard(page, "Toán")
    for text in ("1.200", None):
        page.goto("/app#/muc-tieu")
        page.reload()
        page.get_by_role("tab", name="Kỳ thi và chứng chỉ").click()
        if text:
            page.get_by_label("Điểm mục tiêu").fill(text)
        button(page, "Lưu kỳ thi").click()
        expect(page.get_by_text("Đã lưu kỳ thi")).to_be_visible()
        assert page.request.get("/api/plan").json()["goals"][0]["target"] == 1200


def test_failed_refresh_keeps_what_is_being_typed(page):
    onboard(page)
    button(page, "Đã học rồi").click()
    page.get_by_label("Ghi chú").fill("đang gõ dở")
    page.route("**/api/day*", lambda r: r.fulfill(status=502, body="{}"))
    page.route("**/api/week*", lambda r: r.fulfill(status=502, body="{}"))
    page.clock.install()
    page.clock.fast_forward("01:00")
    page.evaluate("document.dispatchEvent(new Event('visibilitychange'))")
    page.wait_for_timeout(1500)
    expect(page.get_by_label("Ghi chú")).to_have_value("đang gõ dở")
    page.unroute("**/api/day*")
    page.unroute("**/api/week*")
    button(page, "Ghi buổi học").click()
    expect(page.get_by_text("Xong buổi học hôm nay")).to_be_visible()


def test_timer_stays_with_its_subject(page):
    onboard(page)
    page.clock.install()
    page.reload()
    button(page, "Bắt đầu học").click()
    expect(page.get_by_role("timer")).to_be_visible()
    page.clock.fast_forward("30:00")
    name = page.get_by_label("Đang học", exact=True).locator("p").first.inner_text()
    page.goto("/app#/tuan")
    page.get_by_role("button", name=re.compile("Thứ Hai, 20:30")).click()
    choose(page, "Môn cố định vào thứ Hai lúc 20:30", "Thiết kế")
    expect(page.get_by_role("button", name=re.compile("Thiết kế, Thứ Hai, 20:30"))).to_be_visible()
    page.goto("/app#/")
    expect(page.get_by_text(f"Đồng hồ đã đo 30 phút cho {name}")).to_be_visible()
    button(page, "Ghi thành buổi học thêm").click()
    expect(page.get_by_text("Đã học 30 phút", exact=True)).to_be_visible()
    expect(page.get_by_text("Đồng hồ đã đo")).to_have_count(0)


def test_touch_drag_moves_a_session(new_page):
    page = new_page(1024, 800, has_touch=True)
    onboard(page)
    page.goto("/app#/tuan")
    card = page.get_by_role("button", name=re.compile("Thứ Ba, 20:30"))
    box = card.bounding_box()
    cdp = page.context.new_cdp_session(page)

    def touch(kind, x=None, y=None):
        points = [] if x is None else [{"x": x, "y": y}]
        cdp.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": points})

    x, y = box["x"] + 30, box["y"] + 20
    touch("touchStart", x, y)
    page.wait_for_timeout(400)
    for i in range(1, 9):
        touch("touchMove", x + (box["width"] + 8) * 3 * i / 8, y)
        page.wait_for_timeout(20)
    touch("touchEnd")
    expect(page.get_by_role("button", name=re.compile("Thứ Sáu, 20:30"))).to_be_visible()


def test_saving_again_after_a_lost_reply(page):
    onboard(page)
    page.goto("/app#/xep-lich")
    button(page, "Thêm môn").click()
    page.get_by_label("Tên môn học").fill("Đánh cờ")
    button(page, "Tiếp tục").click()
    button(page, "Tiếp tục").click()

    def lose(route):
        route.fetch()
        route.abort()

    page.route("**/api/plan", lambda r: lose(r) if r.request.method == "PUT" else r.continue_(), times=1)
    button(page, "Lưu lịch").click()
    expect(page.get_by_role("alert")).to_contain_text("Không có mạng")
    button(page, "Lưu lịch").click()
    expect(page.locator("h1")).to_have_text("Tuần này")
    goals = page.request.get("/api/plan").json()["goals"]
    assert sorted(g["name"] for g in goals) == ["Lập trình", "Thiết kế", "Tiếng Anh", "Đánh cờ"]


def test_plan_changed_on_another_device(page):
    onboard(page, "Tiếng Anh", "Thiết kế")
    page.goto("/app#/xep-lich")
    expect(page.locator("[data-pick]")).to_have_count(2)
    now = page.request.get("/api/plan").json()
    goals = [{"id": g["id"], "minutes": g["minutes"]} for g in now["goals"]]
    send(page, "PUT", "/plan", {"slots": now["slots"], "goals": [*goals, {"name": "Cờ", "minutes": 60}]})
    button(page, "Tiếp tục").click()
    button(page, "Tiếp tục").click()
    button(page, "Lưu lịch").click()
    expect(page.get_by_role("alert")).to_contain_text("vừa được đổi ở nơi khác")
    button(page, "Tải bản mới").click()
    expect(page.locator("[data-pick]")).to_have_count(3)


def test_expired_session_leads_to_login(page):
    onboard(page)
    page.context.clear_cookies()
    page.goto("/app#/tien-do")
    expect(page.get_by_role("heading", name="Đăng nhập")).to_be_visible()


# --- mọi trang, mọi cỡ ---

PAGES = [
    "#/",
    "#/tuan",
    "#/tien-do",
    "#/muc-tieu",
    "#/cai-dat",
    "#/xep-lich",
    "#/dang-nhap",
    "#/quen-mat-khau",
    "#/dat-lai/x",
]


def settle(page, path):
    page.goto(path)
    expect(page.locator("h1").first).to_be_visible()
    page.wait_for_load_state("networkidle")
    page.wait_for_timeout(120)


@pytest.mark.parametrize("scheme", ["light", "dark"])
@pytest.mark.parametrize("width", [390, 1280])
def test_accessibility(new_page, scheme, width):
    page = new_page(width, 844, scheme=scheme, bypass_csp=True)
    bad = {}

    def check(name):
        page.evaluate(AXE)
        found = page.evaluate(
            "axe.run(document,{runOnly:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa','best-practice']})"
            ".then(r=>r.violations.map(v=>[v.id,v.nodes.slice(0,3)"
            ".map(n=>n.html.slice(0,170)+' | '+n.failureSummary.slice(0,200))]))"
        )
        if found:
            bad[name] = found

    for path in ("/", "/rieng-tu"):
        settle(page, path)
        check(path)
    demo(page)
    for path in PAGES:
        settle(page, "/app" + path)
        check(path)
    settle(page, "/app#/muc-tieu")
    for tab in ("Chủ đề", "Điểm thử", "Kỳ thi và chứng chỉ"):
        page.get_by_role("tab", name=tab).click()
        page.wait_for_timeout(200)
        check(tab)
    settle(page, "/app#/")
    button(page, "Thêm buổi học").click()
    page.wait_for_timeout(250)
    check("hộp thoại")
    assert not bad, json.dumps(bad, ensure_ascii=False, indent=1)


WIDE = (
    "[...document.querySelectorAll('body *')].filter(e=>e.getBoundingClientRect().right>innerWidth+1)"
    ".slice(-3).map(e=>e.outerHTML.slice(0,110))"
)
SMALL = (
    "[...document.querySelectorAll('button,a[class],[role=combobox],input:not([type=range])')]"
    ".filter(e=>e.offsetParent&&!e.closest('p,li p,.sr-only')&&e.getBoundingClientRect().height<MIN"
    "&&!e.matches('.sr-only,[role=checkbox],[role=switch]')).slice(0,4).map(e=>e.outerHTML.slice(0,120))"
)


@pytest.mark.parametrize("width", [320, 390, 768, 1024, 1440])
def test_nothing_overflows(new_page, width):
    page = new_page(width, 800)
    over = []

    def check(name):
        extra = page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
        if extra > 0:
            over.append((name, extra, page.evaluate(WIDE)))
        small = page.evaluate(SMALL.replace("MIN", "44" if width < 640 else "24"))
        if small:
            over.append((name, small))

    settle(page, "/")
    check("/")
    demo(page)
    for path in PAGES:
        settle(page, "/app" + path)
        check(path)
    assert not over, json.dumps(over, ensure_ascii=False, indent=1)


@pytest.mark.parametrize("size", [20, 32])
def test_large_text_still_fits_a_narrow_phone(new_page, size):
    page = new_page(320, 720)
    page.add_init_script(
        "new MutationObserver((_,o)=>{if(document.documentElement){document.documentElement.style.fontSize='"
        f"{size}px'"
        ";o.disconnect()}}).observe(document,{childList:true})"
    )
    wide = []

    def check(name):
        extra = page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
        if extra > 0:
            wide.append((name, extra, page.evaluate(WIDE)))

    settle(page, "/")
    check("/")
    demo(page)
    for path in PAGES:
        settle(page, "/app" + path)
        check(path)
    assert not wide, json.dumps(wide, ensure_ascii=False, indent=1)
