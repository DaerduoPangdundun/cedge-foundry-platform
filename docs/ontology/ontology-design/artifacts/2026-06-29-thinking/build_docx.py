from __future__ import annotations

from pathlib import Path

from docx import Document
from docx.enum.table import WD_ALIGN_VERTICAL, WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Pt, RGBColor


OUT_DIR = Path(__file__).resolve().parent
DOCX_PATH = OUT_DIR / "ontology-design-thinking-2026-06-29.docx"

BLUE = RGBColor(46, 116, 181)
DARK_BLUE = RGBColor(31, 77, 120)
INK = RGBColor(20, 30, 40)
MUTED = RGBColor(90, 97, 110)
LIGHT_FILL = "F2F4F7"
CALLOUT_FILL = "F4F6F9"
GREEN_FILL = "EAF6EE"
GOLD_FILL = "FFF4D6"
RED_FILL = "FCE8E6"


def set_run_font(run, size=None, bold=None, color=None):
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
    paragraph.paragraph_format.space_before = Pt(before)
    paragraph.paragraph_format.space_after = Pt(after)
    paragraph.paragraph_format.line_spacing = line


def set_cell_shading(cell, fill: str):
    tc_pr = cell._tc.get_or_add_tcPr()
    shd = tc_pr.find(qn("w:shd"))
    if shd is None:
        shd = OxmlElement("w:shd")
        tc_pr.append(shd)
    shd.set(qn("w:fill"), fill)


def set_cell_margins(cell, top=80, bottom=80, start=120, end=120):
    tc_pr = cell._tc.get_or_add_tcPr()
    tc_mar = tc_pr.first_child_found_in("w:tcMar")
    if tc_mar is None:
        tc_mar = OxmlElement("w:tcMar")
        tc_pr.append(tc_mar)
    for name, value in {"top": top, "bottom": bottom, "start": start, "end": end}.items():
        node = tc_mar.find(qn(f"w:{name}"))
        if node is None:
            node = OxmlElement(f"w:{name}")
            tc_mar.append(node)
        node.set(qn("w:w"), str(value))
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
            if row_idx == 0:
                set_cell_shading(cell, header_fill)
            for paragraph in cell.paragraphs:
                set_paragraph_spacing(paragraph, after=2, line=1.10)
                for run in paragraph.runs:
                    set_run_font(run, size=9.5, bold=(row_idx == 0), color=INK)


def configure_document(doc):
    section = doc.sections[0]
    section.page_width = Inches(8.5)
    section.page_height = Inches(11)
    section.top_margin = Inches(1)
    section.bottom_margin = Inches(1)
    section.left_margin = Inches(1)
    section.right_margin = Inches(1)
    section.header_distance = Inches(0.492)
    section.footer_distance = Inches(0.492)

    normal = doc.styles["Normal"]
    normal.font.name = "Calibri"
    normal._element.rPr.rFonts.set(qn("w:eastAsia"), "Microsoft YaHei")
    normal.font.size = Pt(11)
    normal.font.color.rgb = INK
    normal.paragraph_format.space_after = Pt(6)
    normal.paragraph_format.line_spacing = 1.10

    for style_name in ("Heading 1", "Heading 2", "Heading 3"):
        style = doc.styles[style_name]
        style.font.name = "Calibri"
        style._element.rPr.rFonts.set(qn("w:eastAsia"), "Microsoft YaHei")

    header = section.header.paragraphs[0]
    header.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    set_paragraph_spacing(header, after=0)
    r = header.add_run("Ontology Design Brief")
    set_run_font(r, 9, False, MUTED)

    footer = section.footer.paragraphs[0]
    footer.alignment = WD_ALIGN_PARAGRAPH.CENTER
    set_paragraph_spacing(footer, after=0)
    r = footer.add_run("Foundry Platform internal design note - 2026-06-29")
    set_run_font(r, 9, False, MUTED)


