from __future__ import annotations

from pathlib import Path

from docx import Document
from docx.enum.section import WD_SECTION
from docx.enum.table import WD_ALIGN_VERTICAL, WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Pt, RGBColor


OUT_DIR = Path(__file__).resolve().parent
DOCX_PATH = OUT_DIR / "sim-ontology-three-layer-design-2026-06-29.docx"

BLUE = RGBColor(46, 116, 181)
DARK_BLUE = RGBColor(31, 77, 120)
INK = RGBColor(20, 30, 40)
MUTED = RGBColor(90, 97, 110)
LIGHT_FILL = "F2F4F7"
CALLOUT_FILL = "F4F6F9"
GREEN_FILL = "EAF6EE"
GOLD_FILL = "FFF4D6"
RED_FILL = "FCE8E6"
BORDER = "D7DBE2"


def set_run_font(run, size: float | None = None, bold: bool | None = None, color: RGBColor | None = None):
    run.font.name = "Calibri"
    run._element.rPr.rFonts.set(qn("w:ascii"), "Calibri")
    run._element.rPr.rFonts.set(qn("w:hAnsi"), "Calibri")
    run._element.rPr.rFonts.set(qn("w:eastAsia"), "Microsoft YaHei")
    if size is not None:
        run.font.size = Pt(size)
    if bold is not None:
        run.bold = bold
    if color is not None:
        run.font.color.rgb = color


def set_paragraph_spacing(paragraph, before=0, after=6, line=1.10):
    fmt = paragraph.paragraph_format
    fmt.space_before = Pt(before)
    fmt.space_after = Pt(after)
    fmt.line_spacing = line


def set_cell_shading(cell, fill: str):
    tc_pr = cell._tc.get_or_add_tcPr()
    shd = tc_pr.find(qn("w:shd"))
    if shd is None:
        shd = OxmlElement("w:shd")
        tc_pr.append(shd)
    shd.set(qn("w:fill"), fill)


def set_cell_margins(cell, top=80, bottom=80, start=120, end=120):
    tc = cell._tc
    tc_pr = tc.get_or_add_tcPr()
    tc_mar = tc_pr.first_child_found_in("w:tcMar")
    if tc_mar is None:
        tc_mar = OxmlElement("w:tcMar")
        tc_pr.append(tc_mar)
    for m, v in {"top": top, "bottom": bottom, "start": start, "end": end}.items():
        node = tc_mar.find(qn(f"w:{m}"))
        if node is None:
            node = OxmlElement(f"w:{m}")
            tc_mar.append(node)
        node.set(qn("w:w"), str(v))
        node.set(qn("w:type"), "dxa")


def set_table_geometry(table, widths):
    table.alignment = WD_TABLE_ALIGNMENT.LEFT
    table.autofit = False
    tbl_pr = table._tbl.tblPr
    tbl_w = tbl_pr.find(qn("w:tblW"))
    if tbl_w is None:
        tbl_w = OxmlElement("w:tblW")
        tbl_pr.append(tbl_w)
    tbl_w.set(qn("w:w"), str(sum(widths)))
    tbl_w.set(qn("w:type"), "dxa")
    tbl_ind = tbl_pr.find(qn("w:tblInd"))
    if tbl_ind is None:
        tbl_ind = OxmlElement("w:tblInd")
        tbl_pr.append(tbl_ind)
    tbl_ind.set(qn("w:w"), "120")
    tbl_ind.set(qn("w:type"), "dxa")
    grid = table._tbl.tblGrid
    if grid is None:
        grid = OxmlElement("w:tblGrid")
        table._tbl.insert(0, grid)
    for child in list(grid):
        grid.remove(child)
    for width in widths:
        col = OxmlElement("w:gridCol")
        col.set(qn("w:w"), str(width))
        grid.append(col)
    for row in table.rows:
        for idx, cell in enumerate(row.cells):
            width = widths[idx]
            tc_pr = cell._tc.get_or_add_tcPr()
            tc_w = tc_pr.find(qn("w:tcW"))
            if tc_w is None:
                tc_w = OxmlElement("w:tcW")
                tc_pr.append(tc_w)
            tc_w.set(qn("w:w"), str(width))
            tc_w.set(qn("w:type"), "dxa")
            cell.width = width
            cell.vertical_alignment = WD_ALIGN_VERTICAL.CENTER
            set_cell_margins(cell)


