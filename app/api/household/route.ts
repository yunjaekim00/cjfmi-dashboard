import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import type { NextRequest } from "next/server";

import type { HouseholdData, HouseholdResponse } from "@/lib/household-types";

/**
 * 가계동향조사 분기 분석.
 *
 * GET            — 올라와 있는 분기 목록과 가장 최근 분기의 자료
 * GET ?period=…  — 그 분기("2026Q3")의 자료
 *
 * 자료는 scripts/household-import.mjs 가 분기 분석 엑셀에서 뽑아 data/household/YYYYQn.json 에 써 둔 것이다.
 * fs 로 읽을 뿐 import 하지 않으므로 next.config.ts 의 outputFileTracingIncludes 에 이 경로를 적어 배포본에 넣는다.
 */
const DIR = path.join(process.cwd(), "data", "household");
const NO_STORE = { "Cache-Control": "no-store" };

/**
 * 다듬은 문장(YYYYQn.edit.json)을 입힌다 — 엑셀 「요약」의 긴 문장을 짧은 줄로 다시 쓴 것 (사용자 지시, 2026-12-01: 요약 시트는 참고용).
 * 원문(source)이 엑셀에서 읽은 문장과 똑같을 때만 적용한다. 엑셀이 바뀌어 어긋나면 화면이 원문을 자동으로 줄나눔한다.
 */
async function applyEdits(data: HouseholdData, key: string) {
  let edits: {
    lead?: Array<{ source: string; lines: string[]; label?: string }>;
    bullets?: Array<{ source: string; lines: string[]; plain?: boolean }>;
    sections?: Array<{ source: string; title?: string; layout?: "cards" | "two" | "digest"; level?: 1 | 2 | 3; no?: string; before?: { title: string; no: string; level: 1 | 2 | 3 }; print?: "start" | "stay" }>;
    subs?: Array<{ source: string; text: string }>;
  };
  try {
    edits = JSON.parse(await readFile(path.join(DIR, `${key}.edit.json`), "utf8"));
  } catch {
    return;
  }
  const leadEdits = new Map((edits.lead ?? []).map((item) => [item.source, item]));
  const bulletEdits = new Map((edits.bullets ?? []).map((item) => [item.source, item]));
  const sectionEdits = new Map((edits.sections ?? []).map((item) => [item.source, item]));
  const subEdits = new Map((edits.subs ?? []).map((item) => [item.source, item.text]));
  for (const line of data.lead) {
    const edit = leadEdits.get(line.text);
    if (edit?.lines?.length) line.lines = edit.lines;
    // 꼬리표 이름 바꾸기 — "추이" → "과거 5년 추이"
    if (edit?.label) line.tag = edit.label;
  }
  for (const section of data.sections) {
    const sectionEdit = sectionEdits.get(section.title);
    if (sectionEdit?.title) section.display = sectionEdit.title;
    if (sectionEdit?.layout) section.layout = sectionEdit.layout;
    if (sectionEdit?.level) section.level = sectionEdit.level;
    if (sectionEdit?.no !== undefined) section.no = sectionEdit.no;
    if (sectionEdit?.before) section.before = sectionEdit.before;
    if (sectionEdit?.print) section.print = sectionEdit.print;
    for (const block of section.blocks) {
      if (block.type !== "bullet") continue;
      for (const sub of block.subs) sub.text = subEdits.get(sub.text) ?? sub.text;
      const edit = bulletEdits.get(block.text);
      if (edit?.lines?.length) {
        block.lines = edit.lines;
        if (edit.plain) block.plain = true;
      }
    }
  }
}

/**
 * 유의성 표시를 걷어 낸다 (사용자 지시, 2026-12-01) — 수치 뒤의 "*", 표의 굵은 글씨, "굵은 글씨·밑줄은 95% 수준에서 유의" 같은 설명.
 * 엑셀에는 그대로 있고 화면에만 내보내지 않는다. 다듬은 문장을 입힌 뒤에 한다(원문 대조는 "*"가 있는 글자로 하므로).
 */
