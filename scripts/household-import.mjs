#!/usr/bin/env node
/**
 * 가계동향조사 분석 엑셀("YYYY.nQ_세대별·소득별_소비동향.xlsx") → 화면용 자료(data/household/YYYYQn.json)
 *
 *   node scripts/household-import.mjs                 # documents/ 의 해당 엑셀을 모두 변환
 *   node scripts/household-import.mjs <엑셀 경로>      # 그 파일만
 *
 * 매 분기 새 엑셀을 documents/ 에 넣고 이 스크립트를 돌리면 "가계동향조사" 화면의 기간 버튼에 그 분기가 생긴다.
 * 화면(서버)은 엑셀이 아니라 변환된 JSON 만 읽는다 — data/household/ 의 JSON 을 커밋해야 배포에 반영된다.
 *
 * 엑셀에서 읽는 것
 *   「요약」   문장(□ · - 줄) · 표 · 그래프를 시트에 놓인 순서대로. 수치는 엑셀이 보여 주는 서식 그대로 글자로 옮긴다.
 *              굵은 글씨(= 95% 수준에서 유의)는 표시를 남긴다. 그래프는 차트에 저장된 값(캐시)을 읽는다.
 *   「집계DB」 전체 · 세대 6 · 소득 5 집단의 분기별 가구당 월평균 금액 (세대×소득 교차는 표본이 작아 뺀다)
 *   「유의성」 최근 분기의 전년比 · 오차범위 · 유의 여부
 *   「품목분류」 품목의 분류와 계층
 * 시트의 행 위치를 못박지 않고 모양(□ · - · 표 머리 · 차트 위치)으로 읽으므로, 다음 분기 파일에서 줄 수가 달라져도 된다.
 * 다만 시트 이름과 「집계DB」·「유의성」의 열 순서는 같아야 한다.
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { strFromU8, unzipSync } from "fflate";

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, "data", "household");

// ───────────── xlsx 읽기 ─────────────

const unescapeXml = (s) =>
  s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, "&");
const attr = (tag, name) => new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(tag)?.[1];
const colIndex = (ref) => {
  let n = 0;
  for (const ch of /^[A-Z]+/.exec(ref)[0]) n = n * 26 + ch.charCodeAt(0) - 64;
  return n;
};
const rowIndex = (ref) => Number(/\d+$/.exec(ref)[0]);
const textOf = (xml) => [...xml.replace(/<rPh\b.*?<\/rPh>/gs, "").matchAll(/<t\b[^>]*>([^<]*)<\/t>/g)].map((m) => unescapeXml(m[1])).join("");

const BUILTIN_FORMATS = { 0: "General", 1: "0", 2: "0.00", 3: "#,##0", 4: "#,##0.00", 9: "0%", 10: "0.00%", 14: "yyyy-mm-dd", 37: "#,##0", 38: "#,##0", 39: "#,##0.00", 40: "#,##0.00", 49: "@" };

function openWorkbook(file) {
  const zip = unzipSync(new Uint8Array(readFileSync(file)));
  const read = (name) => (zip[name] ? strFromU8(zip[name]) : null);
  const shared = [...(read("xl/sharedStrings.xml") ?? "").matchAll(/<si\b[^>]*>(.*?)<\/si>/gs)].map((m) => textOf(m[1]));

  const styles = read("xl/styles.xml") ?? "";
  const formats = { ...BUILTIN_FORMATS };
  for (const m of styles.matchAll(/<numFmt\b([^>]*)\/>/g)) formats[attr(m[1], "numFmtId")] = unescapeXml(attr(m[1], "formatCode"));
  const fonts = [...(/<fonts\b[^>]*>(.*?)<\/fonts>/s.exec(styles)?.[1] ?? "").matchAll(/<font\b[^>]*?(?:\/>|>(.*?)<\/font>)/gs)].map((m) => {
    const body = m[1] ?? "";
    const on = (tag) => new RegExp(`<${tag}\\b(?![^>]*val="(?:0|false|none)")[^>]*/?>`).test(body);
    return { bold: on("b"), underline: on("u") };
  });
  const xfs = [...(/<cellXfs\b[^>]*>(.*?)<\/cellXfs>/s.exec(styles)?.[1] ?? "").matchAll(/<xf\b([^>]*?)(?:\/>|>)/g)].map((m) => ({
    format: formats[attr(m[1], "numFmtId") ?? "0"] ?? "General",
    font: fonts[Number(attr(m[1], "fontId") ?? 0)] ?? { bold: false, underline: false },
  }));

  const workbook = read("xl/workbook.xml");
  const rels = Object.fromEntries([...read("xl/_rels/workbook.xml.rels").matchAll(/<Relationship\b([^>]*)\/>/g)].map((m) => [attr(m[1], "Id"), attr(m[1], "Target")]));
  const sheetPaths = Object.fromEntries(
    [...workbook.matchAll(/<sheet\b([^>]*)\/>/g)].map((m) => {
      const target = rels[attr(m[1], "r:id")];
      return [unescapeXml(attr(m[1], "name")), target.startsWith("/") ? target.slice(1) : `xl/${target}`];
    })
  );

  /** 시트 → { rows: Map<행, Map<열, cell>>, merges, drawing } — cell = { v, t(보이는 글자), bold } */
  function sheet(name) {
    const sheetPath = sheetPaths[name];
    if (!sheetPath) throw new Error(`시트 「${name}」이 없습니다. 시트 이름이 바뀌었는지 확인하세요.`);
    const xml = read(sheetPath);
    const rows = new Map();
    // 빈 줄은 <row …/> 로 닫혀 있다 — 따로 잡지 않으면 다음 줄의 내용이 이 줄 번호로 읽힌다
    for (const rowMatch of xml.matchAll(/<row\b([^>]*?)(?:\/>|>(.*?)<\/row>)/gs)) {
      const cells = new Map();
      for (const cellMatch of (rowMatch[2] ?? "").matchAll(/<c\b([^>]*?)(?:\/>|>(.*?)<\/c>)/gs)) {
        const ref = attr(cellMatch[1], "r");
        const type = attr(cellMatch[1], "t");
        const style = xfs[Number(attr(cellMatch[1], "s") ?? 0)] ?? { format: "General", font: {} };
        const body = cellMatch[2] ?? "";
        const raw = /<v\b[^>]*>([^<]*)<\/v>/.exec(body)?.[1];
        let v = null;
        if (type === "s" && raw !== undefined) v = shared[Number(raw)] ?? "";
        else if (type === "inlineStr") v = textOf(body);
        else if (type === "str" && raw !== undefined) v = unescapeXml(raw);
        else if (type === "e") v = null;
        else if (raw !== undefined && raw !== "") v = Number(raw);
        if (v === null || v === "") continue;
        const t = typeof v === "number" ? formatNumber(v, style.format) : v;
        cells.set(colIndex(ref), { v, t, bold: Boolean(style.font.bold), format: style.format });
      }
      if (cells.size) rows.set(Number(attr(rowMatch[1], "r")), cells);
    }
    const merges = new Map();
    for (const m of xml.matchAll(/<mergeCell\b[^>]*ref="([A-Z]+\d+):([A-Z]+\d+)"/g)) {
      merges.set(`${rowIndex(m[1])}:${colIndex(m[1])}`, { toCol: colIndex(m[2]), toRow: rowIndex(m[2]) });
    }
    // 차트 — 시트에 붙은 그림(drawing)에서 위치와 차트 파일을 찾는다
    const charts = [];
    const sheetRels = read(sheetPath.replace(/([^/]+)$/, "_rels/$1.rels"));
    const drawingTarget = sheetRels && [...sheetRels.matchAll(/<Relationship\b([^>]*)\/>/g)].map((m) => attr(m[1], "Target")).find((target) => /drawings\/drawing\d+\.xml$/.test(target));
    if (drawingTarget) {
      const drawingPath = path.posix.normalize(path.posix.join(path.posix.dirname(sheetPath), drawingTarget));
      const drawing = read(drawingPath);
      const drawingRels = Object.fromEntries(
        [...(read(drawingPath.replace(/([^/]+)$/, "_rels/$1.rels")) ?? "").matchAll(/<Relationship\b([^>]*)\/>/g)].map((m) => [attr(m[1], "Id"), attr(m[1], "Target")])
      );
      for (const anchor of drawing.matchAll(/<xdr:twoCellAnchor\b.*?<\/xdr:twoCellAnchor>/gs)) {
        const from = /<xdr:from>\s*<xdr:col>(\d+)<\/xdr:col>.*?<xdr:row>(\d+)<\/xdr:row>/s.exec(anchor[0]);
        const id = /<c:chart\b[^>]*r:id="([^"]+)"/.exec(anchor[0])?.[1];
        if (!from || !id || !drawingRels[id]) continue;
        const chartPath = path.posix.normalize(path.posix.join(path.posix.dirname(drawingPath), drawingRels[id]));
        const chartXml = read(chartPath);
        if (chartXml) charts.push({ row: Number(from[2]) + 1, col: Number(from[1]) + 1, ...parseChart(chartXml) });
      }
    }
    return { rows, merges, charts };
  }
  return { sheet, sheetNames: Object.keys(sheetPaths) };
}

// ───────────── 숫자 서식 ─────────────

/** 엑셀 서식 코드대로 글자를 만든다 — 이 보고서가 쓰는 서식(부호 붙은 %, 천 단위, 소수 자리, "m월 d일")을 다룬다 */
function formatNumber(value, code) {
  if (!code || code === "General" || code === "@") {
    if (Number.isInteger(value)) return String(value);
    return String(Number(value.toFixed(4)));
  }
  const sections = [];
  let current = "";
  let quoted = false;
  for (let i = 0; i < code.length; i += 1) {
    const ch = code[i];
    if (ch === '"') quoted = !quoted;
    if (ch === "\\" && !quoted) {
      current += ch + (code[i + 1] ?? "");
      i += 1;
      continue;
    }
    if (ch === ";" && !quoted) {
      sections.push(current);
      current = "";
    } else current += ch;
  }
  sections.push(current);
  const bare = (text) => text.replace(/"[^"]*"/g, "").replace(/\\./g, "");
  // 날짜
  if (/[ymd]/i.test(bare(sections[0])) && !/[0#]/.test(bare(sections[0]))) {
    const date = new Date(Date.UTC(1899, 11, 30) + Math.round(value) * 86_400_000);
    const tokens = { yyyy: String(date.getUTCFullYear()), yy: String(date.getUTCFullYear()).slice(2), mm: String(date.getUTCMonth() + 1).padStart(2, "0"), m: String(date.getUTCMonth() + 1), dd: String(date.getUTCDate()).padStart(2, "0"), d: String(date.getUTCDate()) };
    let out = "";
    const section = sections[0];
    for (let i = 0; i < section.length; ) {
      if (section[i] === '"') {
        const end = section.indexOf('"', i + 1);
        out += section.slice(i + 1, end);
        i = end + 1;
      } else if (section[i] === "\\") {
        out += section[i + 1] ?? "";
        i += 2;
      } else {
        const token = /^(yyyy|yy|mm|m|dd|d)/i.exec(section.slice(i))?.[0];
        if (token) {
          out += tokens[token.toLowerCase()];
          i += token.length;
        } else {
          out += section[i];
          i += 1;
        }
      }
    }
    return out;
  }
  let section = sections[0];
  let number = value;
  if (value < 0 && sections.length > 1) {
    section = sections[1];
    number = Math.abs(value);
  } else if (value === 0 && sections.length > 2) section = sections[2];
  const percent = bare(section).includes("%");
  if (percent) number *= 100;
  const digits = /[0#][0#,]*(?:\.([0#]+))?/.exec(bare(section));
  const decimals = digits?.[1]?.length ?? 0;
  const thousands = /[0#],[0#]/.test(bare(section));
  let body = Math.abs(number).toFixed(decimals);
  if (thousands) body = body.replace(/\B(?=(\d{3})+(?!\d))/g, (m, _g, offset, whole) => (whole.indexOf(".") === -1 || offset < whole.indexOf(".") ? "," : m));
  const sign = number < 0 && !(value < 0 && sections.length > 1) ? "-" : "";
  // 숫자 자리 앞뒤의 글자(\+ · \- · "원" · %)를 그대로 붙인다
  let prefix = "";
  let suffix = "";
  let seenDigits = false;
  for (let i = 0; i < section.length; i += 1) {
    const ch = section[i];
    let literal = null;
    if (ch === "\\") {
      literal = section[i + 1] ?? "";
      i += 1;
    } else if (ch === '"') {
      const end = section.indexOf('"', i + 1);
      literal = section.slice(i + 1, end);
      i = end;
    } else if (/[0#.,]/.test(ch)) {
      seenDigits = true;
      continue;
    } else if (ch === "%") literal = "%";
    else if (ch === "_" || ch === "*") {
      i += 1;
      continue;
    } else if (ch === "+" || ch === "-" || ch === " " || ch === "(" || ch === ")") literal = ch;
    if (literal === null) continue;
    if (seenDigits) suffix += literal;
    else prefix += literal;
  }
  return `${prefix}${sign}${body}${suffix}`;
}

// ───────────── 차트 ─────────────

function parseChart(xml) {
  const titleXml = /<c:chart>\s*<c:title>(.*?)<\/c:title>/s.exec(xml)?.[1] ?? "";
  const title = [...titleXml.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => unescapeXml(m[1])).join("");
  const series = [];
  let categories = [];
  /** 두 단 축의 위 단 글자 — 묶음이 시작하는 자리에만 들어 있고 나머지는 빈 글자 */
  let groups = null;
  let horizontal = false;
  for (const group of xml.matchAll(/<c:(barChart|lineChart|areaChart|pieChart)>(.*?)<\/c:\1>/gs)) {
    const kind = group[1] === "barChart" ? "bar" : "line";
    if (kind === "bar" && /<c:barDir val="bar"/.test(group[2])) horizontal = true;
    for (const ser of group[2].matchAll(/<c:ser>(.*?)<\/c:ser>/gs)) {
      const body = ser[1];
      const tx = /<c:tx>(.*?)<\/c:tx>/s.exec(body)?.[1] ?? "";
      const name = unescapeXml(/<c:v>([^<]*)<\/c:v>/.exec(tx)?.[1] ?? "");
      const color = /<c:spPr>.*?<a:srgbClr val="([0-9A-Fa-f]{6})"/s.exec(body)?.[1];
      const catXml = /<c:cat>(.*?)<\/c:cat>/s.exec(body)?.[1] ?? "";
      const levels = [...catXml.matchAll(/<c:lvl>(.*?)<\/c:lvl>/gs)].map((m) => m[1]);
      const pointsOf = (block) => {
        const count = Number(/<c:ptCount val="(\d+)"/.exec(block)?.[1] ?? 0);
        const list = Array.from({ length: count }, () => null);
        for (const pt of block.matchAll(/<c:pt idx="(\d+)"[^>]*>\s*<c:v>([^<]*)<\/c:v>/g)) list[Number(pt[1])] = unescapeXml(pt[2]);
        return list;
      };
      let cats;
      if (levels.length) {
        // 두 단 축("25년" 아래 "1Q·2Q…") — 아래 단 글자 앞에, 위 단이 시작하는 자리에서만 위 단 글자를 붙인다
        const lower = pointsOf(levels[0]);
        const upper = pointsOf(levels[1] ?? "");
        cats = lower.map((label) => label ?? "");
        if (upper.some(Boolean)) groups = lower.map((_, index) => upper[index] ?? "");
      } else cats = pointsOf(catXml).map((label) => label ?? "");
      if (cats.length > categories.length) categories = cats;
      const valXml = /<c:val>(.*?)<\/c:val>/s.exec(body)?.[1] ?? "";
      const format = unescapeXml(/<c:formatCode>([^<]*)<\/c:formatCode>/.exec(valXml)?.[1] ?? "General");
      const values = pointsOf(valXml).map((value) => (value === null || value === "" ? null : Number(value)));
      series.push({ name, kind, ...(color ? { color: `#${color}` } : {}), values, labels: values.map((value) => (value === null ? null : formatNumber(value, format))) });
    }
  }
  return { title, horizontal, categories, ...(groups ? { groups } : {}), series };
}

