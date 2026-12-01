"use client";

import { Fragment, useEffect, useMemo, useRef, useState } from "react";

import type { HouseholdBlock, HouseholdCell, HouseholdChart, HouseholdData, HouseholdRaw, HouseholdResponse } from "@/lib/household-types";
import { useNarrow } from "@/lib/useNarrow";

/*
 * "국내 소비동향 › 가계동향조사" — 분기마다 올리는 분석 엑셀(「요약」 시트의 글·표·그래프, 「집계DB」·「유의성」의 원자료)을 그린다.
 * 자료는 /api/household 가 data/household/YYYYQn.json 에서 읽어 준다(엑셀 → JSON 은 scripts/household-import.mjs).
 * 생김새는 소비동향 브리핑과 한 식구(.cb-… 스타일) — 인쇄 설정(쪽 번호 · 첫 쪽의 "CJ미래경영연구원")도 그대로 따른다.
 * 표와 그래프의 수치는 엑셀 그대로다. 문장은 다듬은 것(data/household/YYYYQn.edit.json)이 있으면 그것을 쓴다. 유의성 표시(*·굵은 글씨)는 내보내지 않는다.
 */

/** 분기별로 한 번 받은 자료는 들고 있는다 */
const cache = new Map<string, HouseholdResponse>();

/**
 * 고른 분기의 자료. 이미 받은 분기는 cache 에서 바로 꺼내고(효과 안에서 상태를 바꾸지 않는다),
 * 처음 보는 분기만 받아 온다. 받는 동안에는 앞서 보던 분기의 자료를 그대로 보여 준다.
 */
function useHousehold(period: string | null) {
  const key = period ?? "";
  const [result, setResult] = useState<{ key: string; data: HouseholdResponse | null; error?: string } | null>(null);
  useEffect(() => {
    if (cache.has(key)) return;
    const controller = new AbortController();
    fetch(key ? `/api/household?period=${key}` : "/api/household", { cache: "no-store", signal: controller.signal })
      .then(async (res) => {
        const body = (await res.json().catch(() => null)) as HouseholdResponse | { error?: string } | null;
        if (!res.ok || !body || !("data" in body)) throw new Error(body && "error" in body && body.error ? body.error : `HTTP ${res.status}`);
        cache.set(key, body);
        cache.set(body.data.period, body);
        setResult({ key, data: body });
      })
      .catch((cause) => {
        if (controller.signal.aborted) return;
        setResult((previous) => ({ key, data: previous?.data ?? null, error: cause instanceof Error ? cause.message : "unknown" }));
      });
    return () => controller.abort();
  }, [key]);
  const data = cache.get(key) ?? result?.data ?? null;
  const error = result?.key === key ? result.error : undefined;
  return { data, error, loading: !cache.has(key) && !error };
}

const UP = "var(--up)";
const DOWN = "var(--down)";
/** 메인 선 — 소비동향 브리핑의 주인공 선과 같은 진한 파랑 (사용자 지시, 2026-12-01) */
const MAIN_LINE = "#0000FF";
/** 집단 묶음별 막대 색 — 계 · 가구주 연령대 · 소득분위 */
const SEGMENT_COLORS = ["#475569", "#7fb2e5", "#f2a65a"];
const PALETTE = ["#ff8a00", "#22a38f", "#ef151e", "#6b7280", "#8b5cf6", "#0ea5e9", "#b45309"];

/** 문장 속 부호 붙은 증감률("+3.6%*" · "-4.7%")을 굵게, 증가는 빨강·감소는 파랑으로 */
const SIGNED = /([+\-−]\d[\d,]*(?:\.\d+)?%p?\*?)/;
function Rich({ text }: { text: string }) {
  return (
    <>
      {text.split(SIGNED).map((piece, index) =>
        index % 2 ? (
          <span key={index} className="cb-num" style={{ color: piece.startsWith("+") ? UP : DOWN }}>
            {piece}
          </span>
        ) : (
          <span key={index}>{piece}</span>
        )
      )}
    </>
  );
}

/**
 * 긴 문장을 한눈에 들어오게 — 낱말은 그대로 두고 마디로 나눠 줄을 바꾼다 (사용자 지시, 2026-12-01).
 * 괄호 밖의 ", " · " ; " · "/" 에서 끊고, 너무 짧은 마디(수치 나열 등)는 다음 마디와 붙인다.
 */
function clausesOf(text: string): string[] {
  const pieces: string[] = [];
  let depth = 0;
  let current = "";
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === "(") depth += 1;
    else if (ch === ")") depth = Math.max(0, depth - 1);
    const comma = ch === "," && text[i + 1] === " ";
    const semicolon = ch === ";" && text[i - 1] === " ";
    const slash = ch === "/" && /[가-힣)%*]/.test(text[i - 1] ?? "") && /[가-힣0-9]/.test(text[i + 1] ?? "") && current.length > 18;
    if (depth === 0 && (comma || semicolon || slash)) {
      pieces.push(current.trim());
      current = "";
      if (comma) i += 1;
      continue;
    }
    current += ch;
  }
  if (current.trim()) pieces.push(current.trim());
  // 짧은 마디는 뒤와 붙인다 — "3Q +12.1%*, 상반기 +8.9%*, 2년 연평균 …"
  const merged: string[] = [];
  for (const piece of pieces) {
    const last = merged.at(-1);
    if (last !== undefined && last.length < 20) merged[merged.length - 1] = `${last}, ${piece}`;
    else merged.push(piece);
  }
  if (merged.length > 1 && merged.at(-1)!.length < 12) {
    const tail = merged.pop()!;
    merged[merged.length - 1] = `${merged.at(-1)}, ${tail}`;
  }
  return merged;
}

/** "(처분가능소득) 13분기 만에 …" → 꼬리표 "처분가능소득" 과 본문 */
function tagOf(text: string): { tag: string; body: string } {
  const m = /^\(([^)]*)\)\s*([\s\S]*)$/.exec(text);
  if (!m) return { tag: "", body: text };
  // "1분위, ~220만원" → "1분위(~220만원)" — 분위별 소득 상한은 괄호로 (사용자 지시, 2026-12-01)
  const income = /^(\d분위),\s*(.+)$/.exec(m[1]);
  return { tag: income ? `${income[1]}(${income[2]})` : m[1], body: m[2] };
}

/** 문장 앞 꼬리표 — 진한 남색 바탕의 굵은 글씨로 본문과 가른다 */
function TagChip({ children }: { children: string }) {
  return <span className="hh-tag">{children}</span>;
}

/** 마디마다 한 줄 — 첫 마디는 굵게(결론), 나머지는 보통 굵기 */
function Clauses({ text, lines, lead = true }: { text: string; lines?: string[]; lead?: boolean }) {
  const list = lines?.length ? lines : clausesOf(text);
  return (
    <span className="hh-clauses">
      {list.map((clause, index) => (
        <span key={index} className={index === 0 && lead ? "hh-clause hh-clause-lead" : "hh-clause"}>
          {list.length > 1 ? <span aria-hidden className="hh-clause-dot" /> : null}
          <Rich text={clause} />
        </span>
      ))}
    </span>
  );
}

