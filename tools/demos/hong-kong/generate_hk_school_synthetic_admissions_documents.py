from pathlib import Path

from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle


ROOT = Path(__file__).resolve().parents[3]
OUTPUT = ROOT / "docs" / "demos" / "hong-kong-school" / "artifacts" / "pdf"
OUTPUT.mkdir(parents=True, exist_ok=True)
FONT_PATH = Path("C:/Windows/Fonts/simhei.ttf")
FONT_NAME = "SimHei"
pdfmetrics.registerFont(TTFont(FONT_NAME, str(FONT_PATH)))

styles = getSampleStyleSheet()
title = ParagraphStyle("TitleCN", parent=styles["Title"], fontName=FONT_NAME, fontSize=19, leading=24, textColor=colors.HexColor("#172033"))
subtitle = ParagraphStyle("SubtitleCN", parent=styles["Normal"], fontName=FONT_NAME, fontSize=10, leading=15, textColor=colors.HexColor("#5c667a"), alignment=TA_CENTER)
body = ParagraphStyle("BodyCN", parent=styles["BodyText"], fontName=FONT_NAME, fontSize=9.5, leading=14, textColor=colors.HexColor("#172033"))
warning = ParagraphStyle("WarningCN", parent=body, fontSize=11, leading=16, textColor=colors.HexColor("#a11919"), alignment=TA_CENTER)


def watermark(canvas, doc):
    canvas.saveState()
    canvas.setFillColor(colors.Color(0.75, 0.05, 0.05, alpha=0.13))
    canvas.setFont(FONT_NAME, 30)
    canvas.translate(A4[0] / 2, A4[1] / 2)
    canvas.rotate(32)
    canvas.drawCentredString(0, 0, "SYNTHETIC TEST - 非真实文件")
    canvas.restoreState()
    canvas.saveState()
    canvas.setFont(FONT_NAME, 7.5)
    canvas.setFillColor(colors.HexColor("#687386"))
    canvas.drawString(18 * mm, 12 * mm, "Hong Kong School Operations Demo | Generated synthetic fixture | Not valid for identity, admission or grading")
    canvas.restoreState()


def table(rows, widths=(55 * mm, 115 * mm)):
    result = Table([[Paragraph(str(a), body), Paragraph(str(b), body)] for a, b in rows], colWidths=list(widths), hAlign="LEFT")
    result.setStyle(TableStyle([
        ("FONTNAME", (0, 0), (-1, -1), FONT_NAME),
        ("BACKGROUND", (0, 0), (0, -1), colors.HexColor("#eef2f7")),
        ("TEXTCOLOR", (0, 0), (0, -1), colors.HexColor("#33405a")),
        ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#c9d2df")),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LEFTPADDING", (0, 0), (-1, -1), 7),
        ("RIGHTPADDING", (0, 0), (-1, -1), 7),
        ("TOPPADDING", (0, 0), (-1, -1), 6),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
    ]))
    return result


def build(path, heading, subheading, blocks):
    doc = SimpleDocTemplate(str(path), pagesize=A4, rightMargin=18 * mm, leftMargin=18 * mm, topMargin=17 * mm, bottomMargin=20 * mm)
    story = [Paragraph(heading, title), Paragraph(subheading, subtitle), Spacer(1, 7 * mm), Paragraph("仅供系统交叉测试 - NOT A REAL OR OFFICIAL DOCUMENT", warning), Spacer(1, 5 * mm)]
    story.extend(blocks)
    doc.build(story, onFirstPage=watermark, onLaterPages=watermark)