// ───────────── 「요약」 시트 → 구획 ─────────────

const SECTION = /^[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]+\.\s*/;
// 셀 안의 줄바꿈은 빈칸으로 — "…전환⏎ ; 실질 소비…"처럼 쌍반점으로 이은 자리는 " ; " 로 남긴다
const clean = (text) => text.replace(/\s*\r?\n\s*;\s*/g, " ; ").replace(/\s+/g, " ").trim();

function parseSummary(summary) {
  const { rows, merges, charts } = summary;
  const maxRow = Math.max(...rows.keys());
  const cellsOf = (r) => [...(rows.get(r) ?? new Map()).entries()].sort((a, b) => a[0] - b[0]);
  const first = (r) => cellsOf(r)[0];
  const isSpecial = (r) => {
    const cell = first(r);
    if (!cell || typeof cell[1].v !== "string") return false;
    return SECTION.test(cell[1].v) || /^(□|- |\-\s*\(|※|·|주:|\[참고\])/.test(cell[1].v.trim());
  };
  const hasNumber = (r) => cellsOf(r).some(([, cell]) => typeof cell.v === "number");
  const chartRows = new Set(charts.map((chart) => chart.row));

  const out = { title: "", basis: "", lead: [], sections: [] };
  let section = null;
  let bullet = null;
  const push = (block) => {
    if (!section) {
      section = { title: "", blocks: [] };
      out.sections.push(section);
    }
    section.blocks.push(block);
  };

  let r = Math.min(...rows.keys());
  // 머리 — 제목 · 기준 · [종합]/[추이]
  const headTexts = [];
  while (r <= maxRow && !(first(r) && typeof first(r)[1].v === "string" && SECTION.test(first(r)[1].v))) {
    const cell = first(r);
    if (cell && typeof cell[1].v === "string") headTexts.push(cell[1].v);
    r += 1;
  }
  out.title = clean(headTexts[0] ?? "");
  out.basis = clean(headTexts[1] ?? "");
  for (const text of headTexts.slice(2)) {
    for (const part of text.split(/\n(?=\[)/)) {
      const m = /^\[([^\]]+)\]\s*(.*)$/s.exec(part.trim());
      out.lead.push(m ? { tag: m[1], text: clean(m[2]) } : { tag: "", text: clean(part) });
    }
  }

  for (; r <= maxRow + 1; r += 1) {
    // 이 줄에 놓인 차트 — 바로 윗줄의 글이 차트마다의 설명이다
    if (chartRows.has(r)) {
      const here = charts.filter((chart) => chart.row === r).sort((a, b) => a.col - b.col);
      const captions = cellsOf(r - 1).filter(([, cell]) => typeof cell.v === "string");
      const captionRow = captions.length && !isSpecial(r - 1) && !hasNumber(r - 1);
      push({
        type: "charts",
        items: here.map((chart, index) => {
          // 설명은 차트의 시작 열과 가장 가까운 칸의 글
          const caption = captionRow ? (captions.length === here.length ? captions[index] : captions.reduce((best, item) => (Math.abs(item[0] - chart.col) < Math.abs(best[0] - chart.col) ? item : best)))?.[1].v : null;
          return { title: chart.title, caption: caption ? clean(caption) : "", horizontal: chart.horizontal, categories: chart.categories, ...(chart.groups ? { groups: chart.groups } : {}), series: chart.series };
        }),
      });
      bullet = null;
    }
    const cells = cellsOf(r);
    if (!cells.length) continue;
    const [, head] = cells[0];
    const text = typeof head.v === "string" ? head.v.trim() : "";

    if (SECTION.test(text)) {
      section = { title: clean(text), blocks: [] };
      out.sections.push(section);
      bullet = null;
      continue;
    }
    if (text.startsWith("□")) {
      bullet = { type: "bullet", text: clean(text.replace(/^□\s*/, "")), subs: [] };
      push(bullet);
      continue;
    }
    if (/^-\s*\(/.test(text) || text.startsWith("- ")) {
      const tag = /^-\s*\(([^)]*)\)/.exec(text)?.[1] ?? "";
      const body = cells.slice(1).map(([, cell]) => cell.t).join(" ") || text.replace(/^-\s*(\([^)]*\))?\s*/, "");
      const sub = { tag, text: clean(body) };
      if (bullet) bullet.subs.push(sub);
      else push({ type: "bullet", text: "", subs: [sub] });
      continue;
    }
    if (text.startsWith("※")) {
      bullet = null;
      const notes = { type: "notes", title: clean(text.replace(/^※\s*/, "")), items: [] };
      while (first(r + 1) && typeof first(r + 1)[1].v === "string" && first(r + 1)[1].v.trim().startsWith("·")) {
        r += 1;
        notes.items.push(clean(first(r)[1].v.replace(/^\s*·\s*/, "")));
      }
      push(notes);
      continue;
    }
    if (text.startsWith("주:")) {
      push({ type: "note", text: clean(text) });
      continue;
    }
    // 차트 설명 줄은 차트와 함께 이미 넣었다
    if (chartRows.has(r + 1) && !hasNumber(r)) continue;

    // 표 — 이 줄이 제목(글자만 한두 칸)이고 아래로 이어지는 줄들에 숫자가 있으면 표다
    let end = r;
    while (rows.has(end + 1) && !isSpecial(end + 1) && !chartRows.has(end + 2)) end += 1;
    const body = [];
    for (let k = r; k <= end; k += 1) body.push(k);
    const numeric = body.some(hasNumber);
    if (numeric) {
      const captionIsRow = !hasNumber(r) && cells.length <= 2 && body.length > 1;
      const tableRows = captionIsRow ? body.slice(1) : body;
      const firstData = tableRows.findIndex(hasNumber);
      const columns = [...new Set(tableRows.flatMap((k) => cellsOf(k).map(([col]) => col)))].sort((a, b) => a - b);
      const spanOf = (k, col) => {
        const merge = merges.get(`${k}:${col}`);
        const toCol = merge ? merge.toCol : col;
        return Math.max(1, columns.filter((c) => c >= col && c <= toCol).length);
      };
      const rowOf = (k) => {
        const list = [];
        let at = 0;
        for (const [col, cell] of cellsOf(k)) {
          const index = columns.indexOf(col);
          if (index > at) list.push({ t: "", span: index - at });
          const span = spanOf(k, col);
          const raw = typeof cell.v === "string" ? cell.v : cell.t;
          list.push({
            t: clean(String(raw)),
            span,
            // 굵은 글씨 = 유의 표시는 수치 칸만 (구분 열의 이름도 굵게 적혀 있다)
            ...(cell.bold && typeof cell.v === "number" ? { bold: true } : {}),
            ...(typeof cell.v === "number" ? { num: true, ...(cell.v < 0 ? { neg: true } : cell.v > 0 && /^\+/.test(cell.t) ? { pos: true } : {}) } : {}),
            ...(typeof cell.v === "string" && /^\s+/.test(cell.v) ? { indent: /^\s+/.exec(cell.v)[0].length } : {}),
          });
          at = index + span;
        }
        if (at < columns.length) list.push({ t: "", span: columns.length - at });
        return list;
      };
      push({
        type: "table",
        caption: captionIsRow ? clean(text) : "",
        head: tableRows.slice(0, Math.max(firstData, 0)).map(rowOf),
        rows: tableRows.slice(Math.max(firstData, 0)).map(rowOf),
      });
      bullet = null;
      r = end;
      continue;
    }
    // 그 밖의 글 — 문단
    push({ type: "note", text: cells.map(([, cell]) => clean(String(cell.t))).join(" · ") });
  }
  return out;
}