function stripSignificance(data: HouseholdData) {
  const text = (value: string) =>
    value
      .replace(/([\d%p])\*/g, "$1")
      .replace(/\s*[—–-]\s*굵은 글씨[^」]*유의\s*$/, "")
      .replace(/\s*\((집단별 수치는 )?「유의성」 시트( 참조)?\)/g, "")
      .replace(/\* 표시와 /g, "")
      .replace(/유의성 검정을 하지 않았으며, /g, "");
  data.title = text(data.title);
  data.basis = data.basis
    .split(" · ")
    .filter((part) => !part.includes("유의"))
    .map(text)
    .join(" · ");
  for (const line of data.lead) {
    line.text = text(line.text);
    if (line.lines) line.lines = line.lines.map(text);
  }
  for (const section of data.sections) {
    for (const block of section.blocks) {
      if (block.type === "bullet") {
        block.text = text(block.text);
        if (block.lines) block.lines = block.lines.map(text);
        for (const sub of block.subs) sub.text = text(sub.text);
      } else if (block.type === "table") {
        block.caption = text(block.caption);
        for (const row of [...block.head, ...block.rows]) {
          for (const cell of row) {
            cell.t = text(cell.t);
            delete cell.bold;
          }
        }
      } else if (block.type === "charts") {
        for (const chart of block.items) {
          chart.title = text(chart.title);
          chart.caption = text(chart.caption);
        }
      } else if (block.type === "notes") block.items = block.items.map(text);
      else block.text = text(block.text);
    }
  }
}

/**
 * 품목별 구획(level 3)의 하위 줄 순서 — 세부 품목 설명을 먼저, 그다음 소득, 세대 (사용자 지시, 2026-12-01).
 * 꼬리표의 낱말로 가른다: "소득"·"분위" → 소득, "세대"·"○○대"·"○○세"·"고령"·"청년" → 세대, "집단"(증가 집단·감소 집단) → 소득과 세대 사이, 나머지는 품목.
 * 같은 갈래 안에서는 엑셀의 순서를 지킨다.
 */
function orderSubs(data: HouseholdData) {
  const rank = (tag: string) => (/소득|분위/.test(tag) ? 1 : /집단/.test(tag) ? 2 : /세대|\d0대|\d세|고령|청년/.test(tag) ? 3 : 0);
  for (const section of data.sections) {
    if (section.level !== 3) continue;
    for (const block of section.blocks) {
      if (block.type !== "bullet") continue;
      block.subs = block.subs
        .map((sub, index) => ({ sub, index }))
        .sort((a, b) => rank(a.sub.tag) - rank(b.sub.tag) || a.index - b.index)
        .map(({ sub }) => sub);
    }
  }
}

export async function GET(request: NextRequest) {
  let names: string[];
  try {
    names = (await readdir(DIR)).filter((name) => /^\d{4}Q[1-4]\.json$/.test(name)).sort();
  } catch {
    names = [];
  }
  if (!names.length) {
    return Response.json(
      { error: "가계동향조사 자료가 없습니다. 분기 분석 엑셀을 documents/ 에 넣고 node scripts/household-import.mjs 를 실행하세요." },
      { status: 404, headers: NO_STORE }
    );
  }
  const keys = names.map((name) => name.replace(/\.json$/, ""));
  const wanted = request.nextUrl.searchParams.get("period");
  const key = wanted && keys.includes(wanted) ? wanted : keys.at(-1)!;
  try {
    const data = JSON.parse(await readFile(path.join(DIR, `${key}.json`), "utf8")) as HouseholdData;
    await applyEdits(data, key);
    stripSignificance(data);
    orderSubs(data);
    const body: HouseholdResponse = {
      periods: keys.map((item) => ({ key: item, label: `${item.slice(0, 4)}년 ${item.slice(5)}분기` })),
      data,
    };
    return Response.json(body, { headers: NO_STORE });
  } catch (error) {
    const message = error instanceof Error ? error.message : "알 수 없는 오류";
    return Response.json({ error: `자료를 읽지 못했습니다: ${message}` }, { status: 500, headers: NO_STORE });
  }
}