def style_table(table, header_fill=LIGHT_FILL):
    for row_idx, row in enumerate(table.rows):
        for cell in row.cells:
            for paragraph in cell.paragraphs:
                set_paragraph_spacing(paragraph, after=2, line=1.10)
                for run in paragraph.runs:
                    set_run_font(run, size=9.5, color=INK)
            if row_idx == 0:
                set_cell_shading(cell, header_fill)
                for paragraph in cell.paragraphs:
                    for run in paragraph.runs:
                        set_run_font(run, size=9.5, bold=True, color=INK)


def add_heading(doc, text, level=1):
    paragraph = doc.add_paragraph()
    paragraph.style = f"Heading {level}"
    run = paragraph.add_run(text)
    if level == 1:
        set_run_font(run, 16, True, BLUE)
        set_paragraph_spacing(paragraph, before=16, after=8)
    elif level == 2:
        set_run_font(run, 13, True, BLUE)
        set_paragraph_spacing(paragraph, before=12, after=6)
    else:
        set_run_font(run, 12, True, DARK_BLUE)
        set_paragraph_spacing(paragraph, before=8, after=4)
    return paragraph


def add_para(doc, text="", bold=False, color=INK, size=11, after=6):
    paragraph = doc.add_paragraph()
    set_paragraph_spacing(paragraph, after=after)
    run = paragraph.add_run(text)
    set_run_font(run, size=size, bold=bold, color=color)
    return paragraph


def add_bullet(doc, text):
    paragraph = doc.add_paragraph(style="List Bullet")
    set_paragraph_spacing(paragraph, after=6, line=1.167)
    run = paragraph.add_run(text)
    set_run_font(run, size=10.5, color=INK)
    return paragraph


def add_number(doc, text):
    paragraph = doc.add_paragraph(style="List Number")
    set_paragraph_spacing(paragraph, after=6, line=1.167)
    run = paragraph.add_run(text)
    set_run_font(run, size=10.5, color=INK)
    return paragraph


def add_callout(doc, title, body, fill=CALLOUT_FILL):
    table = doc.add_table(rows=1, cols=1)
    set_table_geometry(table, [9360])
    cell = table.cell(0, 0)
    set_cell_shading(cell, fill)
    p = cell.paragraphs[0]
    set_paragraph_spacing(p, after=3, line=1.10)
    r = p.add_run(title)
    set_run_font(r, 11, True, DARK_BLUE)
    p2 = cell.add_paragraph()
    set_paragraph_spacing(p2, after=0, line=1.10)
    r2 = p2.add_run(body)
    set_run_font(r2, 10.5, False, INK)
    doc.add_paragraph()


def add_meta_line(doc, label, value):
    paragraph = doc.add_paragraph()
    set_paragraph_spacing(paragraph, after=2, line=1.05)
    r1 = paragraph.add_run(f"{label}: ")
    set_run_font(r1, 10.5, True, INK)
    r2 = paragraph.add_run(value)
    set_run_font(r2, 10.5, False, INK)


def add_source_note(doc, text):
    paragraph = doc.add_paragraph()
    set_paragraph_spacing(paragraph, before=4, after=4, line=1.05)
    run = paragraph.add_run(text)
    set_run_font(run, 9, False, MUTED)


def configure_document(doc: Document):
    section = doc.sections[0]
    section.page_width = Inches(8.5)
    section.page_height = Inches(11)
    section.top_margin = Inches(1)
    section.bottom_margin = Inches(1)
    section.left_margin = Inches(1)
    section.right_margin = Inches(1)
    section.header_distance = Inches(0.492)
    section.footer_distance = Inches(0.492)

    styles = doc.styles
    normal = styles["Normal"]
    normal.font.name = "Calibri"
    normal._element.rPr.rFonts.set(qn("w:eastAsia"), "Microsoft YaHei")
    normal.font.size = Pt(11)
    normal.font.color.rgb = INK
    normal.paragraph_format.space_after = Pt(6)
    normal.paragraph_format.line_spacing = 1.10

    for style_name in ("Heading 1", "Heading 2", "Heading 3"):
        style = styles[style_name]
        style.font.name = "Calibri"
        style._element.rPr.rFonts.set(qn("w:eastAsia"), "Microsoft YaHei")

    header_p = section.header.paragraphs[0]
    header_p.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    set_paragraph_spacing(header_p, after=0)
    header_run = header_p.add_run("Sim / Ontology Design Brief")
    set_run_font(header_run, 9, False, MUTED)

    footer_p = section.footer.paragraphs[0]
    footer_p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    set_paragraph_spacing(footer_p, after=0)
    footer_run = footer_p.add_run("Foundry Platform internal design note - 2026-06-29")
    set_run_font(footer_run, 9, False, MUTED)