// ───────────── 원자료 ─────────────

function parseRaw(book) {
  const db = book.sheet("집계DB").rows;
  const header = [...db.get(1).entries()].sort((a, b) => a[0] - b[0]);
  const colOf = (label) => header.find(([, cell]) => String(cell.v).trim() === label)?.[0];
  const kindCol = colOf("집단구분");
  const groupCol = colOf("집단");
  const periodCol = colOf("기간");
  const sampleCol = colOf("표본가구수");
  const itemCols = header.filter(([col]) => col > Math.max(kindCol, groupCol, periodCol, sampleCol) && col !== colOf("가중값 합계(가구)"));

  const quarters = [];
  const groups = [];
  const cube = new Map(); // 집단 → 분기 → 행
  for (const [r, cells] of db) {
    if (r === 1) continue;
    const kind = String(cells.get(kindCol)?.v ?? "");
    const period = String(cells.get(periodCol)?.v ?? "");
    if (!["전체", "세대", "소득"].includes(kind) || !/^\d{4}Q[1-4]$/.test(period)) continue;
    const name = String(cells.get(groupCol)?.v ?? "");
    if (!cube.has(name)) {
      cube.set(name, new Map());
      groups.push({ kind, name });
    }
    cube.get(name).set(period, cells);
    if (!quarters.includes(period)) quarters.push(period);
  }
  quarters.sort();

  // 품목 — 「품목분류」의 순서·분류·계층. 「집계DB」에만 있는 열(공표 분류·비소비지출 항목·가구 특성)은 뒤에 "그 밖"으로 붙인다
  const classRows = book.sheet("품목분류").rows;
  const classHead = [...classRows.entries()].find(([, cells]) => [...cells.values()].some((cell) => String(cell.v).trim() === "계층"));
  const classCols = classHead ? [...classHead[1].entries()] : [];
  const cCat = classCols.find(([, cell]) => String(cell.v).startsWith("분류"))?.[0] ?? 1;
  const cName = classCols.find(([, cell]) => String(cell.v).startsWith("품목"))?.[0] ?? 2;
  const cLevel = classCols.find(([, cell]) => String(cell.v).startsWith("계층"))?.[0] ?? 3;
  const classified = new Map();
  for (const [r, cells] of classRows) {
    if (!classHead || r <= classHead[0]) continue;
    const name = String(cells.get(cName)?.v ?? "").trim();
    if (name) classified.set(name, { cat: String(cells.get(cCat)?.v ?? "").trim(), level: Number(cells.get(cLevel)?.v ?? 0) });
  }
  const items = [];
  const seen = new Set();
  for (const [col, cell] of itemCols) {
    let name = String(cell.v).trim();
    // 같은 이름이 두 번 나오면 뒤의 것은 공표 분류(12대 비목) 쪽이다 — 「집계DB」에서는 이름 끝의 빈칸으로만 구분돼 있다
    if (seen.has(name)) name = `${name} (공표 분류)`;
    seen.add(name);
    const info = classified.get(name);
    items.push({ col, name, cat: info?.cat ?? "그 밖(공표 분류·가구 특성)", level: info?.level ?? 0, order: info ? [...classified.keys()].indexOf(name) : 10_000 + col });
  }
  items.sort((a, b) => a.order - b.order);

  // 금액은 원 단위 정수로, 비중·가구원수 같은 작은 값은 소수 셋째 자리까지
  const round = (value) => (typeof value !== "number" ? null : Math.abs(value) >= 1000 ? Math.round(value) : Number(value.toFixed(3)));
  const values = {};
  for (const { name: group } of groups) {
    values[group] = items.map((item) => quarters.map((quarter) => round(cube.get(group).get(quarter)?.get(item.col)?.v)));
  }
  const samples = Object.fromEntries(groups.map(({ name }) => [name, quarters.map((quarter) => cube.get(name).get(quarter)?.get(sampleCol)?.v ?? null)]));

  // 유의성 — 머리줄(집단구분 …) 아래로. 열 이름은 시트의 글자를 그대로 쓴다(분기가 바뀌면 "4분기 전년동분기比"처럼 달라진다)
  const sigRows = book.sheet("유의성").rows;
  const sigHead = [...sigRows.entries()].find(([, cells]) => String(cells.get(1)?.v ?? "") === "집단구분");
  const sig = { columns: [], rows: {} };
  if (sigHead) {
    const heads = [...sigHead[1].entries()].sort((a, b) => a[0] - b[0]).filter(([col]) => col >= 5);
    // 값 · ± · 유의 가 한 묶음 — "±"·"유의" 열은 앞의 값 열에 딸린다
    const bundles = [];
    for (const [col, cell] of heads) {
      const label = String(cell.v).trim();
      if (label === "±") bundles.at(-1).pm = col;
      else if (label === "유의") bundles.at(-1).star = col;
      else bundles.push({ label, col, format: null });
    }
    sig.columns = bundles.map((bundle) => bundle.label);
    for (const [r, cells] of sigRows) {
      if (r <= sigHead[0]) continue;
      const group = String(cells.get(2)?.v ?? "");
      const item = String(cells.get(4)?.v ?? "").trim();
      if (!group || !item || !cube.has(group)) continue;
      (sig.rows[group] ??= {})[item] = bundles.map((bundle) => {
        const value = cells.get(bundle.col)?.v;
        const pm = bundle.pm ? cells.get(bundle.pm)?.v : undefined;
        const star = bundle.star ? String(cells.get(bundle.star)?.v ?? "").includes("★") : false;
        return [typeof value === "number" ? Number(value.toFixed(4)) : null, typeof pm === "number" ? Number(pm.toFixed(4)) : null, star ? 1 : 0];
      });
    }
  }
  return { quarters, groups, items: items.map(({ name, cat, level }) => ({ name, cat, level })), values, samples, sig };
}

