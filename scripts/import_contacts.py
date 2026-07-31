import argparse
import csv
import json
from datetime import datetime
from pathlib import Path
from typing import Any

from playwright.sync_api import Error, Page, TimeoutError, sync_playwright


DEFAULT_AUTH_STATE = Path(".auth") / "miracleplus.json"
DEFAULT_CONFIG = Path("config") / "contact_import.mapping.json"
DEFAULT_LOG = Path("logs") / "contact_import_results.csv"


TRUE_VALUES = {"1", "true", "yes", "y", "是", "对", "勾选"}


def load_json(path: Path) -> dict[str, Any]:
    with path.open("r", encoding="utf-8") as file:
        return json.load(file)


def read_contacts(path: Path) -> list[dict[str, str]]:
    with path.open("r", encoding="utf-8-sig", newline="") as file:
        return list(csv.DictReader(file))


def append_result(path: Path, row: dict[str, str], status: str, message: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    write_header = not path.exists()
    payload = {
        "time": datetime.now().isoformat(timespec="seconds"),
        "status": status,
        "message": message,
        **row,
    }

    with path.open("a", encoding="utf-8-sig", newline="") as file:
        writer = csv.DictWriter(file, fieldnames=list(payload.keys()))
        if write_header:
            writer.writeheader()
        writer.writerow(payload)


def truthy(value: str) -> bool:
    return value.strip().lower() in TRUE_VALUES


def fill_by_selector(page: Page, selector: str, field_type: str, value: str) -> None:
    target = page.locator(selector).first
    if field_type == "checkbox":
        target.set_checked(truthy(value))
    elif field_type == "select":
        target.select_option(label=value)
    else:
        target.fill(value)


def fill_by_label(page: Page, labels: list[str], field_type: str, value: str) -> None:
    last_error: Exception | None = None

    for label in labels:
        try:
            target = page.get_by_label(label, exact=True).first
            target.wait_for(state="visible", timeout=1500)

            if field_type == "checkbox":
                target.set_checked(truthy(value))
            elif field_type == "select":
                target.select_option(label=value)
            else:
                target.fill(value)
            return
        except (Error, TimeoutError) as exc:
            last_error = exc

    joined = ", ".join(labels)
    raise RuntimeError(f"找不到页面字段 label: {joined}") from last_error


def fill_field(page: Page, field: dict[str, Any], row: dict[str, str]) -> None:
    csv_column = field["csv_column"]
    value = (row.get(csv_column) or "").strip()

    if not value and not field.get("required"):
        return
    if not value and field.get("required"):
        raise RuntimeError(f"必填列 {csv_column} 为空")

    field_type = field.get("type", "text")
    selector = (field.get("selector") or "").strip()

    if selector:
        fill_by_selector(page, selector, field_type, value)
        return

    labels = field.get("labels") or [csv_column]
    fill_by_label(page, labels, field_type, value)


def submit_form(page: Page, submit_labels: list[str]) -> None:
    last_error: Exception | None = None

    for label in submit_labels:
        try:
            button = page.get_by_role("button", name=label, exact=True).first
            button.wait_for(state="visible", timeout=1500)
            button.click()
            return
        except (Error, TimeoutError) as exc:
            last_error = exc

    try:
        page.locator("input[type='submit'], button[type='submit']").first.click(timeout=1500)
        return
    except (Error, TimeoutError) as exc:
        last_error = exc

    raise RuntimeError("找不到提交按钮，请在配置里补 submit_labels 或页面 selector") from last_error


def verify_success(page: Page, success_texts: list[str]) -> str:
    page.wait_for_load_state("networkidle", timeout=10000)

    for text in success_texts:
        try:
            page.get_by_text(text, exact=False).first.wait_for(state="visible", timeout=1200)
            return text
        except (Error, TimeoutError):
            pass

    return "已提交，但未匹配到成功提示，请人工抽查"


def import_contact(
    page: Page,
    row: dict[str, str],
    config: dict[str, Any],
    dry_run: bool,
) -> str:
    page.goto(config["new_contact_url"], wait_until="domcontentloaded")

    for field in config["fields"]:
        fill_field(page, field, row)

    if dry_run:
        return "dry-run: 已填写，未提交"

    submit_form(page, config.get("submit_labels", []))
    return verify_success(page, config.get("success_texts", []))


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Import contacts into MiraclePlus admin.")
    parser.add_argument("--csv", required=True, type=Path, help="联系人 CSV 文件路径")
    parser.add_argument("--config", default=DEFAULT_CONFIG, type=Path, help="字段映射配置")
    parser.add_argument("--auth-state", default=DEFAULT_AUTH_STATE, type=Path, help="登录态文件")
    parser.add_argument("--log", default=DEFAULT_LOG, type=Path, help="导入结果日志")
    parser.add_argument("--headless", action="store_true", help="后台运行浏览器")
    parser.add_argument("--dry-run", action="store_true", help="只填写不提交")
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    if not args.auth_state.exists():
        raise SystemExit(f"找不到登录态 {args.auth_state}，请先运行 python .\\scripts\\login.py")

    contacts = read_contacts(args.csv)
    config = load_json(args.config)

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=args.headless)
        context = browser.new_context(storage_state=str(args.auth_state))
        page = context.new_page()

        for index, row in enumerate(contacts, start=1):
            name = row.get("name") or row.get("姓名") or f"第 {index} 条"
            try:
                message = import_contact(page, row, config, args.dry_run)
                append_result(args.log, row, "ok", message)
                print(f"[{index}/{len(contacts)}] OK {name}: {message}")
            except Exception as exc:
                append_result(args.log, row, "failed", str(exc))
                print(f"[{index}/{len(contacts)}] FAILED {name}: {exc}")

        browser.close()


if __name__ == "__main__":
    main()