def build_document():
    doc = Document()
    configure_document(doc)

    title = doc.add_paragraph()
    set_paragraph_spacing(title, before=10, after=4, line=1.05)
    title_run = title.add_run("本体设计思想与 Simulation 三层结构说明")
    set_run_font(title_run, 24, True, RGBColor(0, 0, 0))

    subtitle = doc.add_paragraph()
    set_paragraph_spacing(subtitle, after=14, line=1.05)
    subtitle_run = subtitle.add_run("Foundry Platform / Sim Sandbox / B 端业务共用底座")
    set_run_font(subtitle_run, 13, False, MUTED)

    add_meta_line(doc, "日期", "2026-06-29")
    add_meta_line(doc, "目的", "把本体、simulation、真实世界数据层的边界和协作关系讲清楚，作为后续小镇/城市推演、网页游戏前端、B 端流程复用的共同设计稿。")
    add_meta_line(doc, "当前状态", "已具备后端 ledger、tick/preview authority、worker evidence、共享 sim contract、B 端和 sandbox 双客户端的最小闭环基础；仍不是完整城市级仿真引擎。")

    add_callout(
        doc,
        "一句话定位",
        "本体层定义世界里“有什么、是什么、能和谁发生关系”；simulation 层定义这些对象“随时间怎样变化”；真实世界层提供外部事实、证据和写回边界。ledger 不是全部理论，但它是把推演过程变成可审计、可回放、可对比历史的核心记录。"
    )

    add_heading(doc, "1. 为什么这不是普通记账本", 1)
    add_para(doc, "从表面看，当前 simulation ledger 确实像一个记账本：记录 tick、事件、指标、状态 patch、worker 结果和分支证据。但它记录的不是单纯收支，而是一个模型世界的状态演化。")
    add_para(doc, "普通业务账本回答“发生过什么”。这里的 simulation ledger 还要回答“为什么这样发生、哪些规则参与、如果换一个 action 会怎样、这个结果能否 replay”。因此它更接近推演沙盘的黑匣子记录器。")
    add_bullet(doc, "本体提供稳定语义：居民、家庭、区域、设施、服务、资源、政策、关系、动作。")
    add_bullet(doc, "sim 提供动态机制：tick runner、规则、policy effect、服务队列、行为意图、健康度、分支 preview。")
    add_bullet(doc, "ledger 提供可回放证据：committed tick、backend_preview、client_projection、worker evidence、history diff。")
    add_bullet(doc, "前端提供体验和控制：渲染、操作、手动动作、自动驾驶状态，但不应该成为世界真相来源。")

    add_heading(doc, "2. 三层结构总览", 1)
    add_para(doc, "建议把系统理解为三层，再加一个界面/控制面。三层之间不是上下级写死，而是通过快照、contract、proposal、ledger evidence 交换信息。")

    table = doc.add_table(rows=1, cols=5)
    set_table_geometry(table, [1300, 2300, 2100, 1800, 1860])
    headers = ["层", "核心问题", "应该拥有", "不应该拥有", "当前/未来产物"]
    for idx, text in enumerate(headers):
        table.cell(0, idx).text = text
    rows = [
        [
            "本体层",
            "世界里有哪些对象、关系、动作和约束？",
            "对象类型、字段、关系、ObjectSet、动作契约、权限语义、数据源映射。",
            "每帧推演、具体 tick 规则、临时 UI 状态。",
            "Ontology registry, object providers, saved ObjectSets, action bindings, asset graph。"
        ],
        [
            "Sim 层",
            "对象随时间如何变化？不同选择会产生什么结果？",
            "scenario/run/tick、metrics/events/state patches、preview/commit、policy effects、worker jobs、branch history。",
            "真实数据源私有协议、前端局部草稿作为真相、直接强写外部系统。",
            "simulation ledger, backend rule runners, shared simulation contract, worker evidence。"
        ],
        [
            "真实世界层",
            "外部事实从哪里来，如何进入平台，哪些结果能写回？",
            "connector、sync snapshot、source instance、real write proposal、dry-run、execution audit。",
            "直接插入 sim 内核每个 tick、绕过本体验证、让外部源承担仿真状态。",
            "Data Connection, source materializers, write proposal/dry-run/execution, evidence bundles。"
        ],
        [
            "界面/控制面",
            "人如何看、操作、比较、审核这个世界？",
            "B 端 closed-loop、game sandbox、可视化、按钮、自动驾驶开关、报告。",
            "已提交世界真相、后端规则权威、外部真实写回权威。",
            "foundry-web, sim-sandbox-web, reports, proof bundles。"
        ],
    ]
    for row in rows:
        cells = table.add_row().cells
        for idx, text in enumerate(row):
            cells[idx].text = text
    style_table(table)
    add_source_note(doc, "表 1 - 三层结构与界面控制面的职责边界。")

    add_heading(doc, "3. 核心思想：语义、动力学、证据三件事分开", 1)
    add_heading(doc, "3.1 本体层是稳定语义，不是数据库表的别名", 2)
    add_para(doc, "本体不是把 PostgreSQL 表换一个中文名字。它的作用是给业务世界建稳定概念：什么是居民，居民属于哪个家庭，家庭在哪个区域，区域有哪些设施，政策能影响哪些对象，动作需要什么目标和权限。")
    add_para(doc, "这也是 B 端系统和游戏/沙盘能共用一套数据库的原因：共用的不是 UI，而是对象、关系、动作、权限、审计这些平台语义。B 端可以拿它做治理流程；游戏前端可以拿它生成可推演世界。")

    add_heading(doc, "3.2 Sim 层是时间演化，不是前端动画", 2)
    add_para(doc, "simulation 层关心的是状态如何按 tick 变化。它应该可以在没有前端的情况下运行：创建 scenario，启动 run，提交 tick，生成 metrics/events/state patches，记录 worker evidence，再把结果交给前端渲染。")
    add_para(doc, "前端可以做 preview，也可以做 client projection，但只要进入正式世界历史，就必须能区分 `backend_ledger`、`backend_preview` 和 `client_projection`。这个权威标记已经进入 shared simulation contract。")

    add_heading(doc, "3.3 真实世界层是事实入口和写回边界，不是每帧仿真内核", 2)
    add_para(doc, "真实世界数据会越来越重要，但不应该一上来就强耦合进 tick runner。更稳的方式是：真实层同步外部事实，经过本体验证和 materializer 变成快照或 evidence bundle，再被 simulation 引用。simulation 产生的结果若要影响真实系统，也应该走 proposal、dry-run、execution 的治理链路。")

    add_heading(doc, "4. 数据与控制流", 1)
    add_para(doc, "一个小镇/城市推演闭环可以按下面顺序理解：")
    flow_steps = [
        "真实世界层接入外部数据：source instance、sync snapshot、source health、object provider lineage。",
        "本体层把外部数据解释为对象、关系、ObjectSet、动作目标和权限边界。",
        "sim 层从本体对象或受控快照启动 scenario/run，而不是直接读取所有外部源私有结构。",
        "tick runner 根据规则产出 state patches、metrics、events、policy effects。",
        "ledger commit 写入 `backend_ledger`，preview 写入 `backend_preview`，本地草稿保留为 `client_projection`。",
        "worker queue 承接异步计算或重任务，worker evidence 进入可读证据面。",
        "B 端和游戏前端消费同一套 shared contract：一个侧重报告/闭环证明，一个侧重可视化和交互。"
    ]
    for step in flow_steps:
        add_number(doc, step)

    doc.add_page_break()
    add_callout(
        doc,
        "关键边界",
        "不要让 PostgreSQL 承担实时 ECS 或每帧全量更新；不要让游戏前端成为世界真相来源；不要太早让真实世界连接器进入 simulation 内核。PostgreSQL 更适合权威 ledger、control-plane metadata、run history、object index 和审计记录；实时渲染和高频状态可以由内存、worker、专用时序/空间层逐步承接。",
        fill=GOLD_FILL,
    )

    add_heading(doc, "5. 当前代码位置和已经形成的地基", 1)
    code_table = doc.add_table(rows=1, cols=3)
    set_table_geometry(code_table, [2500, 3300, 3560])
    for idx, text in enumerate(["能力", "当前位置", "意义"]):
        code_table.cell(0, idx).text = text
    code_rows = [
        ["本体中心思想", "docs/foundry-platform-architecture.md", "平台以 ontology-first operating model 为中心，动作、场景、对象集、分析、写回都应该绑定本体。"],
        ["sim 共享契约", "packages/shared/src/simulation.ts", "scenario/run/tick/worker path、authority、runtime guards、worker contracts 开始统一。"],
        ["API sim 路由", "apps/api/src/routes/simulation.ts", "后端负责 scenario、run、tick commit、tick preview、town bootstrap 等权威入口。"],
        ["API shared package export", "apps/api/package.json #shared/simulation", "API runtime/value imports resolve directly to @foundry-platform/shared/simulation, while tsconfig points at packages/shared/dist/simulation.d.ts."],
        ["B 端 sim client", "apps/foundry-web/src/features/simulation/clients", "B 端 minimal closed-loop、worker write/query、ledger summary、报告/receipt/proof 能复用同一套 contract。"],
        ["Game/sandbox runtime", "apps/sim-sandbox-web/src/runtime", "小镇运行控制、worker evidence、town status、API snapshot loading、preview/commit authority 的前端沙盘侧。"],
        ["6-29 进展文档", "docs/simulation/2026-06-29-sim-migration-progress/README.md", "记录 sim 从 UI demo 向 backend-summary-driven runtime loop 迁移的状态。"],
    ]
    for row in code_rows:
        cells = code_table.add_row().cells
        for idx, text in enumerate(row):
            cells[idx].text = text
    style_table(code_table)
    add_source_note(doc, "表 2 - 当前实现和文档证据的位置。")

    add_heading(doc, "6. 为什么它能扩展到小镇和城市", 1)
    add_para(doc, "这条路线有城市级潜力，但城市级不是把当前小镇 UI 放大一千倍。真正能扩展的原因，是对象语义、推演内核、证据记录已经开始分开。")
    add_heading(doc, "6.1 每个居民都可以不一样", 2)
    add_para(doc, "居民差异不应该硬编码在 React 组件里，而应该来自本体：居民 identity、家庭、区域、工作、服务需求、风险状态、行为倾向、政策影响目标。sim 层只消费这些可解释对象，计算行为意图、服务队列、care effectiveness、identity continuity 和 policy effect。")
    add_heading(doc, "6.2 城市不是一个大数组，而是多类对象网络", 2)
    add_para(doc, "城市推演会涉及居民、家庭、街区、道路、设施、服务、企业、资源、政策、预算、事件。这里本体的价值很明显：它把城市拆成稳定对象和关系网络，sim 再按空间、时间、资源、服务和政策规则演化。")
    add_heading(doc, "6.3 大规模计算需要逐步分层", 2)
    add_para(doc, "PostgreSQL 可以承载权威账本、对象索引、配置、审计和查询型 read model，但不适合每帧 ECS、超高频路径搜索或全量粒子状态。后续的大规模时序/空间/仿真计算层应该作为 simulation 的加速/计算子层接入，产物仍回到 ledger/evidence/read model。")

    add_heading(doc, "7. 与网页游戏和 B 端服务的关系", 1)
    add_para(doc, "这个设计很适合“同一套数据库、两个项目使用”。关键是不要混代码，而是共享后端 contract、ledger、对象语义和审计记录。")
    add_bullet(doc, "B 端项目关注：流程、报告、审批、数据连接、审计、closed-loop proof。")
    add_bullet(doc, "游戏/sandbox 项目关注：实时感、地图、居民、政策反馈、分支推演、可视化。")
    add_bullet(doc, "两者共享：本体对象、sim run/tick/worker contract、ledger summary、权限和证据。")
    add_bullet(doc, "两者不共享：React 组件、页面布局、游戏渲染循环、B 端管理界面。")
    add_para(doc, "所以“纯 TS 做成网页游戏”并不矛盾。TypeScript 可以覆盖 shared contract、API、web client、sandbox runtime、worker protocol；GPU 渲染和游戏 UI 可以独立前端项目推进，后端 ledger 仍保留权威性。")

    add_heading(doc, "8. 当前风险和设计防线", 1)
    risk_table = doc.add_table(rows=1, cols=3)
    set_table_geometry(risk_table, [2500, 3430, 3430])
    for idx, text in enumerate(["风险", "为什么危险", "防线"]):
        risk_table.cell(0, idx).text = text
    risk_rows = [
        ["真实层过早强耦合 sim", "tick runner 会被外部源协议污染，后续测试、回放、迁移都困难。", "只通过 snapshot、proposal、evidence bundle 进入 sim。"],
        ["前端成为真相来源", "游戏体验会快，但无法审计、无法 B 端复用、无法多人一致。", "提交历史必须来自 backend_ledger，preview 和 client_projection 明确标记。"],
        ["PostgreSQL 扛实时帧状态", "城市级吞吐、空间计算和高频状态会卡住。", "PG 承担权威账本和 read model；高频计算放到 worker/内存/专用时序空间层。"],
        ["本体变成字段堆砌", "没有关系、动作、权限、数据源 lineage，就无法支撑真实业务。", "对象、关系、ActionType、ObjectSet、provider、asset graph 一起设计。"],
        ["B 端和游戏代码混在一起", "两边迭代节奏不同，UI 和体验会互相拖累。", "独立前端项目，共享 contract 和后端服务。"],
    ]
    for row in risk_rows:
        cells = risk_table.add_row().cells
        for idx, text in enumerate(row):
            cells[idx].text = text
    style_table(risk_table, header_fill=RED_FILL)
    add_source_note(doc, "表 3 - 当前最重要的边界风险。")

    add_heading(doc, "9. 建设完成后会发生什么", 1)
    add_para(doc, "如果三层都打稳，这个系统会从“B 端网页项目里附带一个模拟 demo”变成一个可推演的运营沙盘。它既可以服务业务流程，也可以服务游戏化/城市模拟。")
    add_bullet(doc, "用户能创建一个小镇或城市 scenario，选择居民结构、资源、设施、政策和外部事件。")
    add_bullet(doc, "系统能提交 tick，产生可回放历史，比较不同政策分支的居民压力、服务队列、预算和设施瓶颈。")
    add_bullet(doc, "B 端能把推演变成报告、审批、closed-loop proof；游戏前端能把同一结果渲染成可操作沙盘。")
    add_bullet(doc, "真实世界数据可以作为 scenario 的初始化或校准证据，但不会直接破坏 sim 内核的可回放性。")
    add_bullet(doc, "后续 AI 可以作为 planner、解释器、策略生成器或居民行为模型接入，但不要替代 ledger 和规则层的权威记录。")

    add_heading(doc, "10. 下一步建议", 1)
    add_para(doc, "下一阶段建议继续沿着“小而闭合”的方向推进，而不是一次性追求完整城市引擎。")
    next_steps = [
        "定义一个最小 Ontology-to-Sim bootstrap：居民、家庭、区域、设施、服务、资源、政策七类对象即可。",
        "让 town scenario 初始化显式引用本体对象或 materialized snapshot，而不是手写 UI fixture。",
        "继续把 sim API paths、response guards、worker protocol、authority checks 放进 shared contract。",
        "增加一个居民级 policy effect 追踪闭环：某居民/家庭被哪个政策影响、持续多久、产生什么指标变化。",
        "把实时渲染和后端权威提交分开：前端可以 GPU/Canvas/WebGL 快速表现，commit 仍走 backend ledger。",
        "在文档上继续按日期归档，保持每个规划主题独立文件夹。"
    ]
    for step in next_steps:
        add_bullet(doc, step)

    add_heading(doc, "附录：本文依据", 1)
    add_para(doc, "本文不是外部调研报告，而是基于当前仓库设计和 2026-06-29 sim 迁移状态整理出的内部架构说明。")
    add_bullet(doc, "docs/foundry-platform-architecture.md: ontology-first operating model、core.objects、core.analysis、object providers、asset ontology kernel。")
    add_bullet(doc, "docs/simulation/2026-06-29-sim-migration-progress/README.md: backend-summary-driven sim loop、tick authority、worker write/query、shared sim contract、ontology/sim position。")
    add_bullet(doc, "packages/shared/src/simulation.ts: simulation routes/builders、worker contracts、tick authority、runtime guards。")
    add_bullet(doc, "apps/api/src/routes/simulation.ts: scenario/run/tick/preview/town bootstrap backend route boundary。")
    add_bullet(doc, "apps/foundry-web 与 apps/sim-sandbox-web: B 端 closed-loop 和 game/sandbox 侧分别消费同一套 sim contract。")

    doc.save(DOCX_PATH)


if __name__ == "__main__":
    build_document()
    print(DOCX_PATH)