// ───────────── 실행 ─────────────

function convert(file) {
  const base = path.basename(file);
  const m = /(\d{4})\.(\d)Q/.exec(base);
  if (!m) throw new Error(`파일 이름에서 분기를 읽지 못했습니다: ${base} ("2026.3Q_…" 꼴이어야 합니다)`);
  const period = `${m[1]}Q${m[2]}`;
  const book = openWorkbook(file);
  const summary = parseSummary(book.sheet("요약"));
  const raw = parseRaw(book);
  const data = { period, label: `${m[1]}년 ${m[2]}분기`, source: base, generatedAt: new Date().toISOString(), ...summary, raw };
  mkdirSync(OUT_DIR, { recursive: true });
  const outPath = path.join(OUT_DIR, `${period}.json`);
  writeFileSync(outPath, JSON.stringify(data));
  const blocks = summary.sections.flatMap((section) => section.blocks);
  const count = (type) => blocks.filter((block) => block.type === type).length;
  console.log(
    `${base} → data/household/${period}.json  (구획 ${summary.sections.length} · 문장 ${count("bullet")} · 표 ${count("table")} · 그래프 ${blocks.filter((b) => b.type === "charts").reduce((n, b) => n + b.items.length, 0)} · 품목 ${raw.items.length} · 집단 ${raw.groups.length} · 분기 ${raw.quarters.length})`
  );
}

const targets = process.argv.slice(2).length
  ? process.argv.slice(2)
  : readdirSync(path.join(ROOT, "documents"))
      .filter((name) => /^\d{4}\.\dQ.*소비동향.*\.xlsx$/.test(name) && !name.startsWith("~$"))
      .map((name) => path.join(ROOT, "documents", name));
if (!targets.length) {
  console.error('변환할 엑셀이 없습니다. documents/ 에 "2026.3Q_세대별·소득별_소비동향.xlsx" 꼴의 파일을 넣으세요.');
  process.exit(1);
}
for (const target of targets) convert(target);