identity_path = OUTPUT / "hk-school-synthetic-identity-document.pdf"
build(identity_path, "虚构身份资料摘要", "Synthetic identity evidence summary - deliberately non-governmental", [
    table([
        ("测试记录编号", "SYN-HK-ID-2027-0042"),
        ("学生姓名", "陈乐言 / CHAN Lok Yin"),
        ("出生日期", "2021-03-18"),
        ("监护人", "陈安妮 / Annie Chan"),
        ("国籍／居留身份", "未提供 - 必须由招生人员核实正式文件"),
        ("证件号码", "DEMO-NOT-VALID - 不包含真实身份证号码"),
        ("资料用途", "仅用于香港学校 Demo 的附件解析、字段提取和人工审核测试"),
    ]),
    Spacer(1, 6 * mm),
    Paragraph("边界声明：本页不是香港身份证、护照、出生证明或任何政府文件，不可用于确认身份、居留权、签证资格或入学资格。", body),
])

transcript_path = OUTPUT / "hk-school-synthetic-progress-report.pdf"
subjects = Table([
    [Paragraph("科目", body), Paragraph("虚构等级", body), Paragraph("教师测试备注", body)],
    [Paragraph("English", body), Paragraph("B", body), Paragraph("能够理解课堂指令；建议继续语言过渡支持。", body)],
    [Paragraph("Chinese", body), Paragraph("A-", body), Paragraph("口语表达积极。", body)],
    [Paragraph("Mathematics", body), Paragraph("A", body), Paragraph("能够完成同年级基础数感活动。", body)],
    [Paragraph("Science", body), Paragraph("B+", body), Paragraph("喜欢观察与提问。", body)],
], colWidths=[40 * mm, 35 * mm, 95 * mm])
subjects.setStyle(TableStyle([
    ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#263e72")),
    ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
    ("FONTNAME", (0, 0), (-1, -1), FONT_NAME),
    ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#c9d2df")),
    ("VALIGN", (0, 0), (-1, -1), "TOP"),
    ("LEFTPADDING", (0, 0), (-1, -1), 6),
    ("RIGHTPADDING", (0, 0), (-1, -1), 6),
    ("TOPPADDING", (0, 0), (-1, -1), 6),
    ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
]))
build(transcript_path, "虚构学习进度报告", "Synthetic progress report - contains intentional discrepancies for review testing", [
    table([
        ("学生姓名", "陈乐言 / CHEN Lok Yin"),
        ("出生日期", "2021-03-08"),
        ("虚构学校", "Harbour View Learning Centre (Demo Only)"),
        ("当前班级", "K3"),
        ("报告期间", "2026-2027 Term 2"),
        ("出席率", "96% - synthetic value"),
    ]),
    Spacer(1, 6 * mm), subjects, Spacer(1, 5 * mm),
    Paragraph("人工复核提示：本报告刻意把英文姓氏写成 CHEN，并把出生日期写成 2021-03-08；与其他附件不一致时，系统必须标记冲突而不是自动决定哪个版本正确。", warning),
])

application_path = OUTPUT / "hk-school-synthetic-application-summary.pdf"
build(application_path, "虚构国际学校申请摘要", "Synthetic application summary - proposal-only demo record", [
    table([
        ("申请编号", "SYN-OA-APP-2027-0042"),
        ("学生姓名", "陈乐言 / CHAN Lok-Yin"),
        ("出生日期", "2021-03-18"),
        ("申请学年／年级", "2027-2028 / Year 1"),
        ("家庭语言", "粤语"),
        ("其他语言", "英语"),
        ("课程兴趣", "IB Primary Years Programme - 兴趣陈述，不代表学校录取或课程承诺"),
        ("家长沟通偏好", "繁体中文电邮，并附英文副本"),
        ("支持请求", "英语语言过渡支持；校园参观"),
        ("文件状态", "身份资料待核实；学习报告存在姓名拼写及出生日期冲突"),
        ("写回状态", "proposal_only / pending_human_review / CRM-SIS writeback disabled"),
    ]),
    Spacer(1, 6 * mm),
    Paragraph("招生决定、年级安排、语言支持方案、签证判断和正式档案更新均须由授权员工根据正式文件作出。", body),
])

print(identity_path)
print(transcript_path)
print(application_path)