export function HouseholdReport() {
  const [picked, setPicked] = useState<string | null>(null);
  const [view, setView] = useState<"summary" | "raw">("summary");
  const state = useHousehold(picked);

  if (!state.data) {
    return (
      <div className="cb rounded-2xl border border-line bg-card px-5 py-6" aria-busy={state.loading}>
        <p className="text-[15px]">{state.error ? `가계동향조사 자료를 불러오지 못했습니다 : ${state.error}` : "가계동향조사 분석 자료를 불러오는 중입니다…"}</p>
      </div>
    );
  }
  const { data, periods } = state.data;

  return (
    <div className="cb hh-report space-y-4">
      {state.error ? <p className="rounded-xl border border-line bg-[#fff8e6] px-4 py-2 text-[14px]">고른 분기를 불러오지 못했습니다 : {state.error}</p> : null}
      <div className={view === "summary" ? "cb-layout" : undefined}>
      {view === "summary" ? <SideNav data={data} /> : null}
      <article className="cb-sheet min-w-0">
        <header className="cb-hero cb-anchor" id="hh-top">
          <div className="min-w-0">
            <p className="cb-kicker">국내 소비동향 · 가계동향조사</p>
            <h2 className="cb-hero-title">{data.title}</h2>
            <p className="cb-hero-basis">{data.basis}</p>
          </div>
          <div className="cb-hero-meta">
            <span className="cb-org">CJ미래경영연구원</span>
            <button type="button" onClick={() => window.print()} className="cb-print" title="A3 용지에 맞춰 인쇄합니다(인쇄 창에서 용지 A3 선택)">
              <span aria-hidden>⎙</span> 인쇄
            </button>
          </div>
        </header>

        <div className="cb-picker-row mt-3 flex flex-wrap items-center gap-3">
          <QuarterPicker periods={periods} active={data.period} onPick={setPicked} loading={state.loading} />
          <nav className="flex items-center gap-1 rounded-lg bg-[#eef2f7] p-1" role="tablist" aria-label="보기">
            {(
              [
                ["summary", "요약"],
                ["raw", "원자료"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={view === id}
                onClick={() => setView(id)}
                className={["rounded-md px-4 py-1 text-[15px] transition-colors", view === id ? "bg-white font-bold text-ink shadow-[0_1px_2px_rgba(0,0,0,0.1)]" : "text-ink-2 hover:text-ink"].join(" ")}
              >
                {label}
              </button>
            ))}
          </nav>
        </div>

        {view === "summary" ? <Summary data={data} /> : <RawView key={data.period} raw={data.raw} label={data.label} />}

        <p className="mt-6 border-t border-line pt-3 text-[14px] text-ink-2">※ 자료: 국가데이터처 가계동향조사 원자료 분석 — 「{data.source}」</p>
      </article>
      </div>
    </div>
  );
}

const titleOf = (section: HouseholdData["sections"][number]) => section.display ?? section.title.replace(/^[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]+\.\s*/, "");
/** 바로가기에 적는 짧은 이름 — "품목별 — 식품" → "식품", 괄호 설명은 뗀다 */
const shortOf = (title: string) => (title.split(" — ").at(-1) ?? title).replace(/\s*\([^)]*\)\s*$/, "").trim();

/** 왼쪽 바로가기 — 브리핑과 같은 모양. 구획 제목으로 옮겨 간다 */
function SideNav({ data }: { data: HouseholdData }) {
  const jump = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  return (
    <nav className="cb-nav" aria-label="구획 바로가기">
      <p className="cb-nav-title">바로가기</p>
      <ul className="cb-nav-list">
        <li>
          <button type="button" className="cb-nav-item" onClick={() => jump("hh-top")}>
            주요 특징
          </button>
        </li>
        {data.sections.map((section, index) =>
          section.title ? (
            <Fragment key={index}>
              {section.before ? (
                <li>
                  <button type="button" className={`cb-nav-item hh-nav-${section.before.level}`} onClick={() => jump(`hh-sec-${index}-before`)}>
                    <span className="cb-nav-no">{section.before.no}</span>
                    {section.before.title}
                  </button>
                </li>
              ) : null}
              <li>
                <button type="button" className={`cb-nav-item hh-nav-${section.level ?? 1}`} onClick={() => jump(`hh-sec-${index}`)}>
                  <span className="cb-nav-no">{section.no ?? String(index + 1).padStart(2, "0")}</span>
                  {shortOf(titleOf(section))}
                </button>
              </li>
            </Fragment>
          ) : null
        )}
      </ul>
    </nav>
  );
}

