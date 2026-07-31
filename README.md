# MiraclePlus 联系人自动录入

这个小工具用于把 CSV 里的人脉信息自动录入到 MiraclePlus 后台联系人页面。

## 1. 安装依赖

```powershell
python -m pip install -r requirements.txt
python -m playwright install chromium
```

## 2. 手动登录并保存登录态

```powershell
python .\scripts\login.py
```

脚本会打开浏览器。你在浏览器里手动登录 MiraclePlus 后台，登录完成后回到终端按 Enter。登录态会保存到 `.auth\miracleplus.json`。

注意：`.auth\miracleplus.json` 等同于登录凭证，不要发给别人，也不要提交到 git。

## 3. 准备 CSV

参考 `data\contacts.sample.csv`。表头可以改，但要同步修改 `config\contact_import.mapping.json`。

## 4. 试跑

先用 dry-run 检查脚本能否进入新建页面并定位字段，但不会提交：

```powershell
python .\scripts\import_contacts.py --csv .\data\contacts.sample.csv --dry-run
```

## 5. 正式录入

```powershell
python .\scripts\import_contacts.py --csv .\data\contacts.csv
```

每条记录的结果会追加写入 `logs\contact_import_results.csv`。

## 字段映射

默认脚本会按页面 label 填字段。例如 CSV 里 `name` 对应页面上的 `姓名` 或 `Name`。

如果页面字段没有清晰 label，可以在 `config\contact_import.mapping.json` 里给该字段补 `selector`：

```json
{
  "csv_column": "name",
  "labels": ["姓名", "Name"],
  "selector": "#contact_name",
  "type": "text",
  "required": true
}
```

常见 `type`：

- `text`：输入框/文本域
- `select`：下拉框
- `checkbox`：复选框，CSV 值为 true/yes/1/是 时勾选

