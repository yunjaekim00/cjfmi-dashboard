// 美 소비 분석 시트 — us_consumption/US_consumption_raw.xlsx 맨 앞의 빨간 탭 (사용자 지시, 2026-12-11)
//   가계지출조사(CE) 마이크로데이터 집계로 소비 구조 변화 · 가구 특성별 변화를, PCE 로 최근 변화 양상을 정리한다. 명목 기준.
//   A4 세로로 인쇄했을 때 문단 · 표 · 그래프가 쪽 사이에서 잘리지 않게 줄 높이를 더해 쪽 나눔을 직접 넣는다.
//
// 문장 속 수치는 모두 자료에서 계산해 넣는다. 다만 "무엇이 눈에 띄는가"라는 판단(어느 항목을 문장에 올릴지)은
// 2026-12-11 자료(CE 2017~2025, PCE ~2026년 10월)를 보고 사람이 고른 것이다 — 자료가 바뀌면 문장을 다시 읽어 본다.

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
function colName(n) {
  let s = "";
  for (let i = n + 1; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s;
  return s;
}

// ── 색 (사용자 취향: 흐리지도 어둡지도 않게, 메인 선 #0000FF) ──
const BLUE = "0000FF";
const BAND = "006ECD";
const ORANGE = "FF8A00";
const SKY = "8CC8FF";
const GREEN = "00A651";
const INK = "111111";
const LINE = "7F7F7F";
const HEAD_FILL = "DCEBFA";
const FONT = "맑은 고딕";

// ── 서식 모음: 앞의 넷(0 기본 · 1 굵게 · 2 천 단위 · 3 소수 셋째 자리)은 raw 시트가 쓰는 것 ──
export class Styles {
  constructor() {
    this.fonts = [`<font><sz val="11"/><name val="${FONT}"/></font>`, `<font><b/><sz val="11"/><name val="${FONT}"/></font>`];
    this.fills = [`<fill><patternFill patternType="none"/></fill>`, `<fill><patternFill patternType="gray125"/></fill>`];
    this.borders = [`<border><left/><right/><top/><bottom/><diagonal/></border>`];
    this.numFmts = new Map([["0.000", 164]]);
    this.xfs = [
      `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>`,
      `<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>`,
      `<xf numFmtId="3" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>`,
      `<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>`,
    ];
    this.cache = new Map();
  }
  index(list, xml) {
    const at = list.indexOf(xml);
    return at >= 0 ? at : list.push(xml) - 1;
  }
  /** { sz, b, color, fill, border: "all" | "bottom" | "band", h, wrap, indent, fmt } → 서식 번호 */
  get(spec = {}) {
    const key = JSON.stringify(spec);
    if (this.cache.has(key)) return this.cache.get(key);
    const font = this.index(this.fonts, `<font>${spec.b ? "<b/>" : ""}<sz val="${spec.sz ?? 10}"/><color rgb="FF${spec.color ?? INK}"/><name val="${FONT}"/></font>`);
    const fill = spec.fill ? this.index(this.fills, `<fill><patternFill patternType="solid"><fgColor rgb="FF${spec.fill}"/><bgColor indexed="64"/></patternFill></fill>`) : 0;
    const side = (name, on, style = "thin", color = LINE) => (on ? `<${name} style="${style}"><color rgb="FF${color}"/></${name}>` : `<${name}/>`);
    const b = spec.border;
    const border = b
      ? this.index(
          this.borders,
          b === "all"
            ? `<border>${side("left", 1)}${side("right", 1)}${side("top", 1)}${side("bottom", 1)}<diagonal/></border>`
            : b === "bottom"
              ? `<border><left/><right/><top/>${side("bottom", 1, "medium", BAND)}<diagonal/></border>`
              : `<border><left/><right/>${side("top", 1, "medium", BAND)}${side("bottom", 1, "medium", BAND)}<diagonal/></border>`,
        )
      : 0;
    let numFmt = 0;
    if (spec.fmt === "#,##0") numFmt = 3;
    else if (spec.fmt) {
      if (!this.numFmts.has(spec.fmt)) this.numFmts.set(spec.fmt, 164 + this.numFmts.size);
      numFmt = this.numFmts.get(spec.fmt);
    }
    const align = `<alignment horizontal="${spec.h ?? "left"}" vertical="center"${spec.wrap ? ' wrapText="1"' : ""}${spec.indent ? ` indent="${spec.indent}"` : ""}/>`;
    const id = this.xfs.push(`<xf numFmtId="${numFmt}" fontId="${font}" fillId="${fill}" borderId="${border}" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"${numFmt ? ' applyNumberFormat="1"' : ""}>${align}</xf>`) - 1;
    this.cache.set(key, id);
    return id;
  }
  xml() {
    return (
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
      `<numFmts count="${this.numFmts.size}">${[...this.numFmts].map(([code, id]) => `<numFmt numFmtId="${id}" formatCode="${esc(code)}"/>`).join("")}</numFmts>` +
      `<fonts count="${this.fonts.length}">${this.fonts.join("")}</fonts><fills count="${this.fills.length}">${this.fills.join("")}</fills><borders count="${this.borders.length}">${this.borders.join("")}</borders>` +
      `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${this.xfs.length}">${this.xfs.join("")}</cellXfs></styleSheet>`
    );
  }
}

// ── 숫자 서식 · 문장용 표기 (감소는 △ — 사용자 규칙) ──
const FMT = {
  int: "#,##0",
  one: '0.0;"△"0.0',
  pp: '+0.0;"△"0.0;0.0',
};
const money = (v) => Math.round(v).toLocaleString("en-US");
const one = (v) => (v < 0 ? `△${Math.abs(v).toFixed(1)}` : v.toFixed(1));
const pct = (v) => `${one(v)}%`;
const pp = (v) => (v < 0 ? `△${Math.abs(v).toFixed(1)}%p` : `+${v.toFixed(1)}%p`);
const growth = (a, b) => 100 * (b / a - 1);
const cagr = (a, b, years) => 100 * ((b / a) ** (1 / years) - 1);

// ── 그래프 자료 시트: 그래프마다 표 하나, 그래프는 이 칸들을 가리킨다 ──
const DATA_SHEET = "분석_그래프자료";
/** 꺾은선 끝 라벨이 그림 밖으로 나가지 않게 빈 범주를 덧붙인다 */
function padded(spec) {
  if (!spec.lastLabel) return spec;
  const pad = Math.max(1, Math.round(spec.cats.length / 9));
  return { ...spec, pad, cats: [...spec.cats, ...Array(pad).fill(" ")], series: spec.series.map((s) => ({ ...s, values: [...s.values, ...Array(pad).fill(NaN)] })) };
}
class ChartData {
  constructor() {
    this.rows = []; // [ [cell, …] ]  cell: 글 또는 수
  }
  add(title, cats, series) {
    this.rows.push([title]);
    this.rows.push(["", ...series.map((s) => s.name)]);
    const first = this.rows.length + 1;
    cats.forEach((cat, i) => this.rows.push([cat, ...series.map((s) => s.values[i])]));
    const last = this.rows.length;
    this.rows.push([]);
    const ref = (col, r0 = first, r1 = last) => `'${DATA_SHEET}'!$${colName(col)}$${r0}:$${colName(col)}$${r1}`;
    return { cat: ref(0), vals: series.map((_, i) => ref(i + 1)), names: series.map((_, i) => `'${DATA_SHEET}'!$${colName(i + 1)}$${first - 1}`) };
  }
  xml(tabXml) {
    const body = this.rows
      .map((cells, i) => {
        const r = i + 1;
        const title = cells.length === 1;
        return `<row r="${r}">${cells
          .map((v, k) => {
            const ref = `${colName(k)}${r}`;
            if (v === undefined || v === null || v === "") return "";
            if (typeof v === "number") return Number.isFinite(v) ? `<c r="${ref}"><v>${v}</v></c>` : "";
            return `<c r="${ref}" t="inlineStr"${title ? ' s="1"' : ""}><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
          })
          .join("")}</row>`;
      })
      .join("");
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${tabXml}<cols><col min="1" max="1" width="34" customWidth="1"/><col min="2" max="8" width="16" customWidth="1"/></cols><sheetData>${body}</sheetData></worksheet>`;
  }
}

// ── 그래프 XML ──
const NS_C = "http://schemas.openxmlformats.org/drawingml/2006/chart";
const NS_A = "http://schemas.openxmlformats.org/drawingml/2006/main";
const NS_R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const NS_XDR = "http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing";
const rPr = (sz, bold = false, color = INK) => `sz="${sz * 100}" b="${bold ? 1 : 0}"><a:solidFill><a:srgbClr val="${color}"/></a:solidFill><a:latin typeface="${FONT}"/><a:ea typeface="${FONT}"/>`;
const txPr = (sz, bold = false, color = INK) => `<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr ${rPr(sz, bold, color)}</a:defRPr></a:pPr><a:endParaRPr lang="ko-KR"/></a:p></c:txPr>`;
const solid = (color) => `<a:solidFill><a:srgbClr val="${color}"/></a:solidFill>`;
const strCache = (list) => `<c:strCache><c:ptCount val="${list.length}"/>${list.map((v, i) => `<c:pt idx="${i}"><c:v>${esc(v)}</c:v></c:pt>`).join("")}</c:strCache>`;
const numCache = (list, code) => `<c:numCache><c:formatCode>${esc(code)}</c:formatCode><c:ptCount val="${list.length}"/>${list.map((v, i) => (Number.isFinite(v) ? `<c:pt idx="${i}"><c:v>${v}</c:v></c:pt>` : "")).join("")}</c:numCache>`;

/**
 * kind: "col" 세로 막대 · "bar" 가로 막대 · "line" 꺾은선
 * series: [{ name, values, color }] · labels: 값 라벨 · fmt: 값 서식 · skip: 가로축 라벨 간격 · lastLabel: 꺾은선 마지막 점에만 라벨
 */
