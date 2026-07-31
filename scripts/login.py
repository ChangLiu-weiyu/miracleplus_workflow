from pathlib import Path

from playwright.sync_api import sync_playwright


LOGIN_URL = "https://apply.miracleplus.com/users/sign_in"
AUTH_STATE = Path(".auth") / "miracleplus.json"


def main() -> None:
    AUTH_STATE.parent.mkdir(parents=True, exist_ok=True)

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=False)
        context = browser.new_context()
        page = context.new_page()
        page.goto(LOGIN_URL, wait_until="domcontentloaded")

        print("请在打开的浏览器里手动登录 MiraclePlus 后台。")
        print("确认已经登录成功并能看到后台页面后，回到这里按 Enter 保存登录态。")
        input()

        context.storage_state(path=str(AUTH_STATE))
        browser.close()

    print(f"登录态已保存到 {AUTH_STATE}")


if __name__ == "__main__":
    main()

