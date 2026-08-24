import csv

INPUT = r'D:\Users\liuch\Downloads\汇总表_7-09_表格.csv'
OUTPUT = r'D:\Users\liuch\Desktop\2026暑\miracleplus_workflow\contacts.plugin.ready.utf8.csv'

CORPORATE_DOMAINS = {
    'pingan.com.cn', 'nvidia.com', 'meta.com',
    'alibaba-inc.com', 'huawei.com',
}
CORP_KEYWORDS = ['nvidia', 'meta ai', 'ping an', 'alibaba', 'amap', 'huawei']


def domain_of(email):
    return email.strip().lower().split('@')[-1] if '@' in email else ''


def completeness(row):
    return sum(1 for v in row.values() if v and str(v).strip())


def build_intro(row):
    parts = []
    org = (row.get('所在机构') or '').strip()
    if org:
        parts.append(f'机构：{org}')
    title = (row.get('论文标题') or '').strip()
    if title:
        parts.append(f'论文：《{title}》')
    direction = (row.get('研究方向标签') or '').strip()
    if direction:
        parts.append(f'研究方向：{direction}')
    keywords = (row.get('关键词') or '').strip()
    if keywords:
        parts.append(f'关键词：{keywords}')
    link = (row.get('论文链接') or '').strip()
    if link:
        parts.append(f'论文链接：{link}')
    return '；'.join(parts)


def identity(row):
    email = (row.get('联系方式') or '').strip()
    org = (row.get('所在机构') or '').lower()
    if domain_of(email) in CORPORATE_DOMAINS or any(k in org for k in CORP_KEYWORDS):
        return '在职员工'
    return '科研学者'


def main():
    with open(INPUT, encoding='utf-8-sig', newline='') as f:
        rows = list(csv.DictReader(f))
    total = len(rows)
    kept_records = []
    email_pos = {}
    email_score = {}
    dropped = []
    for i, row in enumerate(rows, 1):
        name = (row.get('姓名') or '').strip()
        email = (row.get('联系方式') or '').strip()
        ctype = (row.get('联系方式类型') or '').strip()
        in_db = (row.get('是否在人脉库') or '').strip()
        if not name:
            dropped.append((i, name, email, '姓名为空')); continue
        if ctype and ctype != '邮箱':
            dropped.append((i, name, email, f'联系方式类型非邮箱({ctype})')); continue
        if not email or '@' not in email:
            dropped.append((i, name, email, '邮箱为空或格式错误')); continue
        if in_db and in_db != '否':
            dropped.append((i, name, email, f'已在人脉库({in_db})')); continue
        key = email.lower()
        rec = {
            '姓名': name, '邮箱': email,
            '线索介绍': build_intro(row),
            '线索标签': '有技术',
            '身份画像': identity(row),
        }
        score = completeness(row)
        if key in email_pos:
            if score > email_score[key]:
                pos = email_pos[key]
                kept_records[pos] = rec
                email_score[key] = score
            else:
                dropped.append((i, name, email, '重复邮箱(保留更完整行)'))
        else:
            email_pos[key] = len(kept_records)
            email_score[key] = score
            kept_records.append(rec)
    with open(OUTPUT, 'w', encoding='utf-8-sig', newline='') as f:
        w = csv.DictWriter(f, fieldnames=['姓名', '邮箱', '线索介绍', '线索标签', '身份画像'])
        w.writeheader()
        w.writerows(kept_records)
    print('=== 处理总结 ===')
    print(f'输入文件: {INPUT}')
    print(f'输出文件: {OUTPUT}')
    print(f'原始数据行数: {total}')
    print(f'保留行数: {len(kept_records)}')
    print(f'丢弃行数: {len(dropped)}')
    for i, name, email, reason in dropped:
        print(f'  丢弃 第{i}行 {name}|{email}: {reason}')
    if kept_records:
        print(f'第一条记录: 姓名={kept_records[0]["姓名"]}, 邮箱={kept_records[0]["邮箱"]}')
    from collections import Counter
    print('身份画像分布:', dict(Counter(r['身份画像'] for r in kept_records)))
    print('编码: UTF-8 with BOM (utf-8-sig)')


main()