function chartXml({ kind, title, cats, series, refs, fmt = "#,##0", labels = true, legend = series.length > 1, skip, lastLabel, min, max, labelSize = 9, vertical = false, pad = 0 }) {
  const isBar = kind !== "line";
  // 꺾은선 끝에 값 라벨이 들어갈 빈 자리(자료 시트에는 빈 줄로 들어가 있다)
  const n0 = cats.length - pad;
  const dLbls = (show, color) =>
    `<c:dLbls><c:numFmt formatCode="${esc(fmt)}" sourceLinked="0"/><c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr>${vertical ? txPr(labelSize, false, color ?? INK).replace("<a:bodyPr/>", '<a:bodyPr rot="-5400000" vert="horz"/>') : txPr(labelSize, false, color ?? INK)}` +
    `${isBar ? `<c:dLblPos val="outEnd"/>` : `<c:dLblPos val="t"/>`}<c:showLegendKey val="0"/><c:showVal val="${show ? 1 : 0}"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="0"/><c:showBubbleSize val="0"/></c:dLbls>`;
  const ser = series
    .map((s, i) => {
      const head = `<c:idx val="${i}"/><c:order val="${i}"/><c:tx><c:strRef><c:f>${esc(refs.names[i])}</c:f>${strCache([s.name])}</c:strRef></c:tx>`;
      const data = `<c:cat><c:strRef><c:f>${esc(refs.cat)}</c:f>${strCache(cats)}</c:strRef></c:cat><c:val><c:numRef><c:f>${esc(refs.vals[i])}</c:f>${numCache(s.values, fmt)}</c:numRef></c:val>`;
      if (isBar) return `<c:ser>${head}<c:spPr>${solid(s.color)}</c:spPr><c:invertIfNegative val="0"/>${dLbls(labels)}${data}</c:ser>`;
      const n = n0;
      const last = lastLabel
        ? `<c:dLbls><c:dLbl><c:idx val="${n - 1}"/><c:numFmt formatCode="${esc(fmt)}" sourceLinked="0"/><c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr>${txPr(10, true, s.color)}<c:dLblPos val="${s.pos ?? "r"}"/><c:showLegendKey val="0"/><c:showVal val="1"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="0"/><c:showBubbleSize val="0"/></c:dLbl>` +
          `<c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr><c:showLegendKey val="0"/><c:showVal val="0"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="0"/><c:showBubbleSize val="0"/></c:dLbls>`
        : dLbls(labels, s.color);
      return `<c:ser>${head}<c:spPr><a:ln w="${i === 0 ? 31750 : 22225}" cap="rnd">${solid(s.color)}<a:round/></a:ln></c:spPr><c:marker><c:symbol val="${labels && !lastLabel ? "circle" : "none"}"/>${labels && !lastLabel ? `<c:size val="5"/><c:spPr>${solid(s.color)}<a:ln>${solid(s.color)}</a:ln></c:spPr>` : ""}</c:marker>${last}${data}<c:smooth val="0"/></c:ser>`;
    })
    .join("");
  const horizontal = kind === "bar";
  if (horizontal && min === undefined) {
    const flat = series.flatMap((s) => s.values).filter(Number.isFinite);
    const lo = Math.min(0, ...flat);
    const hi = Math.max(0, ...flat);
    if (lo < 0) {
      min = lo - (hi - lo) * 0.3;
      max = hi + (hi - lo) * 0.18;
    }
  }
  if (horizontal && !skip) skip = 1;
  const group = isBar
    ? `<c:barChart><c:barDir val="${horizontal ? "bar" : "col"}"/><c:grouping val="clustered"/><c:varyColors val="0"/>${ser}<c:gapWidth val="${series.length > 1 ? 70 : 45}"/><c:overlap val="${series.length > 1 ? -5 : 0}"/><c:axId val="1"/><c:axId val="2"/></c:barChart>`
    : `<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>${ser}<c:marker val="1"/><c:axId val="1"/><c:axId val="2"/></c:lineChart>`;
  const axisLine = `<c:spPr><a:ln w="9525">${solid(LINE)}</a:ln></c:spPr>`;
  const catAx =
    `<c:catAx><c:axId val="1"/><c:scaling><c:orientation val="${horizontal ? "maxMin" : "minMax"}"/></c:scaling><c:delete val="0"/><c:axPos val="${horizontal ? "l" : "b"}"/>` +
    `<c:numFmt formatCode="General" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="low"/>${axisLine}${txPr(9)}` +
    `<c:crossAx val="2"/><c:crosses val="autoZero"/><c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/>${skip ? `<c:tickLblSkip val="${skip}"/><c:tickMarkSkip val="${skip}"/>` : ""}<c:noMultiLvlLbl val="0"/></c:catAx>`;
  const scaling = `<c:scaling><c:orientation val="minMax"/>${max !== undefined ? `<c:max val="${max}"/>` : ""}${min !== undefined ? `<c:min val="${min}"/>` : ""}</c:scaling>`;
  // 가로 막대는 값 라벨이 있으므로 값 축을 지운다
  const valAx =
    `<c:valAx><c:axId val="2"/>${scaling}<c:delete val="${horizontal ? 1 : 0}"/><c:axPos val="${horizontal ? "b" : "l"}"/>` +
    `${horizontal ? "" : `<c:majorGridlines><c:spPr><a:ln w="6350">${solid("C8C8C8")}</a:ln></c:spPr></c:majorGridlines>`}` +
    `<c:numFmt formatCode="${esc(fmt)}" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:spPr><a:ln><a:noFill/></a:ln></c:spPr>${txPr(9)}` +
    `<c:crossAx val="1"/><c:crosses val="autoZero"/><c:crossBetween val="between"/></c:valAx>`;
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><c:chartSpace xmlns:c="${NS_C}" xmlns:a="${NS_A}" xmlns:r="${NS_R}"><c:date1904 val="0"/><c:roundedCorners val="0"/>` +
    `<c:chart><c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr ${rPr(10, true)}</a:defRPr></a:pPr><a:r><a:rPr lang="ko-KR" ${rPr(10, true)}</a:rPr><a:t>${esc(title)}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title>` +
    `<c:autoTitleDeleted val="0"/><c:plotArea><c:layout/>${group}${catAx}${valAx}<c:spPr><a:noFill/></c:spPr></c:plotArea>` +
    `${legend ? `<c:legend><c:legendPos val="b"/><c:overlay val="0"/>${txPr(9)}</c:legend>` : ""}<c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart>` +
    `<c:spPr>${solid("FFFFFF")}<a:ln w="9525">${solid(LINE)}</a:ln></c:spPr>${txPr(9)}</c:chartSpace>`
  );
}

// ── A4 세로 시트: 좁은 칸 40개를 깔고 병합으로 표를 짠다 ──
const NCOL = 40;
const COL_WIDTH = 2.25; // 18px (맑은 고딕 11 기준 — 1.625 는 13px 였다, 엑셀로 확인) × 40 = 720px = 7.5인치
const COL_PT = 13.5;
const PAGE_PT = 748; // A4 세로 842pt − 위아래 여백(0.55인치씩 = 79pt) − 여유 15pt
const CHART_ROW_PT = 15;

/** 글자 폭 어림(em) — 한글 · 한자 1, 숫자 0.56, 영문 0.5~0.7 */
function emWidth(text) {
  let w = 0;
  for (const ch of String(text)) {
    if (/[ᄀ-ᇿ　-鿿가-힣＀-￯]/.test(ch) || "→△■▶⇨".includes(ch)) w += 1;
    else if (ch === " ") w += 0.3;
    else if (".,:;'·".includes(ch)) w += 0.28;
    else if ("()[]".includes(ch)) w += 0.36;
    else if (/[0-9]/.test(ch)) w += 0.56;
    else if (/[A-Z%]/.test(ch)) w += 0.72;
    else w += 0.5;
  }
  return w;
}

class Page {
  constructor(name, styles, data) {
    Object.assign(this, { name, styles, data, rows: [], merges: [], breaks: [], charts: [], used: 0, pageHeights: [] });
  }
  get next() {
    return this.rows.length + 1;
  }
  row(height) {
    this.rows.push({ height, cells: [] });
    this.used += height;
    return this.rows.length;
  }
  /** r 줄의 c0 칸부터 span 칸을 하나로 묶어 값을 넣는다 */
  put(r, c0, span, value, spec) {
    const s = this.styles.get(spec);
    const cells = this.rows[r - 1].cells;
    for (let k = 0; k < span; k++) {
      const ref = `${colName(c0 + k)}${r}`;
      if (k > 0 || value === undefined || value === null || value === "" || (typeof value === "number" && !Number.isFinite(value))) cells.push(`<c r="${ref}" s="${s}"/>`);
      else if (typeof value === "number") cells.push(`<c r="${ref}" s="${s}"><v>${value}</v></c>`);
      else cells.push(`<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${esc(value)}</t></is></c>`);
    }
    if (span > 1) this.merges.push(`${colName(c0)}${r}:${colName(c0 + span - 1)}${r}`);
  }
  /** 한 덩어리 — 쪽 끝에 걸리면 통째로 다음 쪽으로 넘긴다 */
  block(fn) {
    const start = this.next;
    const before = this.used;
    fn();
    const height = this.used - before;
    if (before > 0 && before + height > PAGE_PT) {
      this.breaks.push(start - 1);
      this.pageHeights.push(Math.round(before));
      this.used = height;
    }
  }
  pageBreak() {
    if (this.used > 0) {
      this.breaks.push(this.next - 1);
      this.pageHeights.push(Math.round(this.used));
      this.used = 0;
    }
  }
  gap(height = 7) {
    this.row(height);
  }
  /** 여러 줄이 될 수 있는 글 한 칸 */
  text(value, spec, { c0 = 0, span = NCOL, pad = 4 } = {}) {
    const sz = spec.sz ?? 10;
    const avail = span * COL_PT - 8 - (spec.indent ?? 0) * 7;
    const lines = Math.max(1, Math.ceil((emWidth(value) * sz * 1.06) / avail));
    const r = this.row(lines * sz * 1.5 + pad);
    this.put(r, c0, span, value, { ...spec, wrap: true });
  }
  title(main, sub) {
    this.text(main, { sz: 17, b: true, color: BAND }, { pad: 8 });
    if (sub) this.text(sub, { sz: 9.5, color: INK }, { pad: 3 });
    const r = this.row(4);
    this.put(r, 0, NCOL, "", { border: "bottom" });
    this.gap(6);
  }
  band(value) {
    const r = this.row(23);
    this.put(r, 0, NCOL, value, { sz: 12.5, b: true, color: "FFFFFF", fill: BAND, indent: 1 });
    this.gap(5);
  }
  sub(value) {
    const r = this.row(20);
    this.put(r, 0, NCOL, value, { sz: 11.5, b: true, color: BAND, border: "bottom" });
    this.gap(3);
  }
  /** 결론 줄(굵게) + 근거 줄들 */
  point(head, details = []) {
    this.text(`■ ${head}`, { sz: 11, b: true });
    for (const d of details) this.text(`· ${d}`, { sz: 10.5, indent: 2 }, { pad: 3 });
  }
  note(value) {
    this.text(`주 : ${value}`, { sz: 9 }, { pad: 3 });
  }
  /**
   * 표 — spans: 칸마다 차지할 좁은 칸 수(합 40) · fmts: 칸마다 숫자 서식 · bold: 굵게 할 줄 번호
   */
  table({ head, rows, spans, fmts = [], bold = [], size = 10, caption, c0 = 0, chart, minRows = 0 }) {
    if (caption) this.text(caption, { sz: 10, b: true }, { pad: 3 });
    const top = this.next;
    const starts = spans.map((_, i) => spans.slice(0, i).reduce((a, b) => a + b, 0));
    const headSize = size - 0.5;
    const headLines = Math.max(...head.map((h, i) => String(h).split("\n").reduce((n, part) => n + Math.max(1, Math.ceil((emWidth(part) * headSize * 1.07) / (spans[i] * COL_PT - 6))), 0)));
    const hr = this.row(headLines * headSize * 1.42 + 6);
    head.forEach((h, i) => this.put(hr, c0 + starts[i], spans[i], h, { sz: headSize, b: true, fill: HEAD_FILL, border: "all", h: "center", wrap: true }));
    rows.forEach((cells, at) => {
      const r = this.row(size * 1.5 + 3);
      const strong = bold.includes(at);
      cells.forEach((v, i) => {
        const isNum = typeof v === "number";
        this.put(r, c0 + starts[i], spans[i], v, { sz: size, b: strong || undefined, border: "all", h: isNum ? "right" : i === 0 ? "left" : "center", fmt: isNum ? (fmts[i] ?? FMT.int) : undefined, fill: strong ? "F2F7FD" : undefined });
      });
    });
    for (let i = rows.length; i < minRows; i++) this.row(size * 1.5 + 3);
    // 표 오른쪽에 같은 높이로 그래프를 붙인다
    if (chart) {
      chart = padded(chart);
      const width = spans.reduce((a, b) => a + b, 0);
      const refs = this.data.add(`${this.name} — ${chart.title}`, chart.cats, chart.series);
      this.charts.push({ xml: chartXml({ ...chart, refs }), c0: c0 + width + 1, c1: NCOL, r0: top - 1, r1: this.next - 1 });
    }
    this.gap(5);
  }
  /** 그래프 한 줄 — specs 가 둘이면 좌우로 나란히 */
  chartRow(specs, rowsTall = 14) {
    this.row(3);
    const first = this.next;
    for (let i = 0; i < rowsTall; i++) this.row(CHART_ROW_PT);
    const width = Math.floor(NCOL / specs.length);
    specs.map(padded).forEach((spec, i) => {
      const refs = this.data.add(`${this.name} — ${spec.title}`, spec.cats, spec.series);
      const c0 = i * width + (i > 0 ? 1 : 0); // 둘 사이에 한 칸 띄운다
      const c1 = i === specs.length - 1 ? NCOL : (i + 1) * width;
      this.charts.push({ xml: chartXml({ ...spec, refs }), c0, c1, r0: first - 1, r1: first - 1 + rowsTall });
    });
    this.gap(6);
  }
  xml(tabXml) {
    const body = this.rows.map((row, i) => `<row r="${i + 1}" ht="${row.height.toFixed(2)}" customHeight="1">${row.cells.join("")}</row>`).join("");
    return (
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${NS_R}">` +
      `<sheetPr>${tabXml}<pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView showGridLines="0" workbookViewId="0"/></sheetViews>` +
      `<cols><col min="1" max="${NCOL}" width="${COL_WIDTH}" customWidth="1"/></cols><sheetData>${body}</sheetData>` +
      `<mergeCells count="${this.merges.length}">${this.merges.map((m) => `<mergeCell ref="${m}"/>`).join("")}</mergeCells>` +
      `<printOptions horizontalCentered="1"/><pageMargins left="0.35" right="0.35" top="0.55" bottom="0.55" header="0.3" footer="0.3"/>` +
      `<pageSetup paperSize="9" orientation="portrait" fitToWidth="1" fitToHeight="0"/>` +
      `<headerFooter><oddHeader>&amp;R&amp;9CJ미래경영연구원</oddHeader><oddFooter>&amp;C&amp;9&amp;P / &amp;N</oddFooter></headerFooter>` +
      (this.breaks.length ? `<rowBreaks count="${this.breaks.length}" manualBreakCount="${this.breaks.length}">${this.breaks.map((b) => `<brk id="${b}" max="16383" man="1"/>`).join("")}</rowBreaks>` : "") +
      (this.charts.length ? `<drawing r:id="rId1"/>` : "") +
      `</worksheet>`
    );
  }
  drawingXml() {
    const anchors = this.charts
      .map(
        (c, i) =>
          `<xdr:twoCellAnchor editAs="oneCell"><xdr:from><xdr:col>${c.c0}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${c.r0}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from>` +
          `<xdr:to><xdr:col>${c.c1}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${c.r1}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to>` +
          `<xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="${i + 2}" name="차트 ${i + 1}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr>` +
          `<xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="${NS_C}"><c:chart xmlns:c="${NS_C}" xmlns:r="${NS_R}" r:id="rId${i + 1}"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor>`,
      )
      .join("");
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><xdr:wsDr xmlns:xdr="${NS_XDR}" xmlns:a="${NS_A}">${anchors}</xdr:wsDr>`;
  }
  get printArea() {
    return `'${this.name}'!$A$1:$${colName(NCOL - 1)}$${this.rows.length}`;
  }
}

// ── 가계지출조사 항목 (대분류를 22개로 쪼갠 것 — 더하면 총지출) ──
const CE_ITEMS = [
  ["FOODHO", "내식(가정 내 식품)"],
  ["FOODAW", "외식"],
  ["ALCBEV", "주류"],
  ["SHELTE", "주거비(임차료·자가 비용)"],
  ["UTILS", "공공요금·연료"],
  ["HHOPER", "가사 서비스"],
  ["HKPGSU", "가사 소모품"],
  ["HHFURN", "가구·가전"],
  ["APPARE", "의류"],
  ["VEHPUR", "차량 구입"],
  ["GAS", "휘발유·연료"],
  ["VEHOTH", "차량 보험·정비·금융"],
  ["PUBTRA", "대중교통·항공"],
  ["HEALTH", "의료"],
  ["ENTRTA", "오락·여가"],
  ["PERSCA", "개인 위생·미용"],
  ["READIN", "독서"],
  ["EDUCAT", "교육"],
  ["TOBACC", "담배"],
  ["MISC", "기타"],
  ["CASHCO", "현금 기부·증여"],
  ["INSPEN", "개인보험·연금 납부"],
];
/** 가구 특성 표의 비중 변화 칸 */
const SHARE_COLS = [
  ["FOODHO", "내식"],
  ["FOODAW", "외식"],
  ["SHELTE", "주거비"],
  ["VEHPUR", "차량\n구입"],
  ["VEHOTH", "차량\n유지"],
  ["HEALTH", "의료"],
  ["ENTRTA", "오락·\n여가"],
  ["APPARE", "의류"],
  ["EDUCAT", "교육"],
  ["INSPEN", "보험·\n연금"],
];

const GROUP_KO = {
  "Under 25": "25세 미만", "25-34": "25~34세", "35-44": "35~44세", "45-54": "45~54세", "55-64": "55~64세", "65-74": "65~74세", "75 and older": "75세 이상",
  "Lowest 20 percent": "1분위(하위 20%)", "Second 20 percent": "2분위", "Third 20 percent": "3분위", "Fourth 20 percent": "4분위", "Highest 20 percent": "5분위(상위 20%)",
  "One person": "1인", "Two people": "2인", "Three people": "3인", "Four people": "4인", "Five or more people": "5인 이상",
  "Homeowner with mortgage": "자가(대출 있음)", "Homeowner without mortgage": "자가(대출 없음)", Renter: "임차",
  "Born 1945 or earlier": "1945년 이전 출생", "Born 1946-1964": "베이비붐(1946~64)", "Born 1965-1980": "X세대(1965~80)", "Born 1981-1996": "밀레니얼(1981~96)", "Born 1997 or later": "Z세대(1997~)",
};

/** 인구 · 가구 구조 분석용 묶음의 이름 */
const STRUCT_KO = {
  "Single person, under 65": "1인(65세 미만)", "Single person, 65 and older": "1인(65세 이상)", "Married couple only, under 65": "부부만(65세 미만)", "Married couple only, 65 and older": "부부만(65세 이상)",
  "Married couple with children under 18": "부부 + 미성년 자녀", "Married couple with adult children only": "부부 + 성인 자녀만", "Single parent with children under 18": "한부모 + 미성년 자녀", "Other households": "그 밖의 가구",
  "Retired reference person": "가구주 은퇴", "Not retired, 65 and older": "비은퇴(65세 이상)", "Not retired, under 65": "비은퇴(65세 미만)",
  "25-44: Married, with children under 18": "25~44세 : 기혼·자녀 있음", "25-44: Married, no children under 18": "25~44세 : 기혼·자녀 없음",
  "25-44: Not married, with children under 18": "25~44세 : 비혼·자녀 있음", "25-44: Not married, no children under 18": "25~44세 : 비혼·자녀 없음",
  "With child aged 25-34 at home": "25~34세 자녀 동거", "With child aged 18-24 at home": "18~24세 자녀 동거", "No child aged 18-34 at home": "그 밖의 가구",
};
const STRUCT_SHORT = {
  "Single person, under 65": "1인 ~64세", "Single person, 65 and older": "1인 65세~", "Married couple only, under 65": "부부만 ~64세", "Married couple only, 65 and older": "부부만 65세~",
  "Married couple with children under 18": "부부+미성년", "Married couple with adult children only": "부부+성인자녀", "Single parent with children under 18": "한부모+미성년", "Other households": "그 밖",
};
/** 그래프 가로축에 쓸 짧은 이름 */
const CHART_KO = {
  "Under 25": "~24세", "25-34": "25~34", "35-44": "35~44", "45-54": "45~54", "55-64": "55~64", "65-74": "65~74", "75 and older": "75세~",
  "Lowest 20 percent": "1분위", "Highest 20 percent": "5분위",
  "Homeowner with mortgage": "자가(대출)", "Homeowner without mortgage": "자가(무대출)",
  "Born 1945 or earlier": "~1945", "Born 1946-1964": "베이비붐", "Born 1965-1980": "X세대", "Born 1981-1996": "밀레니얼", "Born 1997 or later": "Z세대",
  multi: "다인",
};

export function buildAnalysis({ pumd, pceAnnual, pceMonthly, tabColor }) {
  const styles = new Styles();
  const data = new ChartData();
  const tabXml = `<tabColor rgb="${tabColor}"/>`;
  const pages = [];
  const page = (name) => (pages.push(new Page(name, styles, data)), pages.at(-1));

  // ════════ 가계지출조사 ════════
  const Y0 = pumd.years[0];
  const Y1 = pumd.years.at(-1);
  const YM = 2019; // 코로나 직전
  const span = Y1 - Y0;
  const years = pumd.years;
  const yy = (y) => `'${String(y).slice(2)}`;
  const val = (a, y, code) => (code === "GAS" ? (a[y]?.GASFUE ?? a[y]?.GASOIL) : a[y]?.[code]);
  const share = (a, y, code) => (100 * val(a, y, code)) / a[y].TOTALE;
  const dShare = (a, code) => share(a, Y1, code) - share(a, Y0, code);
  const all = pumd.annual["all|All consumer units"];
  const cuAll = pumd.cu["all|All consumer units"];
  const income = (cu, y) => cu[y]["Income before taxes"];
  const g = (code, a = all, from = Y0, to = Y1) => growth(val(a, from, code), val(a, to, code));
  const v = (code, y = Y1) => val(all, y, code);

  const itemRows = CE_ITEMS.map(([code, label]) => ({ code, label, a: v(code, Y0), b: v(code), growth: g(code), s0: share(all, Y0, code), s1: share(all, Y1, code), d: dShare(all, code) }));
  const byChange = [...itemRows].sort((x, y) => y.d - x.d);
  const shareChart = (title) => ({
    kind: "bar", title, cats: byChange.map((r) => r.label.replace(/\(.*\)/, "")), series: [{ name: `비중 변화(%p, ${Y0}→${Y1})`, values: byChange.map((r) => Number(r.d.toFixed(2))), color: BLUE }], fmt: FMT.pp, legend: false,
  });

  // ── 가구 특성 한 가지를 정리한 줄들 ──
  const charRows = (char, groups) =>
    groups.map((group) => {
      const a = pumd.annual[`${char}|${group}`];
      const cu = pumd.cu[`${char}|${group}`];
      return { group, label: GROUP_KO[group] ?? group, a, cu, t0: a[Y0].TOTALE, tm: a[YM].TOTALE, t1: a[Y1].TOTALE, growth: growth(a[Y0].TOTALE, a[Y1].TOTALE), inc1: income(cu, Y1), inc0: income(cu, Y0), units0: cu[Y0]["Consumer units (thousands)"], unitsL: cu[Y1 - 1]["Consumer units (thousands)"] };
    });
  const find = (rows, group) => rows.find((r) => r.group === group);

  // ════════ PCE ════════
  const mainEnd = pceAnnual.findIndex((r, i) => i > 0 && r.depth === 0);
  const pceRows = pceAnnual.slice(0, mainEnd < 0 ? undefined : mainEnd);
  const monthlyOf = new Map(pceMonthly.map((r) => [r.code, r.series]));
  const total = pceRows[0];
  const months = [...monthlyOf.get(total.code).keys()].sort();
  const lastM = months.at(-1);
  const lastY = Number(lastM.slice(0, 4));
  const lastMo = Number(lastM.slice(5));
  const prevYear = (p) => `${Number(p.slice(0, 4)) - 1}${p.slice(4)}`;
  const ytd = months.filter((p) => p.startsWith(String(lastY)));
  const last3 = months.slice(-3);
  const PY = Math.max(...[...total.series.keys()].map(Number)); // 연간 최근
  const mean = (code, periods) => {
    const s = monthlyOf.get(code);
    const list = periods.map((p) => s?.get(p));
    return list.some((x) => x === undefined) ? NaN : list.reduce((a, b) => a + b, 0) / list.length;
  };
  const yoy = (code, periods) => growth(mean(code, periods.map(prevYear)), mean(code, periods));
  const ann = (row, y) => row.series.get(String(y));
  const pShare = (row, y) => (100 * ann(row, y)) / ann(total, y);
  const pceStat = (row) => ({
    row, level: ann(row, PY) / 1000, s0: pShare(row, Y0), s1: pShare(row, PY), d: pShare(row, PY) - pShare(row, Y0),
    pre: cagr(ann(row, Y0), ann(row, YM), YM - Y0), post: cagr(ann(row, YM), ann(row, PY), PY - YM), last: growth(ann(row, PY - 1), ann(row, PY)), ytd: yoy(row.code, ytd), m3: yoy(row.code, last3),
    contrib: (100 * (mean(row.code, ytd) - mean(row.code, ytd.map(prevYear)))) / mean(total.code, ytd.map(prevYear)),
  });
  const PCE_SHORT = {
    "Personal consumption expenditures": "개인소비지출(PCE)", Goods: "재화", "Durable goods": "내구재", "Nondurable goods": "비내구재", Services: "서비스",
    "Motor vehicles and parts": "자동차·부품", "Furnishings and durable household equipment": "가구·가정용 내구재", "Recreational goods and vehicles": "여가용품·레저 차량", "Other durable goods": "기타 내구재",
    "Food and beverages purchased for off-premises consumption": "가정 내 식품·음료", "Clothing and footwear": "의류·신발", "Gasoline and other energy goods": "휘발유·에너지", "Other nondurable goods": "기타 비내구재",
    "Housing and utilities": "주거·공공요금", "Health care": "보건의료", "Transportation services": "운송 서비스", "Recreation services": "여가 서비스", "Food services and accommodations": "외식·숙박",
    "Financial services and insurance": "금융·보험", "Other services": "기타 서비스",
    "New motor vehicles": "신차", "Net purchases of used motor vehicles": "중고차", "Video, audio, photographic, and information processing equipment and media": "영상·음향·정보기기",
    "Sporting equipment, supplies, guns, and ammunition": "스포츠 용품", "Pharmaceutical and other medical products": "의약품·의료용품", "Recreational items": "여가용 소모품(게임·완구·반려동물 용품 등)",
    "Motor vehicle fuels, lubricants, and fluids": "자동차 연료", "Food and nonalcoholic beverages purchased for off-premises consumption": "가정 내 식품·비알코올 음료", "Alcoholic beverages purchased for off-premises consumption": "가정 내 주류",
    Housing: "주거(임차료·자가 귀속임대료)", "Household utilities": "가정용 공공요금", "Outpatient services": "외래 의료", "Hospital and nursing home services": "병원·요양 서비스", "Motor vehicle services": "자동차 서비스",
    "Public transportation": "대중교통·항공", "Membership clubs, sports centers, parks, theaters, and museums": "회원제 클럽·스포츠센터·공연·박물관", "Audio-video, photographic, and information processing equipment services": "영상·음향·정보 서비스",
    Gambling: "도박(카지노·복권)", "Food services": "외식(음식 서비스)", Accommodations: "숙박", "Financial services": "금융 서비스", Insurance: "보험", Communication: "통신", "Education services": "교육 서비스",
    "Professional and other services": "전문 서비스(법률·회계 등)", "Market-based PCE personal care and clothing services": "개인 미용·의류 서비스", "Social services and religious activities": "사회복지·종교",
    "Household maintenance": "가사 유지 서비스", Garments: "의류", "Other clothing materials and footwear": "신발·기타 의류 소재", "Furniture and furnishings": "가구·실내 장식", "Household appliances": "가전",
    "Personal care products": "개인 위생·미용 제품", "Household supplies": "가정용 소모품", Tobacco: "담배", "Magazines, newspapers, and stationery": "잡지·신문·문구", "Jewelry and watches": "보석·시계",
    "Motor vehicle parts and accessories": "자동차 부품", "Sports and recreational vehicles": "스포츠·레저 차량", "Therapeutic appliances and equipment": "의료 기기(안경·보청기 등)",
    "Glassware, tableware, and household utensils": "식기·주방용품", "Tools and equipment for house and garden": "주택·정원용 공구", "Other recreational services": "기타 여가 서비스",
    "Final consumption expenditures of nonprofit institutions serving households (NPISHs)": "가계 봉사 비영리단체",
  };
  const pName = (row) => {
    const plain = row.label.replace(/\s*\((?:part|parts)?[^)]*\d[^)]*\)\s*$/, "");
    return PCE_SHORT[plain] ?? PCE_SHORT[row.label] ?? plain;
  };
  const byLabel = (label) => pceRows.find((r) => r.label.startsWith(label));
  const P = {
    total, goods: byLabel("Goods"), durable: byLabel("Durable goods"), nondurable: byLabel("Nondurable goods"), services: byLabel("Services"),
    gas: byLabel("Gasoline and other energy goods"), foodHome: byLabel("Food and beverages purchased for off-premises"), foodSvc: pceRows.find((r) => r.label === "Food services"), npish: byLabel("Final consumption expenditures of nonprofit"),
    housing: pceRows.find((r) => r.label === "Housing"), recGoods: byLabel("Recreational goods and vehicles"), finSvc: pceRows.find((r) => r.label === "Financial services"), pubTrans: byLabel("Public transportation"),
    newCar: byLabel("New motor vehicles"), pharma: byLabel("Pharmaceutical and other medical products"), clothing: byLabel("Clothing and footwear"), comm: byLabel("Communication"), edu: byLabel("Education services"),
    recSvc: byLabel("Recreation services"), vehicles: byLabel("Motor vehicles and parts"), health: byLabel("Health care"),
  };
  const npishAt = pceRows.indexOf(P.npish);
  const household = pceRows.slice(0, npishAt < 0 ? undefined : npishAt);
  const cats3 = [...household.filter((r) => r.depth === 3), P.npish].filter(Boolean).map(pceStat);
  const cats4 = household.filter((r) => r.depth === 4 && pShare(r, PY) >= 0.3).map(pceStat);
  const S = Object.fromEntries(Object.entries(P).map(([k, row]) => [k, pceStat(row)]));
  const monthLabel = (p) => `${p.slice(2, 4)}.${Number(p.slice(5))}`;
  const lineMonths = months.filter((p) => p >= `${lastY - 3}M01`);
  const exGas = (periods) => {
    const m = (ps) => mean(total.code, ps) - mean(P.gas.code, ps);
    return growth(m(periods.map(prevYear)), m(periods));
  };
  const monthlyChart = (title) => ({
    kind: "line", title, cats: lineMonths.map(monthLabel), skip: 6, lastLabel: true, labels: false, fmt: "0.0",
    series: [
      { name: "PCE 전체", values: lineMonths.map((p) => Number(yoy(total.code, [p]).toFixed(2))), color: BLUE },
      { name: "재화", values: lineMonths.map((p) => Number(yoy(P.goods.code, [p]).toFixed(2))), color: ORANGE, pos: "t" },
      { name: "서비스", values: lineMonths.map((p) => Number(yoy(P.services.code, [p]).toFixed(2))), color: GREEN, pos: "b" },
    ],
  });
  const ytdLabel = `${lastY}년 1~${lastMo}월`;
  const m3Label = `최근 3개월(${Number(last3[0].slice(5))}~${lastMo}월)`;

  // ════════ 가구 특성 계산 ════════
  const age = charRows("age", pumd.chars.age);
  const inc = charRows("income5", pumd.chars.income5);
  const tenure = charRows("tenure", ["Homeowner with mortgage", "Homeowner without mortgage", "Renter"]);
  const size = charRows("size", pumd.chars.size);
  const gen = charRows("generation", pumd.chars.generation);
  // 다인 가구(2인 이상) = 2인 ~ 5인 이상을 가구 수로 가중 평균
  const multi = (() => {
    const parts = size.slice(1);
    const a = {};
    const cu = {};
    for (const y of years) {
      const w = parts.map((p) => p.cu[y]["Consumer units (thousands)"]);
      const sum = w.reduce((x, z) => x + z, 0);
      a[y] = {};
      for (const code of new Set(parts.flatMap((p) => Object.keys(p.a[y])))) a[y][code] = parts.reduce((x, p, i) => x + (p.a[y][code] ?? 0) * w[i], 0) / sum;
      cu[y] = { "Consumer units (thousands)": sum, "Income before taxes": parts.reduce((x, p, i) => x + income(p.cu, y) * w[i], 0) / sum, "People in consumer unit": parts.reduce((x, p, i) => x + p.cu[y]["People in consumer unit"] * w[i], 0) / sum };
    }
    return { group: "multi", label: "다인(2인 이상)", a, cu, t0: a[Y0].TOTALE, tm: a[YM].TOTALE, t1: a[Y1].TOTALE, growth: growth(a[Y0].TOTALE, a[Y1].TOTALE), inc0: income(cu, Y0), inc1: income(cu, Y1), units0: cu[Y0]["Consumer units (thousands)"], unitsL: cu[Y1 - 1]["Consumer units (thousands)"] };
  })();
  const single = size[0];
  const unitShare = (row, key) => (100 * row[key]) / (key === "units0" ? cuAll[Y0] : cuAll[Y1 - 1])["Consumer units (thousands)"];

  /** 가구 특성 한 가지: 수준 표 + 비중 변화 표 + 그래프 둘 */
  const levelTable = (p, rows, first) =>
    p.table({
      caption: `가구당 연평균 지출과 소득 대비 지출 (달러, %)`,
      spans: [10, 5, 5, 4, 6, 5, 5],
      head: [first, `지출 ${Y0}`, `지출 ${Y1}`, "증가율(%)", `세전소득 ${Y1}`, `지출/소득\n${Y0}(%)`, `지출/소득\n${Y1}(%)`],
      fmts: [null, FMT.int, FMT.int, FMT.one, FMT.int, FMT.one, FMT.one],
      rows: rows.map((r) => [r.label, r.t0, r.t1, r.growth, r.inc1, (100 * r.t0) / r.inc0, (100 * r.t1) / r.inc1]),
    });
  const shareTable = (p, rows, first) =>
    p.table({
      caption: `항목별 지출 비중 변화 (%p, ${Y0}→${Y1})`,
      spans: [10, ...SHARE_COLS.map(() => 3)],
      head: [first, ...SHARE_COLS.map(([, label]) => label)],
      fmts: [null, ...SHARE_COLS.map(() => FMT.pp)],
      rows: rows.map((r) => [r.label, ...SHARE_COLS.map(([code]) => dShare(r.a, code))]),
      size: 9.5,
    });
  const charCharts = (p, rows, what, tall = 13) => {
    const cats = rows.map((r) => CHART_KO[r.group] ?? r.label);
    p.chartRow(
      [
        { kind: "col", title: `${what} 지출 증가율 (%, ${Y0}→${Y1})`, cats, series: [{ name: "지출 증가율", values: rows.map((r) => Number(r.growth.toFixed(1))), color: BLUE }], fmt: "0.0", legend: false },
        {
          kind: "col", title: `${what} 주거비 비중 (%, 총지출 대비)`, cats, fmt: "0.0", vertical: rows.length > 4, labelSize: 8.5,
          series: [
            { name: String(Y0), values: rows.map((r) => Number(share(r.a, Y0, "SHELTE").toFixed(1))), color: SKY },
            { name: String(Y1), values: rows.map((r) => Number(share(r.a, Y1, "SHELTE").toFixed(1))), color: BLUE },
          ],
        },
      ],
      tall,
    );
  };

  const tot = (y) => all[y].TOTALE;
  const ratio = (y) => (100 * tot(y)) / income(cuAll, y);
  const top = byChange.slice(0, 4);
  const bottom = byChange.slice(-4).reverse();
  const foodAwayShare = (y) => (100 * v("FOODAW", y)) / v("FOODTO", y);
  const basis = `자료 : BLS 가계지출조사(CE) 공개 마이크로데이터 집계 ${Y0}~${Y1}년(가구당 연평균, 달러) · BEA 개인소비지출(PCE) ${Y0}년~${lastY}년 ${lastMo}월(월간은 계절조정 연율) · 모두 명목(경상가격) 기준`;

  // ══════════════ 1. 요약 ══════════════
  {
    const p = page("분석_요약");
    p.title("美 소비 구조 변화와 최근 동향 : 요약", basis);
    p.band(`1. 소비 구조 변화 (가계지출조사, ${Y0}→${Y1})`);
    p.point(`가구당 지출 ${money(tot(Y0))} → ${money(tot(Y1))}달러(${pct(growth(tot(Y0), tot(Y1)))}), 늘어난 몫은 주거·차량 유지·연금 납부 등 고정비 성격 항목에 집중`, [
      `비중 확대 : ${top.map((r) => `${r.label} ${pp(r.d)}`).join(", ")}`,
      `비중 축소 : ${bottom.map((r) => `${r.label} ${pp(r.d)}`).join(", ")}`,
    ]);
    p.point(`식비는 내식 중심으로 이동 : 내식 ${pct(g("FOODHO"))} 대 외식 ${pct(g("FOODAW"))}, 식비 중 외식 비중 ${one(foodAwayShare(Y0))}% → ${one(foodAwayShare(Y1))}%`);
    p.point(`여가는 구성 변화 : 케이블·위성 TV ${pct(g("270310"))}, 영상 스트리밍 ${money(v("310243", Y0))} → ${money(v("310243"))}달러, 반려동물 ${pct(g("PETS"))}, 스포츠 관람 ${pct(g("620221"))}`);
    {
      p.band("2. 가구 특성별 변화");
      const rent = find(tenure, "Renter");
      const q1 = inc[0];
      const q5 = inc[4];
      const mil = find(gen, "Born 1981-1996");
      const boom = find(gen, "Born 1946-1964");
      p.point(`주거비 부담 확대는 임차·1인·저소득 가구에 집중, 같은 가구에서 외식 비중 축소 폭도 최대`, [
        `주거비 비중 : 임차 ${one(share(rent.a, Y0, "SHELTE"))}% → ${one(share(rent.a, Y1, "SHELTE"))}%, 1인 가구 ${one(share(single.a, Y0, "SHELTE"))}% → ${one(share(single.a, Y1, "SHELTE"))}%, 소득 1분위 ${one(share(q1.a, Y0, "SHELTE"))}% → ${one(share(q1.a, Y1, "SHELTE"))}%`,
        `외식 비중 : 임차 ${pp(dShare(rent.a, "FOODAW"))}, 1인 가구 ${pp(dShare(single.a, "FOODAW"))}, 소득 1분위 ${pp(dShare(q1.a, "FOODAW"))} (전체 ${pp(dShare(all, "FOODAW"))})`,
      ]);
      p.point(`소득 1분위 지출 증가율 ${pct(q1.growth)}로 5분위(${pct(q5.growth)}) 상회, 1분위 지출은 세전소득의 ${one((100 * q1.t1) / q1.inc1)}%`);
      p.point(`세대 교체 : 밀레니얼 가구 지출 ${pct(mil.growth)} 증가, 베이비붐 가구는 ${pct(boom.growth)} : 소비 주력이 X세대·밀레니얼로 이동`);
      p.point(`1인 가구 비중 ${one(unitShare(single, "units0"))}% → ${one(unitShare(single, "unitsL"))}%(${Y0}→${Y1 - 1}), 지출 증가율 ${pct(single.growth)}로 다인 가구(${pct(multi.growth)}) 상회`);
    }
    {
      p.band(`3. 최근 동향 (PCE, ~${lastY}년 ${lastMo}월)`);
      p.point(`명목 PCE 증가율 ${PY}년 ${pct(S.total.last)} → ${ytdLabel} ${pct(S.total.ytd)}, ${m3Label} ${pct(S.total.m3)}로 확대`, [
        `휘발유·에너지 ${pct(S.gas.last)} → ${pct(S.gas.ytd)} 급반전의 영향 : 이를 뺀 PCE 는 ${pct(exGas(ytd))}로 ${PY}년(${pct(growth(ann(total, PY - 1) - ann(P.gas, PY - 1), ann(total, PY) - ann(P.gas, PY)))})과 유사`,
      ]);
      p.point(`여가용품 ${pct(S.recGoods.ytd)}, 금융 서비스 ${pct(S.finSvc.ytd)}, 대중교통·항공 ${pct(S.pubTrans.ytd)} 호조, 가정 내 식품·음료 ${pct(S.foodHome.ytd)}, 신차 ${pct(S.newCar.ytd)}, 의약품 ${pct(S.pharma.ytd)} 둔화`);
    }
    {
      const pick = [...byChange.slice(0, 6), ...byChange.slice(-6)];
      p.chartRow(
        [
          { kind: "bar", title: `CE 지출 비중 변화 (%p, ${Y0}→${Y1}) : 상·하위 6개`, cats: pick.map((r) => r.label.replace(/\(.*\)/, "")), series: [{ name: "비중 변화", values: pick.map((r) => Number(r.d.toFixed(2))), color: BLUE }], fmt: FMT.pp, legend: false },
          monthlyChart("PCE 전년동월비 (%, 명목)"),
        ],
        12,
      );
      p.note(`CE ${Y1}년은 공개 파일에 10·11월 면접분이 없어 표본이 작음(가구당 평균은 BLS 발표값과 0.3% 이내). 25세 미만·Z세대는 표본이 얇아 변동이 큼.`);
    }
  }

  // ══════════════ 2. 가계지출조사 — 구조 변화 ══════════════
  {
    const p = page("분석_CE_구조변화");
    p.title(`가계지출조사로 본 소비 구조 변화 (${Y0}→${Y1}, 명목)`, `자료 : BLS 가계지출조사(CE) 공개 마이크로데이터 집계 · 소비단위(가구)당 연평균 지출, 경상 달러`);
    {
      p.band("1. 총지출 : 2020년 이후 증가 속도 확대, 소득 대비 지출 비율은 하락");
      p.point(`가구당 연평균 지출 : ${Y0}년 ${money(tot(Y0))}달러 → ${Y1}년 ${money(tot(Y1))}달러 (${pct(growth(tot(Y0), tot(Y1)))}, 연평균 ${pct(cagr(tot(Y0), tot(Y1), span))})`, [
        `${Y0}~${YM}년 연평균 ${pct(cagr(tot(Y0), tot(YM), YM - Y0))} → ${YM}~${Y1}년 ${pct(cagr(tot(YM), tot(Y1), Y1 - YM))}. 2020년 ${pct(growth(tot(2019), tot(2020)))} 후 2021년 ${pct(growth(tot(2020), tot(2021)))}, 2022년 ${pct(growth(tot(2021), tot(2022)))}로 급증, ${Y1}년 ${pct(growth(tot(Y1 - 1), tot(Y1)))}`,
        `세전소득은 ${money(income(cuAll, Y0))} → ${money(income(cuAll, Y1))}달러(${pct(growth(income(cuAll, Y0), income(cuAll, Y1)))})로 지출보다 빠르게 증가 : 소득 대비 지출 비율 ${one(ratio(Y0))}% → ${one(ratio(Y1))}%`,
      ]);
      p.table({
        spans: [8, ...years.map((_, i) => (i < 5 ? 4 : 3))].map((w, i, list) => (i === 0 ? NCOL - list.slice(1).reduce((a, b) => a + b, 0) : w)),
        head: ["", ...years.map(String)],
        fmts: [null, ...years.map(() => FMT.int)],
        rows: [
          ["총지출(달러)", ...years.map((y) => tot(y))],
          ["세전소득(달러)", ...years.map((y) => income(cuAll, y))],
        ],
        size: 9.5,
      });
      p.table({
        spans: [8, ...years.map((_, i) => (i < 5 ? 4 : 3))].map((w, i, list) => (i === 0 ? NCOL - list.slice(1).reduce((a, b) => a + b, 0) : w)),
        head: ["", ...years.map(String)],
        fmts: [null, ...years.map(() => FMT.one)],
        rows: [
          ["지출 증가율(%)", ...years.map((y, i) => (i ? growth(tot(y - 1), tot(y)) : ""))],
          ["지출/소득(%)", ...years.map((y) => ratio(y))],
        ],
        size: 9.5,
      });
      p.chartRow(
        [
          {
            kind: "line", title: `총지출과 세전소득 (${Y0}=100)`, cats: years.map(String), fmt: "0",
            series: [
              { name: "총지출", values: years.map((y) => Number(((100 * tot(y)) / tot(Y0)).toFixed(1))), color: BLUE },
              { name: "세전소득", values: years.map((y) => Number(((100 * income(cuAll, y)) / income(cuAll, Y0)).toFixed(1))), color: ORANGE },
            ],
            labels: false, lastLabel: true, min: 90,
          },
          { kind: "col", title: "총지출 증가율 (%, 전년비)", cats: years.slice(1).map(String), series: [{ name: "증가율", values: years.slice(1).map((y) => Number(growth(tot(y - 1), tot(y)).toFixed(1))), color: BLUE }], fmt: FMT.one, legend: false },
        ],
        13,
      );
    }
    {
      p.band("2. 항목별 비중 : 주거·차량 유지·연금 납부 확대, 의류·교육·외식·오락 축소");
      const inc$ = tot(Y1) - tot(Y0);
      const part = (code) => one((100 * (v(code) - v(code, Y0))) / inc$);
      p.point(`늘어난 지출 ${money(inc$)}달러 중 주거비가 ${part("SHELTE")}%, 개인보험·연금 납부가 ${part("INSPEN")}%, 내식이 ${part("FOODHO")}%, 차량 보험·정비·금융이 ${part("VEHOTH")}% 차지`, [
        `비중 확대 : ${byChange.slice(0, 5).map((r) => `${r.label} ${one(r.s0)}% → ${one(r.s1)}%`).join(", ")}`,
        `비중 축소 : ${byChange.slice(-5).reverse().map((r) => `${r.label} ${one(r.s0)}% → ${one(r.s1)}%`).join(", ")}`,
        `금액 증가율이 10%에 못 미친 항목 : ${itemRows.filter((r) => r.growth < 10).sort((x, y) => x.growth - y.growth).map((r) => `${r.label} ${pct(r.growth)}`).join(", ")}`,
        `주거비는 임차료와 자가 비용(대출이자·재산세·보험·수리)의 합, 개인보험·연금 납부는 대부분 사회보장세·퇴직연금 납입액으로 소득에 연동`,
      ]);
    }
    p.pageBreak();
    {
      p.table({
        caption: `항목별 가구당 연평균 지출과 비중 (달러, %) — 오른쪽은 비중 변화가 큰 순`,
        spans: [9, 4, 4, 3, 3],
        head: ["항목", `${Y0}`, `${Y1}`, `증가율\n(%)`, `변화\n(%p)`],
        fmts: [null, FMT.int, FMT.int, FMT.one, FMT.pp],
        rows: [["총지출", tot(Y0), tot(Y1), growth(tot(Y0), tot(Y1)), ""], ...itemRows.map((r) => [r.label.replace(/\(.*\)/, ""), r.a, r.b, r.growth, r.d])],
        bold: [0],
        size: 9.5,
        chart: shareChart(`지출 비중 변화 (%p, ${Y0}→${Y1})`),
      });
      const lines = [["SHELTE", "주거비", BLUE], ["FOOD", "식비(내식+외식)", ORANGE], ["INSPEN", "개인보험·연금 납부", GREEN], ["VEH", "교통(차량·연료·대중교통)", "E6007E"]];
      const sh = (code, y) => (code === "FOOD" ? share(all, y, "FOODHO") + share(all, y, "FOODAW") : code === "VEH" ? share(all, y, "VEHPUR") + share(all, y, "GAS") + share(all, y, "VEHOTH") + share(all, y, "PUBTRA") : share(all, y, code));
      const small = [["APPARE", "의류", BLUE], ["ENTRTA", "오락·여가", ORANGE], ["EDUCAT", "교육", GREEN], ["PERSCA", "개인 위생·미용", "E6007E"]];
      p.chartRow(
        [
          { kind: "line", title: "주요 항목 지출 비중 추이 (%)", cats: years.map(String), fmt: "0.0", labels: false, lastLabel: true, min: 8, series: lines.map(([code, name, color]) => ({ name, color, values: years.map((y) => Number(sh(code, y).toFixed(2))) })) },
          { kind: "line", title: "선택 소비 항목 지출 비중 추이 (%)", cats: years.map(String), fmt: "0.0", labels: false, lastLabel: true, min: 0, series: small.map(([code, name, color]) => ({ name, color, values: years.map((y) => Number(sh(code, y).toFixed(2))) })) },
        ],
        15,
      );
    }
    p.pageBreak();
    p.block(() => {
      p.band("3. 식생활 : 내식 중심 이동, 외식은 패스트푸드 위주 회복");
      const ff = (y) => all[y]["190400"];
      const fs = (y) => all[y]["190500"];
      p.point(`내식 ${money(v("FOODHO", Y0))} → ${money(v("FOODHO"))}달러(${pct(g("FOODHO"))}), 외식 ${money(v("FOODAW", Y0))} → ${money(v("FOODAW"))}달러(${pct(g("FOODAW"))}) : 식비 중 외식 비중 ${one(foodAwayShare(Y0))}% → ${one(foodAwayShare(Y1))}%`, [
        `외식은 2020년 ${pct(growth(v("FOODAW", 2019), v("FOODAW", 2020)))} 급감 후 회복했으나 ${YM}년 대비 ${pct(g("FOODAW", all, YM))}로 내식(${pct(g("FOODHO", all, YM))})에 미달`,
        `외식 내에서는 패스트푸드 ${money(ff(2022))} → ${money(ff(Y1))}달러(2022년 대비 ${pct(growth(ff(2022), ff(Y1)))}), 풀서비스 식당 ${money(fs(2022))} → ${money(fs(Y1))}달러(${pct(growth(fs(2022), fs(Y1)))})`,
        `내식 품목 : 쇠고기 ${pct(g("BEEF"))}, 달걀 ${pct(g("080110"))}, 비알코올 음료 ${pct(g("NALCBE"))}, 가금류 ${pct(g("POULTR"))} 급증. 우유·크림 ${pct(g("MILKCR"))}, 유지류 ${pct(g("FATSOI"))} 정체`,
        `주류 : 가정 내 ${pct(g("ALCHOM"))}(${money(v("ALCHOM", Y0))} → ${money(v("ALCHOM"))}달러), 가정 외 ${pct(g("ALCAWA"))}. 가정 내 주류는 2020년 ${money(v("ALCHOM", 2020))}달러를 정점으로 감소`,
      ]);
      const foodRows = [
        ["FOODTO", "식비 전체", true], ["FOODHO", "내식(가정 내 식품)", true], ["CERBAK", "  곡물·빵류"], ["ANIMAL", "  육류·가금류·어류·달걀"], ["BEEF", "    쇠고기"], ["080110", "    달걀"],
        ["DAIRY", "  유제품"], ["FRUITV", "  과일·채소"], ["OTHRFO", "  기타 내식"], ["NALCBE", "    비알코올 음료"],
        ["FOODAW", "외식", true], ["ALCHOM", "주류 : 가정 내", true], ["ALCAWA", "주류 : 가정 외", true],
      ];
      p.table({
        caption: "식생활 세부 항목 (가구당 연평균, 달러)",
        spans: [13, 5, 5, 5, 4, 4, 4],
        head: ["항목", `${Y0}`, `${YM}`, `${Y1}`, `증가율(%)\n${yy(Y0)}→${yy(Y1)}`, `증가율(%)\n${yy(YM)}→${yy(Y1)}`, `식비 중\n비중(%)`],
        fmts: [null, FMT.int, FMT.int, FMT.int, FMT.one, FMT.one, FMT.one],
        rows: foodRows.map(([code, label]) => [label, v(code, Y0), v(code, YM), v(code), g(code), g(code, all, YM), code.startsWith("ALC") ? "" : (100 * v(code)) / v("FOODTO")]),
        bold: foodRows.map((r, i) => (r[2] ? i : -1)).filter((i) => i >= 0),
      });
      p.chartRow(
        [
          {
            kind: "line", title: "내식·외식 지출 (가구당 연평균, 달러)", cats: years.map(String), fmt: "#,##0",
            series: [
              { name: "내식", values: years.map((y) => Math.round(v("FOODHO", y))), color: BLUE },
              { name: "외식", values: years.map((y) => Math.round(v("FOODAW", y))), color: ORANGE },
            ],
            labels: false, lastLabel: true,
          },
          {
            kind: "bar", title: `내식 품목별 증가율 (%, ${Y0}→${Y1})`, fmt: "0", legend: false,
            ...(() => {
              const list = [["달걀", "080110"], ["쇠고기", "BEEF"], ["비알코올 음료", "NALCBE"], ["어류·해산물", "FISHSE"], ["가금류", "POULTR"], ["유제품", "DAIRY"], ["돼지고기", "PORK"], ["곡물·빵류", "CERBAK"], ["과일·채소", "FRUITV"], ["유지류", "FATSOI"]]
                .map(([label, code]) => [label, g(code)])
                .sort((x, y) => y[1] - x[1]);
              return { cats: list.map((x) => x[0]), series: [{ name: "증가율", values: list.map((x) => Number(x[1].toFixed(1))), color: BLUE }] };
            })(),
          },
        ],
        13,
      );
      p.note("일기조사 품목 분류가 2023년에 개편되어 과일·채소(가공 채소), 외식 세부(패스트푸드·풀서비스는 2022년부터), 주류 세부 품목은 개편 전후 직접 비교가 어려움. 묶음(내식·외식 등)은 이어짐.");
    });
    p.pageBreak();
    p.block(() => {
      p.band("4. 뷰티·패션 : 미용 서비스와 화장품은 증가, 의류는 정체");
      p.point(`개인 위생·미용 ${money(v("PERSCA", Y0))} → ${money(v("PERSCA"))}달러(${pct(g("PERSCA"))}) : 미용 서비스 ${pct(g("PERSSE"))}, 제품 ${pct(g("PERSPR"))}(화장품·향수·목욕용품 ${pct(g("640310"))})`, [
        `미용 서비스는 2020년 ${pct(growth(v("PERSSE", 2019), v("PERSSE", 2020)))} 후 2021년에 ${YM}년 수준을 회복, 2023년 이후 ${money(v("PERSSE", 2023))}~${money(v("PERSSE", 2024))}달러에서 정체`,
        `의류는 ${money(v("APPARE", Y0))} → ${money(v("APPARE"))}달러(${pct(g("APPARE"))})로 총지출 증가율(${pct(growth(tot(Y0), tot(Y1)))})에 크게 미달 : 비중 ${one(share(all, Y0, "APPARE"))}% → ${one(share(all, Y1, "APPARE"))}%. 신발만 ${pct(g("FOOTWE"))}`,
      ]);
      const beauty = [["PERSCA", "개인 위생·미용", true], ["PERSPR", "  제품"], ["640310", "    화장품·향수·목욕용품"], ["PERSSE", "  서비스(이·미용 등)"], ["APPARE", "의류", true], ["WMNSGR", "  여성·여아"], ["MENBOY", "  남성·남아"], ["FOOTWE", "  신발"]];
      p.table({
        caption: "뷰티·패션 (가구당 연평균, 달러)",
        spans: [12, 4, 4, 4, 4, 4, 4, 4],
        head: ["항목", `${Y0}`, "2019", "2020", "2022", "2024", `${Y1}`, `증가율(%)`],
        fmts: [null, FMT.int, FMT.int, FMT.int, FMT.int, FMT.int, FMT.int, FMT.one],
        rows: beauty.map(([code, label]) => [label, v(code, Y0), v(code, 2019), v(code, 2020), v(code, 2022), v(code, 2024), v(code), g(code)]),
        bold: [0, 4],
      });
    });
    p.block(() => {
      p.band("5. 여가 : 방송에서 스트리밍으로, 관람·체험과 반려동물 확대");
      p.point(`오락·여가 ${money(v("ENTRTA", Y0))} → ${money(v("ENTRTA"))}달러(${pct(g("ENTRTA"))})로 총지출보다 느리게 증가, 내부 구성은 크게 변화`, [
        `케이블·위성 TV ${money(v("270310", Y0))} → ${money(v("270310"))}달러(${pct(g("270310"))}) 대 영상 스트리밍·대여 ${money(v("310243", Y0))} → ${money(v("310243"))}달러, 음원 스트리밍 ${money(v("310350", Y0))} → ${money(v("310350"))}달러`,
        `관람·체험 : 스포츠 경기 ${pct(g("620221"))}, 공연·콘서트 ${pct(g("620213"))}, 헬스·클럽 회원권 ${pct(g("620111"))} 증가. 영화 티켓은 ${pct(g("620215"))}로 ${YM}년 수준 미회복`,
        `반려동물 ${money(v("PETS", Y0))} → ${money(v("PETS"))}달러(${pct(g("PETS"))}) : 오락·여가의 ${one((100 * v("PETS")) / v("ENTRTA"))}%. 완구·취미용품은 ${pct(g("TOYS"))}`,
      ]);
      const leisure = [["케이블·위성 TV", "270310"], ["영상 스트리밍·대여", "310243"], ["음원 스트리밍", "310350"], ["반려동물", "PETS"], ["헬스·클럽 회원권", "620111"], ["공연·콘서트", "620213"], ["스포츠 경기 관람", "620221"], ["영화 티켓", "620215"], ["완구·취미용품", "TOYS"], ["운동·레저 장비", "RECEQU"]];
      p.chartRow(
        [
          {
            kind: "bar", title: `여가 주요 항목 (가구당 연평균, 달러)`, cats: leisure.map((x) => x[0]), fmt: "#,##0", labelSize: 8,
            series: [
              { name: String(Y0), values: leisure.map((x) => Math.round(v(x[1], Y0))), color: SKY },
              { name: String(Y1), values: leisure.map((x) => Math.round(v(x[1]))), color: BLUE },
            ],
          },
          {
            kind: "line", title: "케이블·위성 TV 와 스트리밍 (달러)", cats: years.map(String), fmt: "#,##0",
            series: [
              { name: "케이블·위성 TV", values: years.map((y) => Math.round(v("270310", y))), color: BLUE },
              { name: "영상+음원 스트리밍", values: years.map((y) => Math.round(v("310243", y) + v("310350", y))), color: ORANGE },
            ],
            labels: false, lastLabel: true,
          },
        ],
        18,
      );
    });
  }

  // ══════════════ 3. 가계지출조사 — 가구 특성 ══════════════
  {
    const p = page("분석_CE_가구특성");
    p.title(`가구 특성별 소비 행태 변화 (${Y0}→${Y1}, 명목)`, `자료 : BLS 가계지출조사(CE) 공개 마이크로데이터 집계 · 가구당 연평균 지출, 경상 달러 · 지출/소득은 세전소득 대비`);
    // ── 연령 ──
    p.block(() => {
      const [u25, a25, a35, a45, a55, a65, a75] = age;
      p.band("1. 가구주 연령 : 청년·고령층의 주거비 부담 확대, 45~54세가 최대 지출층");
      p.point(`지출 증가율은 25세 미만 ${pct(u25.growth)}, 45~54세 ${pct(a45.growth)}, 25~34세 ${pct(a25.growth)} 순, 65~74세 ${pct(a65.growth)}로 최저`, [
        `지출 규모 : 45~54세 ${money(a45.t1)}달러 > 35~44세 ${money(a35.t1)}달러 > 55~64세 ${money(a55.t1)}달러. ${Y0}년 대비 45~54세와 35~44세의 격차 확대(${money(a45.t0 - a35.t0)} → ${money(a45.t1 - a35.t1)}달러)`,
        `주거비 비중 : 25세 미만 ${pp(dShare(u25.a, "SHELTE"))}, 75세 이상 ${pp(dShare(a75.a, "SHELTE"))}, 25~34세 ${pp(dShare(a25.a, "SHELTE"))}, 65~74세 ${pp(dShare(a65.a, "SHELTE"))}. 45~54세만 ${pp(dShare(a45.a, "SHELTE"))}`,
        `외식 비중은 전 연령에서 축소, 75세 이상 ${pp(dShare(a75.a, "FOODAW"))}로 최대. 의료 비중(${Y1}) : 65~74세 ${one(share(a65.a, Y1, "HEALTH"))}%, 75세 이상 ${one(share(a75.a, Y1, "HEALTH"))}%로 전체(${one(share(all, Y1, "HEALTH"))}%)를 크게 상회`,
      ]);
      levelTable(p, age, "가구주 연령");
      shareTable(p, age, "가구주 연령");
      charCharts(p, age, "연령별", 10);
    });
    // ── 소득 ──
    p.pageBreak();
    p.block(() => {
      const [q1, q2, q3, q4, q5] = inc;
      p.band("2. 소득 5분위 : 저소득층은 주거·의료·차량 유지비 압박, 고소득층은 연금 납부 확대");
      p.point(`지출 증가율 : 1분위 ${pct(q1.growth)}로 최고, 2분위 ${pct(q2.growth)}로 최저, 3~5분위 ${pct(q4.growth)}~${pct(q3.growth)}`, [
        `5분위 지출은 1분위의 ${(q5.t0 / q1.t0).toFixed(1)}배 → ${(q5.t1 / q1.t1).toFixed(1)}배로 격차 소폭 축소. 5분위가 전체 지출에서 차지하는 몫은 ${one((100 * q5.t0) / inc.reduce((s, r) => s + r.t0, 0))}% → ${one((100 * q5.t1) / inc.reduce((s, r) => s + r.t1, 0))}%로 유지`,
        `1분위는 지출이 세전소득의 ${one((100 * q1.t1) / q1.inc1)}%(${Y0}년 ${one((100 * q1.t0) / q1.inc0)}%), 2분위 ${one((100 * q2.t1) / q2.inc1)}% : 소득보다 지출이 많은 구조 지속. 5분위는 ${one((100 * q5.t1) / q5.inc1)}%`,
        `주거비 비중 : 2분위 ${pp(dShare(q2.a, "SHELTE"))}, 1분위 ${pp(dShare(q1.a, "SHELTE"))}, 3분위 ${pp(dShare(q3.a, "SHELTE"))} 대 5분위 ${pp(dShare(q5.a, "SHELTE"))}. ${Y1}년 1분위 ${one(share(q1.a, Y1, "SHELTE"))}%, 5분위 ${one(share(q5.a, Y1, "SHELTE"))}%`,
        `1분위는 외식 ${pp(dShare(q1.a, "FOODAW"))}, 의류 ${pp(dShare(q1.a, "APPARE"))} 축소, 의료 ${pp(dShare(q1.a, "HEALTH"))}, 차량 유지 ${pp(dShare(q1.a, "VEHOTH"))} 확대`,
        `5분위는 개인보험·연금 납부 ${one(share(q5.a, Y0, "INSPEN"))}% → ${one(share(q5.a, Y1, "INSPEN"))}%(${pp(dShare(q5.a, "INSPEN"))}), 오락·여가 비중 ${one(share(q5.a, Y1, "ENTRTA"))}%로 1분위(${one(share(q1.a, Y1, "ENTRTA"))}%)보다 높은 수준`,
      ]);
      levelTable(p, inc, "소득 5분위");
      shareTable(p, inc, "소득 5분위");
      charCharts(p, inc, "소득 분위별");
    });
    // ── 주거 점유형태 ──
    p.pageBreak();
    p.block(() => {
      const [mort, own, rent] = tenure;
      p.band("3. 주거 점유형태 : 임차 가구의 주거비 비중 30% 돌파, 선택 소비 축소");
      p.point(`임차 가구 주거비 비중 ${one(share(rent.a, Y0, "SHELTE"))}% → ${one(share(rent.a, Y1, "SHELTE"))}%(${pp(dShare(rent.a, "SHELTE"))}), 대출 있는 자가는 ${one(share(mort.a, Y0, "SHELTE"))}% → ${one(share(mort.a, Y1, "SHELTE"))}%(${pp(dShare(mort.a, "SHELTE"))})로 거의 불변`, [
        `임차 가구 주거비 ${money(val(rent.a, Y0, "SHELTE"))} → ${money(val(rent.a, Y1, "SHELTE"))}달러(${pct(g("SHELTE", rent.a))}), 대출 있는 자가 ${pct(g("SHELTE", mort.a))}, 대출 없는 자가 ${pct(g("SHELTE", own.a))}`,
        `임차 가구는 의류 ${pp(dShare(rent.a, "APPARE"))}, 오락·여가 ${pp(dShare(rent.a, "ENTRTA"))}, 외식 ${pp(dShare(rent.a, "FOODAW"))} 축소 : 오락·여가 지출 ${pct(g("ENTRTA", rent.a))}로 사실상 정체`,
        `대출 없는 자가(가구주 평균 ${own.cu[Y1]["Age of reference person"].toFixed(0)}세, 임차 ${rent.cu[Y1]["Age of reference person"].toFixed(0)}세)는 주거비 ${pp(dShare(own.a, "SHELTE"))}, 오락·여가 ${pp(dShare(own.a, "ENTRTA"))} 확대, 외식 ${pp(dShare(own.a, "FOODAW"))} 축소`,
        `가구 구성(${Y0}→${Y1 - 1}) : 임차 ${one(unitShare(rent, "units0"))}% → ${one(unitShare(rent, "unitsL"))}%, 대출 있는 자가 ${one(unitShare(mort, "units0"))}% → ${one(unitShare(mort, "unitsL"))}%, 대출 없는 자가 ${one(unitShare(own, "units0"))}% → ${one(unitShare(own, "unitsL"))}%`,
      ]);
      levelTable(p, tenure, "점유형태");
      shareTable(p, tenure, "점유형태");
      charCharts(p, tenure, "점유형태별");
    });
    // ── 가구원수 ──
    p.pageBreak();
    p.block(() => {
      const five = size[4];
      const perHead = (r, y) => r.a[y].TOTALE / r.cu[y]["People in consumer unit"];
      p.band("4. 가구원수 : 1인 가구 확대, 1인 가구는 주거비 집중·외식 축소");
      p.point(`1인 가구 비중 ${one(unitShare(single, "units0"))}% → ${one(unitShare(single, "unitsL"))}%(${Y0}→${Y1 - 1}), 지출 ${money(single.t0)} → ${money(single.t1)}달러(${pct(single.growth)})로 다인 가구(${pct(multi.growth)})보다 빠른 증가`, [
        `1인당 지출(${Y1}) : 1인 가구 ${money(single.t1)}달러 대 다인 가구 ${money(perHead(multi, Y1))}달러(가구원 ${multi.cu[Y1]["People in consumer unit"].toFixed(1)}명) : 1인 가구가 ${(single.t1 / perHead(multi, Y1)).toFixed(1)}배`,
        `1인 가구 주거비 비중 ${one(share(single.a, Y0, "SHELTE"))}% → ${one(share(single.a, Y1, "SHELTE"))}%(${pp(dShare(single.a, "SHELTE"))}), 다인 가구 ${one(share(multi.a, Y0, "SHELTE"))}% → ${one(share(multi.a, Y1, "SHELTE"))}%(${pp(dShare(multi.a, "SHELTE"))})`,
        `1인 가구 외식 ${money(val(single.a, Y0, "FOODAW"))} → ${money(val(single.a, Y1, "FOODAW"))}달러(${pct(g("FOODAW", single.a))}), 내식은 ${pct(g("FOODHO", single.a))} : 외식 비중 ${pp(dShare(single.a, "FOODAW"))}로 다인 가구(${pp(dShare(multi.a, "FOODAW"))})보다 큰 축소`,
        `5인 이상 가구는 지출 ${pct(five.growth)}로 최고 : 내식 ${pct(g("FOODHO", five.a))}, 차량 유지 ${pct(g("VEHOTH", five.a))} 급증`,
      ]);
      const rows = [single, multi, ...size.slice(1)];
      levelTable(p, rows, "가구원수");
      shareTable(p, rows, "가구원수");
      charCharts(p, rows, "가구원수별");
    });
    // ── 세대 ──
    p.pageBreak();
    p.block(() => {
      const [silent, boom, genx, mil, genz] = gen;
      p.band("5. 가구주 세대 : 소비 주력이 베이비붐에서 X세대·밀레니얼로 이동");
      p.point(`밀레니얼 가구 지출 ${money(mil.t0)} → ${money(mil.t1)}달러(${pct(mil.growth)}), 세전소득 ${money(mil.inc0)} → ${money(mil.inc1)}달러. 베이비붐은 ${money(boom.t0)} → ${money(boom.t1)}달러(${pct(boom.growth)})`, [
        `${Y1}년 지출 규모 : X세대 ${money(genx.t1)}달러 > 밀레니얼 ${money(mil.t1)}달러 > 베이비붐 ${money(boom.t1)}달러 > Z세대 ${money(genz.t1)}달러`,
        `가구 수 비중(${Y0}→${Y1 - 1}) : 밀레니얼 ${one(unitShare(mil, "units0"))}% → ${one(unitShare(mil, "unitsL"))}%, Z세대 ${one(unitShare(genz, "units0"))}% → ${one(unitShare(genz, "unitsL"))}%, 베이비붐 ${one(unitShare(boom, "units0"))}% → ${one(unitShare(boom, "unitsL"))}%`,
        `베이비붐은 은퇴 진입으로 세전소득 ${pct(growth(boom.inc0, boom.inc1))} 증가에 그침. 보험·연금 납부 비중 ${pp(dShare(boom.a, "INSPEN"))}, 의료 ${pp(dShare(boom.a, "HEALTH"))}, 주거비 ${pp(dShare(boom.a, "SHELTE"))}`,
        `밀레니얼은 가구 형성기 진입(가구원 ${mil.cu[Y0]["People in consumer unit"].toFixed(1)} → ${mil.cu[Y1]["People in consumer unit"].toFixed(1)}명) : 보험·연금 납부 ${pp(dShare(mil.a, "INSPEN"))}, 의류 ${pp(dShare(mil.a, "APPARE"))}, 차량 구입 ${pp(dShare(mil.a, "VEHPUR"))}`,
        `Z세대는 주거비 비중 ${one(share(genz.a, Y1, "SHELTE"))}%로 전 세대 최고(${Y0}년은 표본이 작아 변화 폭 해석에 유의)`,
      ]);
      levelTable(p, gen, "가구주 세대");
      shareTable(p, gen, "가구주 세대");
      charCharts(p, gen, "세대별");
      p.note(`세대는 같은 출생 집단을 따라가므로 ${span}년 사이 나이가 든 효과(소득 증가·은퇴)가 함께 반영됨. 연령 표(1절)는 같은 나이대의 다른 사람들을 비교한 것.`);
    });
  }

  // ══════════════ 3-2. 가계지출조사 — 인구 · 가구 구조 변화와 소비 ══════════════
  //   가구 수 비중과 구성 효과는 YL(= Y1 − 1)년까지만 본다 — 최근 해(Y1)는 공개 파일의 가구 수가 덜 잡혀 구성이 흔들린다(65세 이상 1인 12.4 → 13.6% 등)
  if (pumd.chars.lifestage?.every((gr) => pumd.annual[`lifestage|${gr}`])) {
    const YL = Y1 - 1;
    const UNITS = "Consumer units (thousands)";
    const sRows = (char) =>
      pumd.chars[char].map((group) => {
        const a = pumd.annual[`${char}|${group}`];
        const cu = pumd.cu[`${char}|${group}`];
        const sum = (y) => pumd.chars[char].reduce((s, gr) => s + (pumd.cu[`${char}|${gr}`][y]?.[UNITS] ?? 0), 0);
        const w = (y) => (100 * cu[y][UNITS]) / sum(y);
        return {
          group, label: STRUCT_KO[group] ?? group, short: STRUCT_SHORT[group], a, cu, w, w0: w(Y0), wL: w(YL), t0: a[Y0].TOTALE, t1: a[Y1].TOTALE, growth: growth(a[Y0].TOTALE, a[Y1].TOTALE),
          inc0: income(cu, Y0), inc1: income(cu, Y1), r0: (100 * a[Y0].TOTALE) / income(cu, Y0), r1: (100 * a[Y1].TOTALE) / income(cu, Y1), perHead: a[Y1].TOTALE / cu[Y1]["People in consumer unit"],
        };
      });
    const life = sRows("lifestage");
    const ret = sRows("retire");
    const fam = sRows("family2544");
    const kid = sRows("adultchild");
    const cross = sRows("cross");
    /** 구성 효과와 집단 내 변화 — Y0 년 수준 대비 %(대칭 분해) */
    const decompose = (rows, code, end = YL) => {
      let base = 0, comp = 0, within = 0;
      for (const r of rows) {
        const w0 = r.w(Y0) / 100, w1 = r.w(end) / 100, x0 = val(r.a, Y0, code) ?? 0, x1 = val(r.a, end, code) ?? 0;
        base += w0 * x0;
        comp += ((w1 - w0) * (x0 + x1)) / 2;
        within += ((x1 - x0) * (w0 + w1)) / 2;
      }
      return { comp: (100 * comp) / base, within: (100 * within) / base };
    };
    const atHome = (k, y) => (100 * cuAll[y][`People aged ${k} who are a child of the reference person`]) / cuAll[y][`People aged ${k}`];
    const ageShare = (groups, y) => (100 * groups.reduce((s, gr) => s + pumd.cu[`age|${gr}`][y][UNITS], 0)) / cuAll[y][UNITS];
    const trendYears = years.filter((y) => y <= YL);
    const [s64, s65, c64, c65, cKid, cAdult, pKid] = life;
    const [retired, work65, work64] = ret;
    const [mKid, mNo, uKid, uNo] = fam;
    const [kid25, kid18, kidNo] = kid;
    const young1Rent = find(cross, "Under 35 · One person · Renter");
    const old1Rent = find(cross, "65 and older · One person · Renter");
    const trends = [
      ["가구주 평균 연령(세)", (y) => cuAll[y]["Age of reference person"]],
      ["가구주 65세 이상 가구(%)", (y) => ageShare(["65-74", "75 and older"], y)],
      ["가구주 은퇴 가구(%)", (y) => retired.w(y)],
      ["65세 이상 1인 가구(%)", (y) => s65.w(y)],
      ["65세 미만 1인 가구(%)", (y) => s64.w(y)],
      ["부부 + 미성년 자녀 가구(%)", (y) => cKid.w(y)],
      ["25~44세 가구주 : 기혼·자녀 있음(%)", (y) => mKid.w(y)],
      ["25~44세 가구주 : 비혼·자녀 없음(%)", (y) => uNo.w(y)],
      ["25~34세 중 부모 집 거주(%)", (y) => atHome("25-34", y)],
      ["18~24세 중 부모 집 거주(%)", (y) => atHome("18-24", y)],
    ];
    const d = (fn) => fn(YL) - fn(Y0);
    const sh = (r, code, y = Y1) => share(r.a, y, code);
    const eff = (rows, code) => decompose(rows, code).comp;

    const p = page("분석_CE_인구구조");
    p.title(
      `인구·가구 구조 변화와 소비 (${Y0}→${Y1}, 명목)`,
      `자료 : BLS 가계지출조사(CE) 공개 마이크로데이터 집계 · 가구(소비단위) 기준, 가구당 연평균 지출, 경상 달러 · 가구 구성 비중과 구성 효과는 ${YL}년까지(${Y1}년 공개 파일은 가구 수 미완)`,
    );
    // ── 1. 구조 변화 ──
    p.block(() => {
      p.band(`1. 구조 변화 추이 : 고령·은퇴 가구 증가, 자녀 둔 부부 가구 감소, 부모 집에 사는 청년 증가`);
      p.point(`고령화 : 가구주 65세 이상 가구 ${one(trends[1][1](Y0))}% → ${one(trends[1][1](YL))}%, 가구주 은퇴 가구 ${one(retired.w0)}% → ${one(retired.wL)}%, 65세 이상 1인 가구 ${one(s65.w0)}% → ${one(s65.wL)}%(${Y0}→${YL})`, [
        `65세 이상이면서 은퇴하지 않은 가구주도 ${one(work65.w0)}% → ${one(work65.wL)}%로 증가, 가구주 평균 연령 ${one(cuAll[Y0]["Age of reference person"])} → ${one(cuAll[YL]["Age of reference person"])}세`,
      ]);
      p.point(`결혼·출산 : 25~44세 가구주 중 기혼·자녀 있음 ${one(mKid.w0)}% → ${one(mKid.wL)}%, 비혼·자녀 없음 ${one(uNo.w0)}% → ${one(uNo.wL)}%. 전체 가구 중 부부 + 미성년 자녀 가구 ${one(cKid.w0)}% → ${one(cKid.wL)}%`);
      p.point(`캥거루족 : 25~34세 중 부모(가구주) 집 거주 ${one(atHome("25-34", Y0))}% → ${one(atHome("25-34", YL))}%, 25~34세 자녀와 사는 가구 ${one(kid25.w0)}% → ${one(kid25.wL)}%. 35세 미만 1인 임차 가구는 ${one(young1Rent.w0)}% → ${one(young1Rent.wL)}%로 감소`);
      p.table({
        caption: `인구·가구 구조 지표 (${Y0}~${YL})`,
        spans: [13, ...trendYears.map(() => 3), 3],
        head: ["지표", ...trendYears.map(String), "변화"],
        fmts: [null, ...trendYears.map(() => "0.0"), FMT.pp],
        rows: trends.map(([label, fn]) => [label, ...trendYears.map((y) => fn(y)), d(fn)]),
        size: 9.5,
      });
      p.chartRow(
        [
          {
            kind: "line", title: `고령화 : 가구 수 비중 (%)`, cats: trendYears.map(yy), lastLabel: true, labels: false, fmt: "0.0",
            series: [
              { name: "가구주 은퇴", values: trendYears.map((y) => Number(retired.w(y).toFixed(1))), color: BLUE },
              { name: "65세 이상 1인", values: trendYears.map((y) => Number(s65.w(y).toFixed(1))), color: ORANGE, pos: "b" },
              { name: "부부 + 미성년 자녀", values: trendYears.map((y) => Number(cKid.w(y).toFixed(1))), color: GREEN, pos: "t" },
            ],
          },
          {
            kind: "line", title: `결혼·출산과 캥거루족 (%)`, cats: trendYears.map(yy), lastLabel: true, labels: false, fmt: "0.0",
            series: [
              { name: "25~44세 가구주 중 기혼·자녀 있음", values: trendYears.map((y) => Number(mKid.w(y).toFixed(1))), color: BLUE, pos: "t" },
              { name: "25~44세 가구주 중 비혼·자녀 없음", values: trendYears.map((y) => Number(uNo.w(y).toFixed(1))), color: ORANGE, pos: "b" },
              { name: "25~34세 중 부모 집 거주", values: trendYears.map((y) => Number(atHome("25-34", y).toFixed(1))), color: GREEN },
            ],
          },
        ],
        12,
      );
    });
    // ── 2. 가구 유형별 소비여력 ──
    const structTable = (rows, first, caption) =>
      p.table({
        caption,
        spans: [8, 4, 4, 5, 5, 3, 4, 4, 3],
        head: [first, `가구비중\n${yy(Y0)}`, `가구비중\n${yy(YL)}`, `세전소득\n${Y1}`, `지출\n${Y1}`, "지출\n증가율", `지출/소득\n${yy(Y0)}`, `지출/소득\n${yy(Y1)}`, "소득\n증가율"],
        fmts: [null, "0.0", "0.0", FMT.int, FMT.int, FMT.one, "0.0", "0.0", FMT.one],
        rows: rows.map((r) => [r.label, r.w0, r.wL, r.inc1, r.t1, r.growth, r.r0, r.r1, growth(r.inc0, r.inc1)]),
        size: 9.5,
      });
    const itemTable = (rows, first, codes) =>
      p.table({
        caption: `지출 구조 (${Y1}, 총지출 대비 비중 %) 와 1인당 지출(달러)`,
        spans: [11, ...codes.map(() => 3), 29 - 3 * codes.length],
        head: [first, ...codes.map(([, label]) => label), "1인당 지출"],
        fmts: [null, ...codes.map(() => "0.0"), FMT.int],
        rows: rows.map((r) => [r.label, ...codes.map(([code]) => sh(r, code)), r.perHead]),
        size: 9.5,
      });
    const CODES = [["FOODHO", "내식"], ["FOODAW", "외식"], ["SHELTE", "주거비"], ["HHOPER", "가사\n서비스"], ["VEHPUR", "차량\n구입"], ["HEALTH", "의료"], ["EDUCAT", "교육"], ["INSPEN", "보험·\n연금"]];
    p.pageBreak();
    p.block(() => {
      p.band(`2. 고령화·은퇴 : 소득보다 많이 쓰는 가구의 증가, 의료 비중은 높고 연금 납부·교육은 낮음`);
      p.point(`은퇴 가구 지출 ${money(retired.t1)}달러로 65세 미만 비은퇴 가구(${money(work64.t1)}달러)의 ${one((100 * retired.t1) / work64.t1)}%, 지출 증가율도 ${pct(retired.growth)} 대 ${pct(work64.growth)}로 낮음`, [
        `소비여력 : 은퇴 가구 지출은 세전소득의 ${one(retired.r1)}%(${Y0}년 ${one(retired.r0)}%), 65세 이상 1인 임차 가구는 ${one(old1Rent.r1)}% : 소득을 웃도는 지출`,
        `지출 구조 : 은퇴 가구 의료 ${one(sh(retired, "HEALTH"))}%(65세 미만 비은퇴 ${one(sh(work64, "HEALTH"))}%), 보험·연금 ${one(sh(retired, "INSPEN"))}%(${one(sh(work64, "INSPEN"))}%), 교육 ${one(sh(retired, "EDUCAT"))}%(${one(sh(work64, "EDUCAT"))}%), 외식 ${one(sh(retired, "FOODAW"))}%(${one(sh(work64, "FOODAW"))}%)`,
      ]);
      structTable(ret, "가구주 은퇴 여부", `소비여력 : 소득·지출·지출/소득 (달러, %)`);
      itemTable(ret, "가구주 은퇴 여부", CODES);
    });
    p.block(() => {
      p.band(`3. 결혼·출산 (가구주 25~44세) : 비혼·무자녀 가구 증가, 주거비 비중 확대`);
      p.point(`비혼·자녀 없는 가구 지출 ${money(uNo.t1)}달러로 기혼·자녀 있는 가구(${money(mKid.t1)}달러)의 ${one((100 * uNo.t1) / mKid.t1)}%, 다만 1인당 지출은 ${money(uNo.perHead)} 대 ${money(mKid.perHead)}달러`, [
        `비혼·무자녀 가구 주거비 비중 ${one(sh(uNo, "SHELTE", Y0))}% → ${one(sh(uNo, "SHELTE"))}%(${pp(dShare(uNo.a, "SHELTE"))}), 외식 ${one(sh(uNo, "FOODAW"))}%·내식 ${one(sh(uNo, "FOODHO"))}%로 외식이 내식 상회. 기혼·유자녀 가구는 내식 ${one(sh(mKid, "FOODHO"))}%, 가사 서비스(보육 포함) ${one(sh(mKid, "HHOPER"))}%`,
        `25~44세 안의 구성 변화가 준 영향(${Y0}→${YL}) : 가사 서비스 ${pp(eff(fam, "HHOPER"))}, 내식 ${pp(eff(fam, "FOODHO"))}, 의료 ${pp(eff(fam, "HEALTH"))}, 총지출 ${pp(eff(fam, "TOTALE"))} / 주류 ${pp(eff(fam, "ALCBEV"))}, 대중교통·항공 ${pp(eff(fam, "PUBTRA"))}`,
      ]);
      structTable(fam.map((r) => ({ ...r, label: r.label.replace("25~44세 : ", "") })), "혼인 · 미성년 자녀", `소비여력 : 소득·지출·지출/소득 (달러, %) — 가구 비중은 25~44세 가구주 안에서`);
      itemTable(fam.map((r) => ({ ...r, label: r.label.replace("25~44세 : ", "") })), "혼인 · 미성년 자녀", CODES);
    });
    p.pageBreak();
    p.block(() => {
      p.band(`4. 캥거루족 : 성인 자녀 동거 가구는 소득 대비 지출과 주거비 비중이 낮음`);
      p.point(`25~34세 자녀와 사는 가구 : 세전소득 ${money(kid25.inc1)}달러, 지출 ${money(kid25.t1)}달러, 지출/소득 ${one(kid25.r0)}% → ${one(kid25.r1)}%로 하락, 지출 증가율 ${pct(kid25.growth)}로 그 밖의 가구(${pct(kidNo.growth)}) 하회`, [
        `가구원 ${one(kid25.cu[Y1]["People in consumer unit"])}명, 취업자 ${one(kid25.cu[Y1].Earners)}명(그 밖의 가구 ${one(kidNo.cu[Y1]["People in consumer unit"])}명, ${one(kidNo.cu[Y1].Earners)}명). 주거비 비중 ${one(sh(kid25, "SHELTE"))}%(그 밖의 가구 ${one(sh(kidNo, "SHELTE"))}%), 1인당 지출 ${money(kid25.perHead)}달러(${money(kidNo.perHead)}달러)`,
        `비중이 큰 항목 : 내식 ${one(sh(kid25, "FOODHO"))}%(그 밖의 가구 ${one(sh(kidNo, "FOODHO"))}%), 의류 ${one(sh(kid25, "APPARE"))}%(${one(sh(kidNo, "APPARE"))}%), 휘발유 ${one(sh(kid25, "GAS"))}%(${one(sh(kidNo, "GAS"))}%), 차량 유지 ${one(sh(kid25, "VEHOTH"))}%(${one(sh(kidNo, "VEHOTH"))}%)`,
        `대비 : 독립한 35세 미만 1인 임차 가구는 주거비 비중 ${one(sh(young1Rent, "SHELTE"))}%, 지출이 소득의 ${one(young1Rent.r1)}%. 다만 동거 가구 비중 변화가 작아(${pp(kid25.wL - kid25.w0)}) 전체 지출에 준 구성 효과는 ${pp(eff(kid, "TOTALE"))}에 그침`,
      ]);
      structTable(kid, "성인 자녀 동거", `소비여력 : 소득·지출·지출/소득 (달러, %)`);
      itemTable(kid, "성인 자녀 동거", CODES);
    });
    p.block(() => {
      p.sub(`참고 : 가구 유형 8개의 소비여력`);
      structTable(life, "가구 유형", `소득·지출·지출/소득 (달러, %)`);
      p.chartRow(
        [
          {
            kind: "col", title: `가구 유형별 지출/소득 (%, 세전소득 대비)`, cats: life.map((r) => r.short ?? r.label), fmt: "0", labelSize: 8.5,
            series: [
              { name: String(Y0), values: life.map((r) => Number(r.r0.toFixed(0))), color: SKY },
              { name: String(Y1), values: life.map((r) => Number(r.r1.toFixed(0))), color: BLUE },
            ],
          },
        ],
        9,
      );
    });
    // ── 5. 구성 효과 ──
    p.pageBreak();
    p.block(() => {
      const effRows = [["TOTALE", "총지출"], ...CE_ITEMS].map(([code, label]) => {
        const a = decompose(life, code), b = decompose(cross, code), c = decompose(ret, code);
        return { code, label: label.replace(/\(.*\)/, ""), actual: growth(val(all, Y0, code), val(all, YL, code)), life: a.comp, cross: b.comp, ret: c.comp };
      });
      const totalRow = effRows[0];
      const sorted = [totalRow, ...effRows.slice(1).sort((x, y) => y.cross - x.cross)];
      const pick = (code) => effRows.find((r) => r.code === code);
      p.band(`5. 구조 변화가 품목별 지출에 준 영향 (${Y0}→${YL}) : 방향은 뚜렷하나 크기는 제한적`);
      p.point(`가구 구성이 ${Y0}년 그대로였다면 총지출은 ${one(Math.abs(totalRow.cross))}~${one(Math.abs(totalRow.life))}%p 더 늘었을 것 : 실제 증가율 ${pct(totalRow.actual)} 가운데 구조 변화의 몫은 ${pp(totalRow.life)}~${pp(totalRow.cross)}`, [
        `구조 변화가 늘린 항목 : 의료 ${pp(pick("HEALTH").cross)}, 현금 기부·증여 ${pp(pick("CASHCO").cross)}, 독서 ${pp(pick("READIN").cross)}, 가사 소모품 ${pp(pick("HKPGSU").cross)} (연령×가구원수×점유형태 기준)`,
        `구조 변화가 줄인 항목 : 교육 ${pp(pick("EDUCAT").cross)}, 개인보험·연금 납부 ${pp(pick("INSPEN").cross)}, 의류 ${pp(pick("APPARE").cross)}, 휘발유 ${pp(pick("GAS").cross)}, 차량 구입 ${pp(pick("VEHPUR").cross)}, 외식 ${pp(pick("FOODAW").cross)}`,
        `주거비·차량 유지·내식 비중 확대는 구조 변화로 설명되지 않음 : 구성 효과가 주거비 ${pp(pick("SHELTE").cross)}, 차량 보험·정비·금융 ${pp(pick("VEHOTH").cross)}, 내식 ${pp(pick("FOODHO").cross)}로 오히려 감소 방향, 같은 유형의 가구 안에서 일어난 변화`,
      ]);
      p.table({
        caption: `항목별 실제 증가율과 구성 효과 (${Y0}→${YL}, ${Y0}년 지출 대비 %·%p)`,
        spans: [9, 4, 4, 4, 4],
        head: ["항목", "실제\n증가율", "가구 유형\n(8개)", "연령×가구원\n×점유(12개)", "은퇴 여부\n(3개)"],
        fmts: [null, FMT.one, FMT.pp, FMT.pp, FMT.pp],
        rows: sorted.map((r) => [r.label, r.actual, r.life, r.cross, r.ret]),
        bold: [0],
        size: 9,
        chart: {
          kind: "bar", title: `구성 효과 : 연령×가구원수×점유형태 (%p)`, cats: sorted.slice(1).map((r) => r.label), fmt: FMT.pp, legend: false, labelSize: 8,
          series: [{ name: "구성 효과(%p)", values: sorted.slice(1).map((r) => Number(r.cross.toFixed(2))), color: BLUE }],
        },
      });
      p.note(
        `구성 효과 = 가구 유형별 평균 지출은 그대로 두고 가구 수 비중만 ${Y0}→${YL}년으로 바꿨을 때의 지출 변화(두 해 평균 지출로 가중, ${Y0}년 지출 대비). 실제 증가율에서 구성 효과를 뺀 나머지가 같은 유형 안의 변화. ` +
          `가구주 기준 분류라 가구 안 구성원의 변화는 일부만 반영. 부모 집 거주 비율은 가구주의 자녀로 조사된 가구원 기준(기숙사 거주 학생은 별도 가구).`,
      );
    });
  }

  // ══════════════ 4. PCE — 최근 동향 ══════════════
  {
    const p = page("분석_PCE_최근동향");
    p.title(`PCE로 본 최근 소비 변화 (~${lastY}년 ${lastMo}월, 명목)`, `자료 : BEA 개인소비지출(PCE) 품목별 표(2.4.5U) · 연간 및 월간(계절조정 연율), 경상가격 · 전년동기비`);
    p.block(() => {
      p.band(`1. 총량 : ${lastY}년 들어 명목 소비 증가율 확대, 휘발유·에너지 영향`);
      const exNow = exGas(ytd);
      const exLast = growth(ann(total, PY - 1) - ann(P.gas, PY - 1), ann(total, PY) - ann(P.gas, PY));
      const dec = `${lastY - 1}M12`;
      p.point(`명목 PCE : ${PY}년 ${money(ann(total, PY) / 1000)}십억 달러(${pct(S.total.last)}) → ${ytdLabel} ${pct(S.total.ytd)}, ${m3Label} ${pct(S.total.m3)}`, [
        `전년동월비는 ${lastY - 1}년 12월 ${pct(yoy(total.code, [dec]))}를 저점으로 ${lastY}년 ${lastMo}월 ${pct(yoy(total.code, [lastM]))}까지 확대. 재화 ${pct(yoy(P.goods.code, [dec]))} → ${pct(yoy(P.goods.code, [lastM]))}, 서비스 ${pct(yoy(P.services.code, [dec]))} → ${pct(yoy(P.services.code, [lastM]))}`,
        `휘발유·에너지가 ${PY}년 ${pct(S.gas.last)}에서 ${ytdLabel} ${pct(S.gas.ytd)}(${Number(last3[0].slice(5))}~${lastMo}월 ${pct(S.gas.m3)})로 급반전 : ${ytdLabel} PCE 증가율 ${pct(S.total.ytd)} 중 ${one(S.gas.contrib)}%p 기여`,
        `휘발유·에너지를 뺀 PCE 는 ${PY}년 ${pct(exLast)} → ${ytdLabel} ${pct(exNow)} : 에너지 외 소비의 증가 속도는 ${Math.abs(exNow - exLast) < 0.3 ? "전년과 유사" : exNow > exLast ? "소폭 확대" : "소폭 둔화"}`,
        `서비스는 ${PY - 1}년 ${pct(growth(ann(P.services, PY - 2), ann(P.services, PY - 1)))} → ${PY}년 ${pct(S.services.last)} → ${ytdLabel} ${pct(S.services.ytd)}로 6% 안팎 유지, 내구재 ${pct(S.durable.ytd)}(${PY}년 ${pct(S.durable.last)})`,
      ]);
      p.chartRow(
        [
          monthlyChart("PCE 전년동월비 (%, 명목)"),
          {
            kind: "line", title: "휘발유·에너지와 가정 내 식품 전년동월비 (%)", cats: lineMonths.map(monthLabel), skip: 6, lastLabel: true, labels: false, fmt: "0.0",
            series: [
              { name: "휘발유·에너지", values: lineMonths.map((m) => Number(yoy(P.gas.code, [m]).toFixed(2))), color: ORANGE },
              { name: "가정 내 식품·음료", values: lineMonths.map((m) => Number(yoy(P.foodHome.code, [m]).toFixed(2))), color: BLUE },
            ],
          },
        ],
        14,
      );
    });
    p.block(() => {
      const fast = [...cats4].sort((a, b) => b.ytd - a.ytd);
      const names = (list) => list.map((s) => `${pName(s.row)} ${pct(s.ytd)}`).join(", ");
      p.band(`2. 품목별 : 여가·금융·이동 관련 호조, 식품·자동차·의약품 둔화`);
      p.point(`${ytdLabel} 증가율 상위 : ${names(fast.filter((s) => s.row !== P.gas && !/fuels/.test(s.row.label)).slice(0, 5))}`, [
        `증가율 하위 : ${names(fast.slice(-5).reverse())}`,
        `${PY}년보다 빨라진 품목 : ${[...cats3].filter((s) => s.row !== P.npish).sort((a, b) => b.ytd - b.last - (a.ytd - a.last)).slice(0, 4).map((s) => `${pName(s.row)} ${pct(s.last)} → ${pct(s.ytd)}`).join(", ")}`,
        `${PY}년보다 느려진 품목 : ${[...cats3].filter((s) => s.row !== P.npish).sort((a, b) => a.ytd - a.last - (b.ytd - b.last)).slice(0, 4).map((s) => `${pName(s.row)} ${pct(s.last)} → ${pct(s.ytd)}`).join(", ")}`,
        `가정 내 식품·음료 ${pct(S.foodHome.ytd)} 대 외식(음식 서비스) ${pct(S.foodSvc.ytd)} : 외식 증가율은 ${PY}년 ${pct(S.foodSvc.last)}에서 둔화했으나 ${m3Label} ${pct(S.foodSvc.m3)}로 회복`,
      ]);
    });
    p.pageBreak();
    {
      const rows = [S.total, S.goods, S.durable, ...cats3.filter((s) => s.row.line < P.nondurable.line), S.nondurable, ...cats3.filter((s) => s.row.line > P.nondurable.line && s.row.line < P.services.line), S.services, ...cats3.filter((s) => s.row.line > P.services.line)];
      const strong = new Set([S.total, S.goods, S.durable, S.nondurable, S.services]);
      p.table({
        caption: `품목별 PCE (명목) — 금액은 ${PY}년, 증가율은 전년동기비`,
        spans: [11, 5, 4, 4, 4, 4, 4, 4],
        head: ["품목", `${PY}년\n(십억 달러)`, `비중\n${PY}(%)`, `연평균(%)\n${yy(YM)}→${yy(PY)}`, `${PY}년\n(%)`, `${yy(lastY)}.1~${lastMo}월\n(%)`, `최근 3개월\n(%)`, `기여도\n(%p)`],
        fmts: [null, FMT.int, FMT.one, FMT.one, FMT.one, FMT.one, FMT.one, '0.00;"△"0.00'],
        rows: rows.map((s) => [(strong.has(s) ? "" : "  ") + pName(s.row), s.level, s.s1, s.post, s.last, s.ytd, s.m3, s.contrib]),
        bold: rows.map((s, i) => (strong.has(s) ? i : -1)).filter((i) => i >= 0),
      });
      p.note(`기여도 = ${ytdLabel} PCE 증가율(${pct(S.total.ytd)})에 대한 품목별 기여. 내구재·비내구재·서비스 아래 품목의 합이 상위 줄과 같음.`);
    }
    const d4 = [...cats4].sort((a, b) => b.d - a.d);
    p.block(() => {
      p.band(`3. 구조 : ${Y0}년 이후 주거·외식·여가용품·금융 비중 확대, 통신·교육·의류·에너지 축소`);
      p.point(`서비스 비중 ${one(S.services.s0)}% → ${one(S.services.s1)}%(${pp(S.services.d)})로 완만한 확대, 재화 안에서는 내구재 ${pp(S.durable.d)}, 비내구재 ${pp(S.nondurable.d)}`, [
        `비중 확대(세부 품목) : ${d4.slice(0, 6).map((s) => `${pName(s.row)} ${pp(s.d)}`).join(", ")}`,
        `비중 축소(세부 품목) : ${d4.slice(-6).reverse().map((s) => `${pName(s.row)} ${pp(s.d)}`).join(", ")}`,
        `${YM}년 이후 연평균 증가율은 전체 ${pct(S.total.post)}(${Y0}~${YM}년 ${pct(S.total.pre)}), 여가용품·레저 차량 ${pct(S.recGoods.post)}로 최고, 휘발유·에너지 ${pct(S.gas.post)}로 최저`,
        `외식은 PCE 에서 비중 확대(음식 서비스 ${one(S.foodSvc.s0)}% → ${one(S.foodSvc.s1)}%), 가계지출조사에서는 축소(${one(share(all, Y0, "FOODAW"))}% → ${one(share(all, Y1, "FOODAW"))}%) : 두 통계의 방향이 달라 조사 범위·응답 누락 차이 확인 필요`,
      ]);
    });
    p.pageBreak();
    {
      const sorted = [...cats3].sort((a, b) => b.ytd - a.ytd);
      p.chartRow(
        [
          {
            kind: "bar", title: `품목별 증가율 : ${PY}년과 ${ytdLabel} (%, 전년동기비)`, cats: sorted.map((s) => pName(s.row)), fmt: FMT.one, labelSize: 8,
            series: [
              { name: `${PY}년`, values: sorted.map((s) => Number(s.last.toFixed(1))), color: SKY },
              { name: ytdLabel, values: sorted.map((s) => Number(s.ytd.toFixed(1))), color: BLUE },
            ],
          },
          (() => {
            const pick = [...d4.slice(0, 8), ...d4.slice(-8)];
            return { kind: "bar", title: `세부 품목 비중 변화 (%p, ${Y0}→${PY}) : 상·하위 8개`, cats: pick.map((s) => pName(s.row).replace(/\(.*\)/, "")), series: [{ name: "비중 변화", values: pick.map((s) => Number(s.d.toFixed(2))), color: BLUE }], fmt: '+0.00;"△"0.00', legend: false, labelSize: 8 };
          })(),
        ],
        40,
      );
      p.note(`PCE 는 가계가 직접 내지 않는 지출(고용주·정부가 낸 의료비, 자가 귀속임대료, 비영리단체 지출)을 포함해 가계지출조사와 범위가 다름. 월간 값은 계절조정 연율.`);
    }
  }

  // ── 시트 묶음으로 ──
  for (const pg of pages) console.error(`${pg.name.padEnd(16)} 쪽별 높이(pt, 한도 ${PAGE_PT}): ${[...pg.pageHeights, Math.round(pg.used)].join(" · ")}`);
  const sheets = pages.map((pg) => ({ name: pg.name, xml: pg.xml(tabXml), drawing: pg.charts.length ? pg.drawingXml() : null, charts: pg.charts.map((c) => c.xml), printArea: pg.printArea }));
  sheets.push({ name: DATA_SHEET, xml: data.xml(`<sheetPr>${tabXml}</sheetPr>`), drawing: null, charts: [] });
  return { sheets, styles };
}

// 다른 분석 모듈(us-analysis-recent.mjs)이 같은 지면 도구를 쓴다
export { Page, ChartData, FMT, money, one, pct, pp, growth, cagr, BLUE, BAND, ORANGE, SKY, GREEN, NCOL, PAGE_PT, DATA_SHEET, CE_ITEMS, SHARE_COLS, GROUP_KO, CHART_KO, STRUCT_KO, STRUCT_SHORT };