def add_heading(doc, text, level=1):
    p = doc.add_paragraph()
    p.style = f"Heading {level}"
    r = p.add_run(text)
    if level == 1:
        set_run_font(r, 16, True, BLUE)
        set_paragraph_spacing(p, before=16, after=8)
    elif level == 2:
        set_run_font(r, 13, True, BLUE)
        set_paragraph_spacing(p, before=12, after=6)
    else:
        set_run_font(r, 12, True, DARK_BLUE)
        set_paragraph_spacing(p, before=8, after=4)
    return p


def add_para(doc, text="", bold=False, color=INK, size=11, after=6):
    p = doc.add_paragraph()
    set_paragraph_spacing(p, after=after)
    r = p.add_run(text)
    set_run_font(r, size, bold, color)
    return p


def add_bullet(doc, text):
    p = doc.add_paragraph(style="List Bullet")
    set_paragraph_spacing(p, after=6, line=1.167)
    r = p.add_run(text)
    set_run_font(r, 10.5, False, INK)


def add_number(doc, text):
    p = doc.add_paragraph(style="List Number")
    set_paragraph_spacing(p, after=6, line=1.167)
    r = p.add_run(text)
    set_run_font(r, 10.5, False, INK)


def add_meta_line(doc, label, value):
    p = doc.add_paragraph()
    set_paragraph_spacing(p, after=2, line=1.05)
    r1 = p.add_run(f"{label}: ")
    set_run_font(r1, 10.5, True, INK)
    r2 = p.add_run(value)
    set_run_font(r2, 10.5, False, INK)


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


def add_source_note(doc, text):
    p = doc.add_paragraph()
    set_paragraph_spacing(p, before=4, after=4, line=1.05)
    r = p.add_run(text)
    set_run_font(r, 9, False, MUTED)