/** 분기 고르기 — 브리핑의 달·분기 버튼과 같은 모양 */
function QuarterPicker({ periods, active, onPick, loading }: { periods: Array<{ key: string; label: string }>; active: string; onPick: (key: string) => void; loading: boolean }) {
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  const latest = periods.at(-1)?.key;
  return (
    <div className="cb-picker" style={{ marginTop: 0 }} ref={boxRef}>
      <button type="button" className="cb-picker-button" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        <span className="cb-picker-caption">분기 선택</span>
        <span className="cb-bold">{periods.find((item) => item.key === active)?.label ?? active}</span>
        <span aria-hidden className="cb-picker-caret">
          {loading ? "…" : open ? "▴" : "▾"}
        </span>
      </button>
      {open ? (
        <ul className="cb-picker-list" role="listbox" aria-label="분기 선택">
          {[...periods].reverse().map((item) => (
            <li key={item.key} role="option" aria-selected={item.key === active}>
              <button
                type="button"
                className={item.key === active ? "cb-picker-item cb-picker-item-on" : "cb-picker-item"}
                onClick={() => {
                  onPick(item.key);
                  setOpen(false);
                }}
              >
                {item.label}
                {item.key === latest ? <span className="cb-picker-tag">최근</span> : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

// ───────────── 요약 ─────────────

function Summary({ data }: { data: HouseholdData }) {
  return (
    <>
      {data.lead.length ? (
        <div className="cb-summary">
          <p className="cb-summary-label">주요 특징</p>
          <ul className="cb-summary-list" style={{ borderTop: "none", paddingTop: 4 }}>
            {data.lead.map((line, index) => (
              <li key={index} className="cb-summary-item">
                <span>{line.tag ? <TagChip>{line.tag}</TagChip> : null}</span>
                <span className="hh-text">
                  <Clauses text={line.text} lines={line.lines} />
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {data.sections.map((section, index) => (
        <section key={index} className={`cb-section cb-anchor ${(section.level ?? 1) === 3 && !section.before ? "mt-7" : "mt-10"} ${section.print ? `hh-print-${section.print}` : ""}`} id={`hh-sec-${index}`}>
          {section.before ? (
            <SectionHeading id={`hh-sec-${index}-before`} level={section.before.level} no={section.before.no} title={section.before.title} />
          ) : null}
          {section.title ? <SectionHeading level={section.level ?? 1} no={section.no ?? String(index + 1).padStart(2, "0")} title={titleOf(section)} /> : null}
          <div className={`mt-4 space-y-4 ${section.layout === "digest" ? "hh-digest" : ""}`}>
            {section.layout === "cards" ? <Cards blocks={section.blocks} /> : null}
            {/* 두 열 — 문장들을 아래로 늘어놓지 않고 좌우 두 칸에 나눠 놓는다 (사용자 지시, 2026-12-01) */}
            {section.layout === "two" ? (
              <div className="hh-pair hh-two">
                {section.blocks
                  .filter((block) => block.type === "bullet")
                  .map((block, i) => (
                    <Block key={i} block={block} />
                  ))}
              </div>
            ) : null}
            {section.layout === "digest" ? <Digest blocks={section.blocks} /> : null}
            {(section.layout === "digest" ? [] : arrange(section.layout ? section.blocks.filter((block) => block.type !== "bullet") : section.blocks, data.raw)).map((entry, blockIndex) =>
              entry.type === "pair" ? (
                <div key={blockIndex} className="hh-pair">
                  {entry.bullets.map((bullet, i) => (
                    <Block key={`b${i}`} block={bullet} />
                  ))}
                  {entry.charts.map((chart, i) => (
                    <Block key={`c${i}`} block={{ type: "charts", items: [chart] }} half />
                  ))}
                </div>
              ) : entry.type === "split" ? (
                <div key={blockIndex} className="hh-pair hh-split">
                  <Block block={{ type: "charts", items: [entry.chart] }} half />
                  <Block block={entry.table} />
                </div>
              ) : (
                // 품목 구획에서 한 줄 전체를 쓰는 문단(여가)은 세부 항목을 두 열로 놓는다 (사용자 지시, 2026-12-01)
                <Block key={blockIndex} block={entry} wideSubs={section.level === 3} />
              )
            )}
          </div>
        </section>
      ))}
    </>
  );
}

/**
 * 요약 배치 — 문장은 결론 줄만 보이고 세부 근거는 접어 둔다. 잇달아 나오는 두 문장(뒤에 그래프 두 개가 따르는 짝)은 좌우로 놓는다.
 * 글이 많은 구획(과거 5년 추이)을 한눈에 들어오게 한다 (사용자 지시, 2026-12-01).
 */
function Digest({ blocks }: { blocks: HouseholdBlock[] }) {
  const groups: HouseholdBlock[][] = [];
  for (const block of blocks) {
    const last = groups.at(-1);
    if (block.type === "bullet" && last && last[0].type === "bullet" && last.length < 2) last.push(block);
    else groups.push([block]);
  }
  return (
    <>
      {groups.map((group, index) =>
        group.length === 2 ? (
          <div key={index} className="hh-pair hh-two">
            {group.map((block, i) => (
              <Block key={i} block={block} foldSubs />
            ))}
          </div>
        ) : (
          <Block key={index} block={group[0]} foldSubs />
        )
      )}
    </>
  );
}

/** 구획 제목 — 장(파랑 띠) · 절(굵은 밑줄) · 품목(작은 제목) 세 층 */
function SectionHeading({ level, no, title, id }: { level: 1 | 2 | 3; no: string; title: string; id?: string }) {
  if (level === 1) {
    return (
      <h3 className="cb-heading cb-anchor" id={id}>
        {no ? <span className="cb-number">{no}</span> : null}
        {title}
      </h3>
    );
  }
  return (
    <h4 className={`cb-anchor ${level === 2 ? "hh-h2" : "hh-h3"}`} id={id}>
      {no ? <span className="hh-h-no">{no}</span> : null}
      {title}
    </h4>
  );
}

/** 카드 배치 — 문장마다 카드 한 장(꼬리표 · 짧은 줄들). 세부 근거(하위 줄)는 접어 둔다. 전망처럼 나열이 긴 구획을 한눈에 보이게 한다 */
function Cards({ blocks }: { blocks: HouseholdBlock[] }) {
  const bullets = blocks.filter((block): block is Extract<HouseholdBlock, { type: "bullet" }> => block.type === "bullet" && Boolean(block.text));
  return (
    <div className="hh-cards" style={{ gridTemplateColumns: `repeat(${Math.min(bullets.length, 4)}, minmax(0, 1fr))` }}>
      {bullets.map((bullet, index) => {
        const head = tagOf(bullet.text);
        return (
          <div key={index} className="hh-card">
            {head.tag ? <TagChip>{head.tag}</TagChip> : null}
            <div className="mt-2">
              <Clauses text={head.body} lines={bullet.lines} lead={!bullet.plain} />
            </div>
            {bullet.subs.length ? (
              <details className="hh-card-more">
                <summary>근거 {bullet.subs.length}건</summary>
                <ul>
                  {bullet.subs.map((sub, i) => (
                    <li key={i}>
                      <span className="hh-subtag">{sub.tag}</span> <Rich text={sub.text} />
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

/** 좌우로 견주어 보는 짝 — 왼쪽·오른쪽 문장의 꼬리표 (사용자 지시, 2026-12-01) */
const PAIRS: Array<[string, string]> = [
  ["내식", "외식"],
  ["패션", "뷰티"],
];

type TableBlock = Extract<HouseholdBlock, { type: "table" }>;
type Arranged = HouseholdBlock | { type: "pair"; bullets: HouseholdBlock[]; charts: HouseholdChart[] } | { type: "split"; chart: HouseholdChart; table: TableBlock };

/**
 * 구획 안의 배치.
 *   짝(내식·외식, 패션·뷰티)이 있으면 — 문장을 좌우로, 그 아래 그래프도 좌우로, 그 밑에 두 품목의 연도별 지출액 표, 나머지 표는 그 아래.
 *     한쪽 그래프가 엑셀에 없으면(내식) 다른 쪽과 같은 양식으로 원자료에서 새로 그린다.
 *   짝이 없으면 — 그래프 하나 바로 다음에 표가 오는 자리(여가)는 그래프와 표를 좌우로 놓는다.
 */
function arrange(blocks: HouseholdBlock[], raw: HouseholdRaw): Arranged[] {
  const tagged = (tag: string) => blocks.find((block) => block.type === "bullet" && tagOf(block.text).tag === tag);
  const pair = PAIRS.find(([left, right]) => tagged(left) && tagged(right));
  if (!pair) {
    const out: Arranged[] = [];
    for (let i = 0; i < blocks.length; i += 1) {
      const block = blocks[i];
      const next = blocks[i + 1];
      if (block.type === "charts" && block.items.length === 1 && next?.type === "table") {
        out.push({ type: "split", chart: block.items[0], table: next });
        i += 1;
      } else out.push(block);
    }
    return out;
  }
  const bullets = pair.map((tag) => tagged(tag)!);
  const allCharts = blocks.flatMap((block) => (block.type === "charts" ? block.items : []));
  const chartOfTag = (tag: string) => allCharts.find((chart) => chart.title.startsWith(tag));
  const template = pair.map(chartOfTag).find((chart): chart is HouseholdChart => Boolean(chart));
  const drawn = pair.map((tag) => chartOfTag(tag) ?? (template ? groupChart(tag, template, raw) : null)).filter((chart): chart is HouseholdChart => chart !== null);
  // 좌우로 견주는 그래프는 세로축 범위를 같게 — 눈금이 다르면 막대 높이를 서로 비교할 수 없다
  const numbers = drawn.flatMap((chart) => chart.series.flatMap((series) => series.values)).filter((value): value is number => value !== null);
  const range: [number, number] | undefined = numbers.length ? [Math.min(0, ...numbers), Math.max(0, ...numbers)] : undefined;
  const charts = drawn.map((chart) => (range ? { ...chart, range } : chart));
  const used = new Set<HouseholdChart>(drawn);
  const yearly = yearTable(pair, raw);
  // 엑셀의 "22년 3Q … 26년 3Q" 한 줄짜리 표(패션 지출액)는 두 품목을 함께 담은 표로 바꿔 넣는다
  const isYearRow = (block: HouseholdBlock) => block.type === "table" && block.head.length === 1 && block.head[0].every((cell) => /^\d\d년 \dQ$/.test(cell.t));
  const rest: HouseholdBlock[] = [];
  for (const block of blocks) {
    if (bullets.includes(block)) continue;
    if (yearly && isYearRow(block)) continue;
    if (block.type === "charts") {
      const left = block.items.filter((chart) => !used.has(chart));
      if (left.length) rest.push({ type: "charts", items: left });
    } else rest.push(block);
  }
  return [{ type: "pair", bullets, charts }, ...(yearly ? [yearly] : []), ...rest];
}

/** 두 품목의 연도별 같은 분기 지출액 표 — 「집계DB」의 전체 가구 금액 */
function yearTable(tags: string[], raw: HouseholdRaw): TableBlock | null {
  const quarter = raw.quarters.at(-1)?.slice(5);
  if (!quarter) return null;
  const columns = raw.quarters.map((key, index) => ({ key, index })).filter(({ key }) => key.endsWith(`Q${quarter}`));
  const rows = tags
    .map((tag) => {
      const itemIndex = raw.items.findIndex((entry) => entry.name === tag || entry.name.startsWith(`${tag}(`));
      return itemIndex < 0 ? null : { tag, values: columns.map(({ index }) => raw.values["전체"]?.[itemIndex]?.[index] ?? null) };
    })
    .filter((row): row is { tag: string; values: Array<number | null> } => row !== null);
  if (rows.length !== tags.length || !columns.length) return null;
  return {
    type: "table",
    caption: `${quarter}Q ${tags.join("·")} 지출액(전체 가구, 원)`,
    head: [[{ t: "구분", span: 1 }, ...columns.map(({ key }) => ({ t: `${key.slice(2, 4)}년 ${quarter}Q`, span: 1 }))]],
    rows: rows.map((row) => [{ t: row.tag, span: 1 }, ...row.values.map((value) => ({ t: won(value), span: 1, num: true }))]),
  };
}

/** 집단별(계 · 연령대 · 소득분위) 3분기 막대 + 상반기 선 — template 과 같은 축·색·계열 이름으로, 원자료(「유의성」 시트의 증감률 열)에서 그린다 */
function groupChart(tag: string, template: HouseholdChart, raw: HouseholdRaw): HouseholdChart | null {
  const item = raw.items.find((entry) => entry.name === tag || entry.name.startsWith(`${tag}(`))?.name;
  if (!item || template.series.length < 2 || template.categories.length !== raw.groups.length) return null;
  const valueOf = (group: string, column: number) => raw.sig.rows[group]?.[item]?.[column]?.[0] ?? null;
  const series = template.series.slice(0, 2).map((source, index) => {
    // 「유의성」 열: 0 금액 · 1 분기 전년동분기比 · 2 상반기 전년동기比
    const values = raw.groups.map((group) => valueOf(group.name, index + 1));
    return { name: source.name, kind: source.kind, ...(source.color ? { color: source.color } : {}), values, labels: values.map((value) => (value === null ? null : pct(value))) };
  });
  const [now, before] = series;
  const higher = now.values.filter((value, index) => value !== null && before.values[index] !== null && value > (before.values[index] as number)).length;
  return {
    title: `${tag}, ${raw.groups.length}개 집단 중 ${higher}개에서 ${now.name} 증가율이 ${before.name} 상회`,
    caption: `집단별 ${raw.sig.columns[1] ?? ""}와 ${raw.sig.columns[2] ?? ""}`,
    horizontal: false,
    categories: template.categories,
    ...(template.groups ? { groups: template.groups } : {}),
    series,
  };
}

function Block({ block, half = false, wideSubs = false, foldSubs = false }: { block: HouseholdBlock; half?: boolean; wideSubs?: boolean; foldSubs?: boolean }) {
  if (block.type === "bullet") {
    const head = tagOf(block.text);
    return (
      <div className="hh-bullet">
        {block.text ? (
          <div className="hh-bullet-head">
            {head.tag ? <TagChip>{head.tag}</TagChip> : null}
            <Clauses text={head.body} lines={block.lines} />
          </div>
        ) : null}
        {block.subs.length && foldSubs ? (
          // 세부 근거는 접어 둔다 — 결론 줄만 한눈에 보이게 (사용자 지시, 2026-12-01: 과거 5년 추이의 글이 너무 많다)
          <details className="hh-card-more hh-fold">
            <summary>세부 근거 {block.subs.length}건</summary>
            <ul>
              {block.subs.map((sub, index) => (
                <li key={index}>
                  <span className="hh-subtag">{sub.tag}</span> <Rich text={sub.text} />
                </li>
              ))}
            </ul>
          </details>
        ) : block.subs.length ? (
          <ul className={wideSubs && block.subs.length >= 4 ? "hh-subs hh-subs-two" : "hh-subs"}>
            {block.subs.map((sub, index) => (
              <li key={index}>
                <span className="hh-subtag">{sub.tag}</span>
                <span>
                  <Rich text={sub.text} />
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    );
  }
  if (block.type === "charts") {
    return (
      <div className="hh-charts grid gap-4" style={{ gridTemplateColumns: `repeat(${Math.min(block.items.length, 3)}, minmax(0, 1fr))` }}>
        {/* half: 짝 배치의 한 칸 — 두 칸짜리 차트와 같은 크기로 그린다 */}
        {block.items.map((chart, index) => (
          <figure key={index} className="cb-block hh-figure" style={{ padding: "14px 16px 12px" }}>
            <p className="cb-bold text-[18px] leading-snug">{chart.title}</p>
            {chart.caption ? <p className="mt-1 text-[15px] leading-snug text-ink-2">{chart.caption}</p> : null}
            <div className="hh-figure-plot" style={block.items.length === 1 && !half ? { maxWidth: 860 } : undefined}>
              {chart.horizontal ? <HorizontalBars chart={chart} /> : <ColumnChart chart={chart} cols={half ? 2 : Math.min(block.items.length, 3)} />}
            </div>
          </figure>
        ))}
      </div>
    );
  }
  if (block.type === "table") return <DataTable caption={block.caption} head={block.head} rows={block.rows} />;
  if (block.type === "notes") {
    return (
      <div className="cb-background" style={{ display: "block" }}>
        <p className="cb-bold text-[16px]">※ {block.title}</p>
        <ul className="mt-1 space-y-1 text-[16px] leading-relaxed">
          {block.items.map((item, index) => (
            <li key={index}>· {item}</li>
          ))}
        </ul>
      </div>
    );
  }
  return <p className="text-[15px] leading-relaxed text-ink-2">{block.text}</p>;
}

function DataTable({ caption, head, rows }: { caption: string; head: HouseholdCell[][]; rows: HouseholdCell[][] }) {
  const columns = Math.max(0, ...[...head, ...rows].map((row) => row.reduce((n, cell) => n + cell.span, 0)));
  return (
    <div className="cb-block" style={{ padding: 0 }}>
      {caption ? <p className="cb-block-title" style={{ margin: 0, display: "block" }}>{caption}</p> : null}
      <div className="overflow-x-auto px-4 py-3">
        <table className={`w-full border-collapse ${columns >= 12 ? "text-[14.5px]" : "text-[16px]"}`}>
          {head.length ? (
            <thead>
              {head.map((row, r) => (
                <tr key={r} className="bg-[#eef5fc]">
                  {row.map((cell, c) => (
                    <th key={c} colSpan={cell.span} className={`cb-bold border border-[#c9d6e5] px-2 py-1.5 text-[14px] leading-tight ${c === 0 && r === head.length - 1 ? "text-left" : "text-center"}`}>
                      {cell.t}
                    </th>
                  ))}
                </tr>
              ))}
            </thead>
          ) : null}
          <tbody>
            {rows.map((row, r) => (
              <tr key={r}>
                {row.map((cell, c) => (
                  <td
                    key={c}
                    colSpan={cell.span}
                    className={`tabular border border-[#dbe3ee] px-2 py-1.5 ${cell.num ? "text-right" : c === 0 ? "text-left" : "text-center"}`}
                    style={{ ...(cell.indent ? { paddingLeft: 8 + cell.indent * 7 } : {}), ...(cell.neg ? { color: DOWN } : cell.pos ? { color: UP } : {}) }}
                  >
                    {cell.t}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ───────────── 차트 ─────────────

/** 세로 막대 + 선 — 엑셀 차트의 값과 색을 그대로 쓴다 */
function ColumnChart({ chart, cols }: { chart: HouseholdChart; cols: number }) {
  /*
   * 휴대폰(narrow) — 그림 폭이 330px 안팎이라 좌표계를 좁혀 글자가 작아지지 않게 한다.
   * 항목이 많은 차트(원자료의 분기별 선 등)는 좁히면 축 글자가 겹치므로 넓게 그리고 옆으로 밀어 본다(dense).
   */
  const narrow = useNarrow();
  const n = chart.categories.length;
  const dense = narrow && n > 10;
  const wide = cols === 1 && !narrow;
  const width = dense ? 600 : narrow ? 380 : wide ? 760 : cols === 2 ? 560 : 420;
  const height = dense ? 230 : narrow ? 214 : wide ? 220 : cols === 2 ? 215 : 205;
  const padRight = 8;
  const hasGroups = Boolean(chart.groups);
  const top = 22;
  const bottom = hasGroups ? 40 : 24;
  const all = chart.series.flatMap((s) => s.values).filter((v): v is number => v !== null);
  if (!all.length || !n) return <p className="text-[14px] text-muted">그릴 자료가 없습니다.</p>;
  let max = chart.range ? chart.range[1] : Math.max(...all);
  let min = chart.range ? chart.range[0] : Math.min(...all);
  // 지수(100 안팎)처럼 0 에서 멀리 떨어진 값은 0 부터 그리지 않는다
  const fromZero = !(min > 0 && min > max * 0.6);
  if (fromZero) {
    max = Math.max(0, max);
    min = Math.min(0, min);
  }
  const pad = (max - min || 1) * 0.12;
  const hi = max + pad;
  const lo = fromZero && min === 0 ? 0 : min - pad;
  const y = (v: number) => top + ((hi - v) / (hi - lo)) * (height - top - bottom);
  const bars = chart.series.filter((s) => s.kind === "bar");
  const lines = chart.series.filter((s) => s.kind === "line");
  const labelBars = bars.length > 0 && n * bars.length <= 14;
  const labelLines = n <= 7 && lines.length <= 3 && (bars.length === 0 || n <= 5);
  // 점마다 값을 적지 못하는 차트(계열·기간이 많은 원자료 차트)는 왼쪽에 눈금을 둔다
  const ticks = !labelBars && !labelLines && bars.length === 0;
  const padLeft = ticks ? 44 : 6;
  const percent = chart.series.some((s) => s.labels.some((label) => label?.includes("%")));
  const tickText = (v: number) => (percent ? `${v > 0 ? "+" : v < 0 ? "-" : ""}${Math.abs(v * 100).toFixed(0)}%` : v.toFixed(Math.abs(hi - lo) < 10 ? 1 : 0));
  const slot = (width - padLeft - padRight) / n;
  const cx = (i: number) => padLeft + slot * i + slot / 2;
  const barWidth = Math.min(26, (slot * 0.72) / Math.max(bars.length, 1));
  // 첫 번째 선이 메인 — 막대와 함께 있어도 진한 파랑(#0000FF)으로 그린다 (사용자 지시, 2026-12-01). 나머지 계열은 엑셀의 색 그대로
  const mainLine = lines[0]?.name;
  const colorOf = (name: string) => (name === mainLine ? MAIN_LINE : (chart.series.find((s) => s.name === name)?.color ?? PALETTE[chart.series.findIndex((s) => s.name === name) % PALETTE.length]));
  // 계 · 가구주 연령대 · 소득분위가 한 축에 놓인 차트는 묶음마다 막대 색을 달리한다 (사용자 지시, 2026-12-01)
  const leading = chart.groups && !chart.groups[0] ? 1 : 0; // 묶음에 들지 않는 맨 앞 항목(계)이 있는가
  const segments = chart.groups && bars.length === 1 ? chart.groups.map((_, i) => chart.groups!.slice(0, i + 1).filter(Boolean).length - (leading ? 0 : 1)) : null;
  const segmentNames = segments ? [...(leading ? [chart.categories[0] ?? "계"] : []), ...chart.groups!.filter(Boolean)] : [];
  const segmentColors = leading ? SEGMENT_COLORS : SEGMENT_COLORS.slice(1);
  const barColor = (name: string, i: number) => (segments ? segmentColors[segments[i] % segmentColors.length] : colorOf(name));
  const fontSize = wide ? 11.5 : 11;
  const base = fromZero ? y(0) : height - bottom;

  /*
   * 값 라벨의 자리 — 라벨끼리, 그리고 라벨과 선이 겹치지 않게 한다 (사용자 지시, 2026-12-01).
   * 후보 자리를 차례로 대 보고(막대: 막대 끝 바깥 → 선 너머 → 막대 안쪽, 선: 점 위 → 점 아래),
   * 이미 놓인 라벨이나 지나가는 선과 겹치지 않는 첫 자리에 놓는다. 놓을 자리가 없으면 적지 않는다(값은 마우스를 올리면 보인다).
   */
  type Placed = { x: number; y: number; text: string; color: string; bold: boolean };
  const placed: Placed[] = [];
  const boxes: Array<{ x1: number; x2: number; y1: number; y2: number }> = [];
  const lineYAt = (values: Array<number | null>, x: number): number | null => {
    for (let i = 0; i < values.length - 1; i += 1) {
      const a = values[i];
      const b = values[i + 1];
      if (a === null || b === null) continue;
      if (x >= cx(i) - 0.01 && x <= cx(i + 1) + 0.01) return y(a) + ((y(b) - y(a)) * (x - cx(i))) / (cx(i + 1) - cx(i));
    }
    const only = values.findIndex((v, i) => v !== null && Math.abs(cx(i) - x) < 0.5);
    return only >= 0 ? y(values[only] as number) : null;
  };
  const tryPlace = (text: string | null, x: number, candidates: number[], color: string, bold: boolean, ownLine?: string) => {
    if (!text) return;
    const half = (text.length * fontSize * 0.58) / 2 + 1;
    for (const baseline of candidates) {
      const box = { x1: x - half, x2: x + half, y1: baseline - fontSize + 1, y2: baseline + 2 };
      if (box.y1 < 0 || box.y2 > height - bottom + 2 || box.x1 < -2 || box.x2 > width + 2) continue;
      if (boxes.some((other) => box.x1 < other.x2 && box.x2 > other.x1 && box.y1 < other.y2 && box.y2 > other.y1)) continue;
      // 선이 라벨을 가로지르는가 — 라벨의 왼쪽 · 가운데 · 오른쪽에서 선의 높이를 본다
      const crossed = lines.some((line) => {
        if (line.name === ownLine) return false;
        return [box.x1, x, box.x2].some((px) => {
          const ly = lineYAt(line.values, px);
          return ly !== null && ly > box.y1 - 2 && ly < box.y2 + 2;
        });
      });
      if (crossed) continue;
      boxes.push(box);
      placed.push({ x, y: baseline, text, color, bold });
      return;
    }
  };
  if (labelBars) {
    bars.forEach((s, b) =>
      s.values.forEach((v, i) => {
        if (v === null) return;
        const x = cx(i) - (barWidth * bars.length) / 2 + barWidth * b + barWidth / 2;
        const yTop = Math.min(y(v), base);
        const h = Math.max(1, Math.abs(y(v) - base));
        const up = v >= 0 || !fromZero;
        const outside = up ? yTop - 3 : yTop + h + fontSize;
        // 막대 끝 바깥에 선이 지나가면 그 선 너머에 적는다
        const beyond = lines
          .map((line) => lineYAt(line.values, x))
          .filter((ly): ly is number => ly !== null)
          .map((ly) => (up ? ly - 6 : ly + fontSize + 5))
          .filter((cy) => (up ? cy < outside && outside - cy < 34 : cy > outside && cy - outside < 34));
        const inside = h > fontSize + 6 ? [up ? yTop + fontSize + 1 : yTop + h - 4] : [];
        tryPlace(s.labels[i], x, [outside, ...beyond, ...inside], "#111827", false);
      })
    );
  }
  if (labelLines) {
    lines.forEach((s) =>
      s.values.forEach((v, i) => {
        if (v === null) return;
        tryPlace(s.labels[i], cx(i), [y(v) - 6, y(v) + fontSize + 4, y(v) - 6 - fontSize, y(v) + 2 * fontSize + 4], colorOf(s.name), true, s.name);
      })
    );
  }

  return (
    <div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[13.5px] text-ink-2">
        {chart.series.map((s) =>
          s.kind === "bar" && segments ? (
            <span key={s.name} className="inline-flex items-center gap-2">
              {s.name} 막대 :
              {segmentNames.map((name, i) => (
                <span key={name} className="inline-flex items-center gap-1">
                  <span className="inline-block h-2.5 w-2.5" style={{ background: segmentColors[i % segmentColors.length] }} />
                  {name}
                </span>
              ))}
            </span>
          ) : (
            <span key={s.name} className="inline-flex items-center gap-1.5">
              <span className={s.kind === "bar" ? "inline-block h-2.5 w-2.5" : "inline-block h-[3px] w-5"} style={{ background: colorOf(s.name) }} />
              {s.name}
            </span>
          )
        )}
      </div>
      <div className={dense ? "overflow-x-auto" : undefined}>
      <svg viewBox={`0 0 ${width} ${height}`} className="mt-1 w-full" style={dense ? { minWidth: width } : undefined} role="img" aria-label={chart.title}>
        {ticks
          ? [0, 1, 2, 3, 4].map((step) => {
              const v = lo + ((hi - lo) * step) / 4;
              return (
                <g key={step}>
                  <line x1={padLeft} x2={width - padRight} y1={y(v)} y2={y(v)} stroke="#e5e9ef" strokeWidth={0.8} />
                  <text x={padLeft - 5} y={y(v) + 4} textAnchor="end" fontSize={fontSize} fill="#4b5563">
                    {tickText(v)}
                  </text>
                </g>
              );
            })
          : null}
        <line x1={padLeft} x2={width - padRight} y1={base} y2={base} stroke="#9ca3af" strokeWidth={0.8} />
        {bars.map((s, b) =>
          s.values.map((v, i) => {
            if (v === null) return null;
            const x = cx(i) - (barWidth * bars.length) / 2 + barWidth * b;
            const yTop = Math.min(y(v), base);
            const h = Math.max(1, Math.abs(y(v) - base));
            return (
              <g key={`${s.name}-${i}`}>
                <rect x={x + 0.5} y={yTop} width={barWidth - 1} height={h} fill={barColor(s.name, i)}>
                  <title>{`${chart.categories[i]} ${s.name} ${s.labels[i] ?? ""}`}</title>
                </rect>
              </g>
            );
          })
        )}
        {lines.map((s) => {
          const points = s.values.map((v, i) => (v === null ? null : `${cx(i)},${y(v)}`)).filter(Boolean);
          return (
            <g key={s.name}>
              <polyline points={points.join(" ")} fill="none" stroke={colorOf(s.name)} strokeWidth={s.name === mainLine ? 3 : 2} />
              {s.values.map((v, i) =>
                v === null ? null : (
                  <g key={i}>
                    <circle cx={cx(i)} cy={y(v)} r={2.8} fill={colorOf(s.name)}>
                      <title>{`${chart.categories[i]} ${s.name} ${s.labels[i] ?? ""}`}</title>
                    </circle>
                  </g>
                )
              )}
            </g>
          );
        })}
        {placed.map((label, i) => (
          <text key={`v-${i}`} className="cb-chart-label" x={label.x} y={label.y} textAnchor="middle" fontSize={fontSize} fontWeight={label.bold ? 700 : 400} fill={label.color}>
            {label.text}
          </text>
        ))}
        {chart.categories.map((label, i) => (
          <text key={i} x={cx(i)} y={height - bottom + 15} textAnchor="middle" fontSize={fontSize} fill="#1f2937">
            {label}
          </text>
        ))}
        {chart.groups?.map((label, i) =>
          label ? (
            <g key={`g-${i}`}>
              {i > 0 ? <line x1={cx(i) - slot / 2} x2={cx(i) - slot / 2} y1={height - bottom + 4} y2={height - 4} stroke="#9ca3af" strokeWidth={0.8} /> : null}
              <text x={cx(i) - slot / 2 + 4} y={height - 6} fontSize={fontSize} fontWeight={700} fill="#374151">
                {label}
              </text>
            </g>
          ) : null
        )}
      </svg>
      </div>
    </div>
  );
}

/** 가로 막대 — 항목 이름 · 막대 · 값. 0 을 가운데 두고 증가는 오른쪽, 감소는 왼쪽 */
function HorizontalBars({ chart }: { chart: HouseholdChart }) {
  const series = chart.series[0];
  if (!series) return null;
  const values = series.values.map((v) => v ?? 0);
  const reach = Math.max(...values.map(Math.abs), 1e-9);
  const hasNegative = values.some((v) => v < 0);
  return (
    <ul className="space-y-1.5">
      {chart.categories.map((label, i) => {
        const v = values[i];
        const share = (Math.abs(v) / reach) * (hasNegative ? 50 : 100);
        return (
          <li key={i} className="grid items-center gap-2 text-[14px]" style={{ gridTemplateColumns: "minmax(0, 0.9fr) minmax(0, 1.4fr) 58px" }}>
            <span className="truncate text-right" title={label}>
              {label}
            </span>
            <span className="relative block h-4 rounded-sm bg-[#f1f4f8]">
              {hasNegative ? <span className="absolute top-0 h-4 w-px bg-[#9ca3af]" style={{ left: "50%" }} /> : null}
              <span className="absolute top-0 h-4 rounded-sm" style={{ width: `${share}%`, left: hasNegative ? (v < 0 ? `${50 - share}%` : "50%") : 0, background: v < 0 ? "#5b9bd5" : "#ef6b6b" }} />
            </span>
            <span className="cb-bold tabular text-right" style={{ color: v < 0 ? DOWN : UP }}>
              {series.labels[i]}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

// ───────────── 원자료 ─────────────

const won = (value: number | null) => (value === null ? "–" : Math.abs(value) >= 1000 ? Math.round(value).toLocaleString("ko-KR") : String(value));
const pct = (value: number | null) => (value === null || !Number.isFinite(value) ? "–" : `${value > 0 ? "+" : value < 0 ? "-" : ""}${Math.abs(value * 100).toFixed(1)}%`);
const quarterLabel = (key: string) => `${key.slice(2, 4)}.${key.slice(5)}Q`;

function RawView({ raw, label }: { raw: HouseholdRaw; label: string }) {
  const [kind, setKind] = useState<"세대" | "소득">("세대");
  const [item, setItem] = useState(() => (raw.items.some((entry) => entry.name === "소비지출") ? "소비지출" : raw.items[0]?.name ?? ""));
  const [column, setColumn] = useState(1);
  const groups = useMemo(() => raw.groups.filter((group) => group.kind === "전체" || group.kind === kind).map((group) => group.name), [raw.groups, kind]);
  const itemIndex = raw.items.findIndex((entry) => entry.name === item);
  const categories = useMemo(() => [...new Set(raw.items.map((entry) => entry.cat))], [raw.items]);
  const recent = raw.quarters.slice(-8);
  const offset = raw.quarters.length - recent.length;
  const levelOf = (group: string, q: number) => raw.values[group]?.[itemIndex]?.[q] ?? null;
  const yoyOf = (group: string, q: number) => {
    const now = levelOf(group, q);
    const base = q >= 4 ? levelOf(group, q - 4) : null;
    return now === null || base === null || base === 0 ? null : now / base - 1;
  };
  // 분기별 전년比 차트 — 전년 값이 있는 분기부터
  const chart: HouseholdChart = {
    title: "",
    caption: "",
    horizontal: false,
    categories: raw.quarters.slice(4).map(quarterLabel),
    series: groups.map((group, index) => {
      const values = raw.quarters.slice(4).map((_, i) => yoyOf(group, i + 4));
      return { name: group, kind: "line" as const, color: index === 0 ? MAIN_LINE : PALETTE[(index - 1) % PALETTE.length], values, labels: values.map(pct) };
    }),
  };
  const sigCell = (group: string, name: string, col: number) => raw.sig.rows[group]?.[name]?.[col] ?? null;

  return (
    <div className="mt-6 space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <nav className="flex items-center gap-1 rounded-lg bg-[#eef2f7] p-1" aria-label="집단 구분">
          {(["세대", "소득"] as const).map((id) => (
            <button key={id} type="button" aria-pressed={kind === id} onClick={() => setKind(id)} className={["rounded-md px-4 py-1 text-[15px]", kind === id ? "bg-white font-bold text-ink shadow-[0_1px_2px_rgba(0,0,0,0.1)]" : "text-ink-2 hover:text-ink"].join(" ")}>
              {id === "세대" ? "세대별(가구주 연령)" : "소득별(5분위)"}
            </button>
          ))}
        </nav>
        <label className="flex items-center gap-2 text-[15px]">
          <span className="cb-bold" style={{ color: "var(--cb-accent-deep)" }}>
            품목
          </span>
          <select value={item} onChange={(event) => setItem(event.target.value)} className="rounded-md border border-[#7f96b0] bg-white px-2 py-1.5 text-[15px]">
            {categories.map((cat) => (
              <optgroup key={cat} label={cat}>
                {raw.items
                  .filter((entry) => entry.cat === cat)
                  .map((entry) => (
                    <option key={entry.name} value={entry.name}>
                      {`${"  ".repeat(Math.max(entry.level - 1, 0))}${entry.name}`}
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
        </label>
      </div>

      {/* ① 최근 분기의 증감률 */}
      <div className="cb-block" style={{ padding: 0 }}>
        <p className="cb-block-title" style={{ margin: 0, display: "block" }}>
          {item} : {label} 증감률
        </p>
        <div className="overflow-x-auto px-4 py-3">
          {raw.sig.rows["전체"]?.[item] ? (
            <table className="w-full border-collapse text-[16px]">
              <thead>
                <tr className="bg-[#eef5fc]">
                  <th className="cb-bold border border-[#c9d6e5] px-2 py-1.5 text-left text-[14px]">집단</th>
                  {raw.sig.columns.map((name) => (
                    <th key={name} className="cb-bold border border-[#c9d6e5] px-2 py-1.5 text-center text-[14px] leading-tight">
                      {name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {groups.map((group) => (
                  <tr key={group}>
                    <td className="cb-bold border border-[#dbe3ee] px-2 py-1.5">{group}</td>
                    {raw.sig.columns.map((name, col) => {
                      const cell = sigCell(group, item, col);
                      const value = cell?.[0] ?? null;
                      const amount = col === 0;
                      const points = /%p/.test(name);
                      return (
                        <td key={name} className="tabular border border-[#dbe3ee] px-2 py-1.5 text-right" style={!amount && value !== null && value !== 0 ? { color: value > 0 ? UP : DOWN } : undefined}>
                          {amount ? won(value) : points ? (value === null ? "–" : `${value > 0 ? "+" : value < 0 ? "-" : ""}${Math.abs(value * 100).toFixed(1)}%p`) : pct(value)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="text-[14px] text-muted">이 품목은 증감률 표가 없습니다(공표 분류·가구 특성 항목). 아래 분기별 표를 참고하세요.</p>
          )}
        </div>
      </div>

      {/* ② 분기별 전년동분기比 */}
      <figure className="cb-block" style={{ padding: "14px 16px 12px" }}>
        <p className="cb-bold text-[17px]">{item} : 분기별 전년동분기比</p>
        <p className="mt-1 text-[14px] text-ink-2">가구당 월평균 금액의 전년 같은 분기 대비 증감률(「집계DB」에서 계산). 진한 파랑 선이 전체 가구.</p>
        <div className="mt-2">
          <div style={{ maxWidth: 980 }}>
            <ColumnChart chart={chart} cols={1} />
          </div>
        </div>
      </figure>

      {/* ③ 최근 8개 분기 금액 */}
      <div className="cb-block" style={{ padding: 0 }}>
        <p className="cb-block-title" style={{ margin: 0, display: "block" }}>
          {item} : 분기별 가구당 월평균(원)과 전년동분기比
        </p>
        <div className="overflow-x-auto px-4 py-3">
          <table className="w-full border-collapse text-[16px]">
            <thead>
              <tr className="bg-[#eef5fc]">
                <th className="cb-bold border border-[#c9d6e5] px-2 py-1.5 text-left text-[14px]">분기</th>
                {groups.map((group) => (
                  <th key={group} className="cb-bold border border-[#c9d6e5] px-2 py-1.5 text-center text-[14px]">
                    {group}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {recent.map((quarter, i) => (
                <tr key={quarter}>
                  <td className="cb-bold border border-[#dbe3ee] px-2 py-1.5">{quarterLabel(quarter)}</td>
                  {groups.map((group) => {
                    const yoy = yoyOf(group, offset + i);
                    return (
                      <td key={group} className="tabular border border-[#dbe3ee] px-2 py-1 text-right leading-tight">
                        {won(levelOf(group, offset + i))}
                        <span className="block text-[13px]" style={{ color: yoy === null || yoy === 0 ? "#4b5563" : yoy > 0 ? UP : DOWN }}>
                          {pct(yoy)}
                        </span>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* ④ 전체 품목 */}
      <div className="cb-block" style={{ padding: 0 }}>
        <p className="cb-block-title" style={{ margin: 0 }}>
          <span>전체 품목 : {label}</span>
          <select value={column} onChange={(event) => setColumn(Number(event.target.value))} className="rounded-md border border-[#7f96b0] bg-white px-2 py-1 text-[14px] font-normal text-ink">
            {raw.sig.columns.map((name, index) => (
              <option key={name} value={index}>
                {name}
              </option>
            ))}
          </select>
        </p>
        <div className="overflow-x-auto px-4 py-3">
          <table className="w-full border-collapse text-[14.5px]">
            <thead>
              <tr className="bg-[#eef5fc]">
                <th className="cb-bold border border-[#c9d6e5] px-2 py-1.5 text-left text-[14px]">분류</th>
                <th className="cb-bold border border-[#c9d6e5] px-2 py-1.5 text-left text-[14px]">품목</th>
                {groups.map((group) => (
                  <th key={group} className="cb-bold border border-[#c9d6e5] px-2 py-1.5 text-center text-[14px]">
                    {group}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {raw.items
                .filter((entry) => raw.sig.rows["전체"]?.[entry.name])
                .map((entry, index, list) => (
                  <tr key={entry.name} className={entry.name === item ? "bg-[#fff7e0]" : undefined}>
                    <td className="cb-bold border border-[#dbe3ee] px-2 py-1">{index === 0 || list[index - 1].cat !== entry.cat ? entry.cat : ""}</td>
                    <td className="border border-[#dbe3ee] px-2 py-1" style={{ paddingLeft: 8 + Math.max(entry.level - 1, 0) * 12 }}>
                      <button type="button" className="text-left hover:underline" onClick={() => setItem(entry.name)}>
                        {entry.name}
                      </button>
                    </td>
                    {groups.map((group) => {
                      const cell = sigCell(group, entry.name, column);
                      const value = cell?.[0] ?? null;
                      const amount = column === 0;
                      return (
                        <td key={group} className="tabular border border-[#dbe3ee] px-2 py-1 text-right" style={!amount && value !== null && value !== 0 ? { color: value > 0 ? UP : DOWN } : undefined}>
                          {amount ? won(value) : /%p/.test(raw.sig.columns[column]) ? (value === null ? "–" : `${value > 0 ? "+" : value < 0 ? "-" : ""}${Math.abs(value * 100).toFixed(1)}%p`) : pct(value)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
            </tbody>
          </table>
          <p className="mt-2 text-[13px] text-muted">품목 이름을 누르면 위의 표와 그래프가 그 품목으로 바뀐다.</p>
        </div>
      </div>
    </div>
  );
}
