"""Tạo biểu tượng PNG từ icon.svg bằng Chrome trên máy. Chỉ chạy khi đổi biểu tượng."""

from pathlib import Path

from playwright.sync_api import sync_playwright

WEB = Path(__file__).parent.parent / "ui" / "public"
with sync_playwright() as p:
    page = p.chromium.launch(channel="chrome").new_page()
    svg = (WEB / "icon.svg").read_text(encoding="utf8")
    for size in (180, 192, 512):
        page.set_viewport_size({"width": size, "height": size})
        page.set_content(
            f"<style>body{{margin:0;background:#ffc043}}svg{{display:block;width:{size}px}}</style>{svg}"
        )
        page.screenshot(path=WEB / f"icon-{size}.png")
