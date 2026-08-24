# MiraclePlus 人脉录入助手

把任意人脉 CSV 一键整理并批量录入 MiraclePlus 后台联系人页面。整套流程由两部分组成：

1. **CSV 整理规则**：`prompts/miracleplus_csv_formatter_prompt.md`，把任意来源的联系人表整理成插件固定格式。
2. **浏览器扩展**：`extension/`，在 Edge / Chrome 里自动逐条填写「添加人脉」表单，支持断点续录和重复人脉自动确认。

当前主要使用浏览器扩展方案。`scripts/` 下的早期 Python + Playwright 脚本仍保留，但不再作为主路径。

---

## 一键使用指南

### 第一步：安装扩展（一次性）

1. 打开 Edge 或 Chrome，地址栏输入 `edge://extensions/` 或 `chrome://extensions/`。
2. 打开右上角「开发者模式」。
3. 点击「加载已解压的扩展程序」。
4. 选择项目里的 `extension` 目录。

加载成功后，右上角会出现「MiraclePlus 人脉录入助手」图标。以后只需在扩展页点击「重新加载」即可更新到最新代码。

### 第二步：整理 CSV

把你的人脉表发给 AI，附上这句话即可：

> 请按 prompts/miracleplus_csv_formatter_prompt.md 的规则处理这份 CSV。

AI 会按规则输出一份 UTF-8 with BOM 的 CSV，表头固定为：

```csv
姓名,邮箱,线索介绍,线索标签,身份画像
```

处理规则要点：

- **必填**：姓名、邮箱、线索介绍
- **可选**：线索标签（多个用 `;` 分隔）、身份画像
- **自动丢弃**：姓名为空、邮箱无效、明确已在人脉库、重复邮箱（保留更完整的一行）
- 多文件可合并成一份，AI 会自动跨文件去重

也可以直接用 `data/contacts.plugin.sample.csv` 先做测试。

### 第三步：批量录入

1. 在浏览器里登录 MiraclePlus 后台。
2. 打开联系人列表页：`https://apply.miracleplus.com/admin/contacts?filters=0&page=1&per=50`。
3. 点击右上角扩展图标，打开「人脉录入助手」。
4. 点击「CSV 文件」，选择整理好的 CSV。弹窗会显示行数和进度。
5. **先试运行**：保持「试运行」勾选，点击「开始录入」。扩展会逐条填写表单但不会点击「新增」，用于确认字段定位正常。
6. 确认第一条能正确填进弹窗后，**取消「试运行」**，点击「开始」正式录入。

录入过程中可以随时点击「停止」。每条成功录入后进度自动保存；下次加载同一份文件会从断点继续。如需从头开始，点击「清除进度」。

---

## 扩展功能

- 逐条自动填写：姓名、邮箱、线索介绍、线索标签、身份画像
- 下拉字段自动选择：原始来源产品、原始渠道大类、原始分享人、原始一级渠道、线索人、是否紧急、创业意愿
- 线索标签多选下拉，逐个点击选项
- 原始一级渠道 `researcher` 选项在列表中段，扩展会预滚动到大致位置再精细查找
- 重复人脉弹窗自动识别并点击「提交」
- 断点续录：按文件名、大小、修改时间、行列指纹保存进度到 `chrome.storage.local`
- 录入结果可下载为 CSV（包含每条状态和原因）

### 固定字段

以下字段已写死在扩展里，CSV 中不需要提供：

| 字段 | 固定值 |
|------|--------|
| 原始来源产品 | 潜空间 |
| 原始渠道大类 | Researcher Founder |
| 原始分享人 | 刘畅 |
| 原始一级渠道 | researcher |
| 线索人 | 刘畅 |
| 是否紧急 | 不紧急 |
| 创业意愿 | 暂不清楚 |

如果 `线索标签` 或 `身份画像` 为空，扩展会基于 `线索介绍` 做简单关键词推断。

---

## 项目结构

```text
miracleplus_workflow/
├── extension/                # 浏览器扩展（主路径）
│   ├── manifest.json         # MV3 清单
│   ├── popup.html/css/js     # 弹窗界面与逻辑（进度保存、结果下载）
│   ├── content.js            # 表单填写核心脚本
│   └── README.md             # 扩展内说明
├── prompts/
│   └── miracleplus_csv_formatter_prompt.md  # CSV 整理规则提示词
├── data/                     # 整理后的 CSV 与样例
├── scripts/                  # 早期 Python + Playwright 脚本（备用）
│   ├── import_contacts.py
│   └── login.py
├── config/                   # Python 脚本字段映射配置
└── README.md                 # 本文件
```

---

## CSV 整理规则速览

详细规则见 `prompts/miracleplus_csv_formatter_prompt.md`，这里是要点：

**输出格式**：UTF-8 with BOM，5 列固定表头

```csv
姓名,邮箱,线索介绍,线索标签,身份画像
```

**线索标签**推荐值：`年轻`、`有技术`、`投资人`，多个用 `;` 分隔。

**身份画像**推荐值：`科研学者`、`学生`、`在职员工`、`创始人`、`投资人`、`其他`。

**过滤规则**：

- 保留：有姓名、有有效邮箱、未明确在人脉库
- 丢弃：姓名为空、邮箱无效、已在人脉库、重复邮箱（保留更完整的一行）

**处理完成后会报告**：输出路径、原始行数、保留行数、丢弃行数及原因、第一条记录、是否 UTF-8。

---

## 已处理的数据文件

`data/` 目录下已有以下整理好的 CSV，可直接用扩展导入：

| 文件 | 行数 | 来源 |
|------|------|------|
| `contacts.plugin.ready.7-14.utf8.csv` | 5 | 7-14 人脉表 |
| `contacts.plugin.ready.7-15.utf8.csv` | 36 | 7-15 人脉表 |
| `contacts.plugin.ready.7-17.utf8.csv` | 31 | 7-17 人脉表 |
| `contacts.plugin.ready.7-21_7-23_2050.merged.utf8.csv` | 19 | 7-21/7-23/2050 合并 |
| `contacts.plugin.ready.7-24_7-29.merged.utf8.csv` | 57 | 7-24/7-29 合并 |
| `contacts.plugin.ready.7-25_7-26.merged.utf8.csv` | 39 | 7-25/7-26 合并 |
| `contacts.plugin.ready.7-27_7-28_AI4S.merged.utf8.csv` | 83 | 7-27/7-28/AI4S 合并 |

---

## 早期 Python 脚本（备用）

如果不想用扩展，也可以用 `scripts/` 下的 Playwright 脚本：

```powershell
python -m pip install -r requirements.txt
python -m playwright install chromium
python .\scripts\login.py
python .\scripts\import_contacts.py --csv .\data\contacts.csv --dry-run
python .\scripts\import_contacts.py --csv .\data\contacts.csv
```

登录态保存在 `.auth\miracleplus.json`，等同于登录凭证，不要外发或提交到 git。这个方案已不作为主路径维护。

---

## 注意事项

- 扩展按 MiraclePlus 后台 Ant Design 表单结构实现。如果后台字段名、选项文案或弹窗结构改变，需要同步调整 `extension/content.js`。
- 录入时请保持联系人列表页在前台且不要切换标签页，避免页面被浏览器节流。
- 建议先用「试运行」确认第一条字段定位正常，再正式录入。
- 重复人脉弹窗由扩展自动点击「提交」确认更新，无需手动干预。