def build_document():
    doc = Document()
    configure_document(doc)

    title = doc.add_paragraph()
    set_paragraph_spacing(title, before=10, after=4, line=1.05)
    r = title.add_run("本体设计思想说明")
    set_run_font(r, 24, True, RGBColor(0, 0, 0))

    subtitle = doc.add_paragraph()
    set_paragraph_spacing(subtitle, after=14, line=1.05)
    r = subtitle.add_run("Ontology-first operating model for Foundry Platform")
    set_run_font(r, 13, False, MUTED)

    add_meta_line(doc, "日期", "2026-06-29")
    add_meta_line(doc, "定位", "单独解释本体思想，不作为 simulation 文档的附属章节。")
    add_meta_line(doc, "读者", "平台设计、后端、前端、数据连接、智能体、后续小镇/城市推演相关同事。")

    add_callout(
        doc,
        "核心判断",
        "本体不是数据库表的中文名，也不是 UI 菜单。它是平台对业务世界的稳定解释层：定义对象是什么、对象之间如何连接、哪些动作可以作用于哪些对象、权限和审计如何跟随这些对象流动。源系统不是中心，本体才是语义和运营中心。",
        fill=GREEN_FILL,
    )

    add_heading(doc, "1. 本体到底是什么", 1)
    add_para(doc, "本体是平台里的“业务世界模型”。它不等同于某个数据源，也不等同于某张表。它把来自 ERP、PLM、CRM、文件、人工录入、仿真或其他连接器的数据，解释成可被平台统一理解的对象、关系、动作和约束。")
    add_para(doc, "在这个思想里，系统首先不问“这条数据来自哪个软件界面”，而问“这是什么对象、它和谁有关系、谁可以看它、谁可以对它执行什么动作、执行后会留下什么证据”。")
    add_bullet(doc, "对象：资产、订单、零件、人员、居民、家庭、设施、事件、政策、应用、数据源。")
    add_bullet(doc, "关系：属于、依赖、影响、上游、下游、位于、负责、引用、派生。")
    add_bullet(doc, "动作：审批、写回、调度、生成、验证、发布、执行、模拟、回滚。")
    add_bullet(doc, "约束：权限、ObjectSet 范围、数据源 lineage、动作目标、治理状态、审计记录。")

    add_heading(doc, "2. 为什么源系统不是中心", 1)
    add_para(doc, "如果以源系统为中心，平台会变成多个软件入口的拼接：Windchill 一套逻辑，CRM 一套逻辑，文件系统一套逻辑，simulation 又一套逻辑。这样短期能做 demo，长期会让权限、动作、分析、智能体和审计全部割裂。")
    add_para(doc, "本体优先的路线，是把源系统降为事实来源和执行通道，把业务语义提升为平台中心。源系统仍然重要，但它不应该决定平台的产品边界。平台应该通过本体把不同来源的事实统一成可治理对象。")
    add_callout(
        doc,
        "一句话",
        "数据源负责提供事实，本体负责解释事实，平台能力围绕被解释后的对象运转。",
        fill=CALLOUT_FILL,
    )

    add_heading(doc, "3. 本体的五个核心构件", 1)
    table = doc.add_table(rows=1, cols=4)
    set_table_geometry(table, [1500, 2600, 2860, 2400])
    for i, text in enumerate(["构件", "回答的问题", "应该承载", "不应该变成"]):
        table.cell(0, i).text = text
    rows = [
        ["Object Type", "世界里有哪些稳定对象？", "字段、主键、展示字段、数据源映射、生命周期。", "随手写的接口 DTO 或 UI 卡片。"],
        ["Relationship", "对象之间怎样连接？", "link type、方向、基数、上下游、影响关系。", "前端临时 join 或硬编码引用。"],
        ["ObjectSet", "这次操作针对哪一组对象？", "查询条件、物化对象、membership version、访问决策。", "纯文本筛选条件或浏览器状态。"],
        ["Action", "谁能对对象做什么？", "primary object、affected objects、effect objects、校验、dry-run、执行。", "按钮点击事件或源系统私有接口。"],
        ["Policy / Security", "谁能看、用、改、执行？", "read/write/use 权限、策略状态、principal、审计。", "只在前端隐藏按钮。"],
    ]
    for row in rows:
        cells = table.add_row().cells
        for i, text in enumerate(row):
            cells[i].text = text
    style_table(table)
    add_source_note(doc, "表 1 - 本体思想里的核心构件。")

    add_heading(doc, "4. 本体如何把平台能力串起来", 1)
    add_para(doc, "本体不是一个孤立模块，而是平台能力的中枢。它把数据连接、对象查询、分析、Workshop、Agent Studio、动作治理、写回、asset graph 和 simulation 都放在同一套语义上。")
    add_number(doc, "Data Connection 把外部数据同步或预览进平台，并带上 source instance、sync snapshot、ontology data-source mapping。")
    add_number(doc, "Object Provider 根据本体定义把源数据物化为对象记录和链接。")
    add_number(doc, "ObjectSet 把一组对象变成可保存、可授权、可复用的执行目标。")
    add_number(doc, "Analysis、Workshop、Agent Studio 读取本体和 ObjectSet，而不是各自发明对象语义。")
    add_number(doc, "Action validation 和 governed write 根据本体绑定验证目标，避免自由文本写回。")
    add_number(doc, "Asset Graph 把对象、应用、动作、数据源、能力、同步记录、agent、webhook 等资产连成可追踪依赖图。")

    add_heading(doc, "5. 本体和数据库的关系", 1)
    add_para(doc, "数据库是存储手段，本体是解释框架。PostgreSQL 可以保存本体草稿、发布版本、对象索引、ObjectSet、asset graph、审计和控制面记录，但 PostgreSQL 本身不会自动产生业务语义。")
    add_para(doc, "更准确的说法是：数据库保存本体和本体化后的事实；本体定义这些事实应该如何被理解和使用。")
    add_bullet(doc, "表结构回答字段如何存储，本体回答字段代表什么。")
    add_bullet(doc, "外键回答记录如何关联，本体回答关系在业务里意味着什么。")
    add_bullet(doc, "SQL 查询回答取哪些行，本体 ObjectSet 回答这组对象是否可被用于某个动作。")
    add_bullet(doc, "审计表回答谁做过什么，本体让审计能解释涉及哪些对象、动作、关系和结果。")

    add_heading(doc, "6. 本体和动作治理", 1)
    add_para(doc, "动作必须绑定本体。一个 ActionType 不应该只是某个按钮或某个源系统 API；它应该说明自己作用于什么主对象、影响哪些对象、产生哪些效果对象，以及执行前需要什么校验。")
    add_para(doc, "这会让写回、dry-run、审批、simulation preview 和真实执行共享同一个目标模型。平台可以拒绝不合法的 ObjectSet，也可以在审计里解释这次动作为什么允许、影响了谁、是否经过治理。")
    add_callout(
        doc,
        "设计防线",
        "自由文本目标可以作为兼容路径，但不应该成为真实写回路径。真实动作应该绑定 saved ObjectSet、通过对象类型兼容性检查，并把 target validation 带入 proposal、dry-run、execution 和 audit。",
        fill=GOLD_FILL,
    )

    add_heading(doc, "7. 本体和智能体", 1)
    add_para(doc, "智能体如果只看自然语言上下文，很容易变成“会说但不懂平台”的助手。本体给智能体提供可执行的世界边界：可见对象、可用 ObjectSet、可调用动作、工具约束、权限和审计目标。")
    add_bullet(doc, "Agent Studio 的应用变量应该绑定 saved backend ObjectSet，不只是 object type id。")
    add_bullet(doc, "智能体运行记录应该保留 ontology trace，让人知道它看了哪些对象、用了哪些工具、建议了哪些动作。")
    add_bullet(doc, "智能体可以解释、推荐和生成方案，但真实动作仍要走本体绑定的校验和治理。")

    add_heading(doc, "8. 本体和 simulation 的边界", 1)
    add_para(doc, "本体不是 simulation，但它给 simulation 提供对象世界。simulation 负责时间演化，本体负责对象意义。")
    add_para(doc, "后续小镇或城市推演里，居民、家庭、区域、设施、服务、政策、资源这些对象应该先被本体定义，再被 simulation 读取为受控快照或 scenario 输入。这样每个居民可以不同，但差异来自稳定对象和关系，而不是写死在前端。")
    add_bullet(doc, "本体定义“居民是什么、居民属于哪个家庭、家庭在哪个区域”。")
    add_bullet(doc, "simulation 定义“这个居民在 tick 中如何变化、受到哪个政策影响、产生什么事件和指标”。")
    add_bullet(doc, "ledger 记录“这次变化如何发生、是否提交、是否可回放”。")

    add_heading(doc, "9. 当前工程落点", 1)
    code_table = doc.add_table(rows=1, cols=3)
    set_table_geometry(code_table, [2500, 3400, 3460])
    for i, text in enumerate(["位置", "承担的本体职责", "设计意义"]):
        code_table.cell(0, i).text = text
    code_rows = [
        ["docs/foundry-platform-architecture.md", "定义 ontology-first operating model。", "源系统不是中心，本体是语义和运营中心。"],
        ["core.objects", "对象、链接、ObjectSet、saved ObjectSet。", "把源数据转成平台可治理对象。"],
        ["core.analysis", "读取 active ontology 和 saved ObjectSet。", "分析输入来自后端本体契约，不是浏览器临时计算。"],
        ["Foundry Config ontology overlays", "本体草稿、发布、导出、预览、审批、导入。", "让本体变成可治理控制面资产。"],
        ["Action registry validation", "校验 action ids、ontology bindings、affected/effect object types。", "防止写行为脱离本体图。"],
        ["core.asset-graph", "汇总对象、数据源、应用、动作、agent、webhook 等依赖。", "把平台资产变成可查询、可 lineage、可 impact 的图。"],
        ["Simulation snapshot adapters", "从 saved ObjectSet 和 ontology services 准备 scenario 输入。", "为本体到推演世界搭桥，但不把真实源系统塞进 tick 内核。"],
    ]
    for row in code_rows:
        cells = code_table.add_row().cells
        for i, text in enumerate(row):
            cells[i].text = text
    style_table(code_table)
    add_source_note(doc, "表 2 - 当前仓库里本体思想已经落到的工程位置。")

    add_heading(doc, "10. 设计原则", 1)
    principles = [
        "本体优先，不以源系统页面或接口命名平台能力。",
        "对象、关系、动作、权限、审计必须一起设计，不要只建字段。",
        "ObjectSet 是动作目标和分析目标的基本单位，不能只留在浏览器状态里。",
        "真实写回必须经过本体绑定、target validation、proposal、dry-run 和 execution audit。",
        "前端可以渲染和组织体验，但对象语义、关系约束和权限判断要由后端契约提供。",
        "插件可以贡献源特定能力，但平台核心不能依赖某个源插件实现。",
        "本体变更要有草稿、验证、发布、导出、审批、导入和审计，不要手改运行时配置。",
        "simulation、agent、analysis、workshop 都应该消费同一套本体语义，而不是各自造一个世界。"
    ]
    for item in principles:
        add_bullet(doc, item)

    add_heading(doc, "11. 如果本体建设完成，会发生什么", 1)
    add_para(doc, "平台会从“多个功能模块并排摆放”变成“围绕业务对象运行的操作系统”。用户看到的不只是数据表或页面，而是一组可解释、可授权、可行动、可审计的对象网络。")
    add_bullet(doc, "B 端流程可以围绕 ObjectSet、Action、Approval 和 Audit 运转。")
    add_bullet(doc, "分析可以直接解释对象关系密度、场景绑定和影响范围。")
    add_bullet(doc, "智能体可以在受控对象世界里工作，而不是靠自然语言猜测目标。")
    add_bullet(doc, "simulation 可以从本体对象生成小镇/城市世界，并把推演结果回写成证据。")
    add_bullet(doc, "插件和源系统可以替换，但平台语义不会跟着散掉。")

    add_heading(doc, "12. 下一步建议", 1)
    add_number(doc, "定义一套最小城市/小镇本体对象：Resident、Household、District、Facility、Service、Resource、Policy。")
    add_number(doc, "把对象关系补完整：resident-in-household、household-in-district、facility-serves-district、policy-affects-object。")
    add_number(doc, "让 ObjectSet 保存和权限校验成为所有行动入口的默认路径。")
    add_number(doc, "把 action ontology binding 写成产品可见的设计资产，而不是藏在代码里。")
    add_number(doc, "继续推进 ontology-to-simulation snapshot adapter，让 sim 从本体对象启动。")
    add_number(doc, "保持本体文档、sim 文档、真实层文档分别归档，不要混成一个大而糊的规划文件。")

    add_heading(doc, "附录：本文依据", 1)
    add_para(doc, "本文基于当前仓库中的平台架构说明和本体相关实现位置整理。它是本体思想说明，不是外部资料调研。")
    add_bullet(doc, "docs/foundry-platform-architecture.md: ontology-first operating model、core.objects、core.analysis、ontology overlays、action registry validation、asset ontology kernel。")
    add_bullet(doc, "apps/api/src/platform/simulation/snapshot-adapters: ontology resource network snapshot adapter 体现本体到 simulation 输入的桥接。")
    add_bullet(doc, "apps/foundry-web / apps/api 的 Workshop、Agent Studio、Analysis、Action validation 相关路径体现 saved ObjectSet 和本体绑定的产品化方向。")

    doc.save(DOCX_PATH)


if __name__ == "__main__":
    build_document()
    print(DOCX_PATH)
