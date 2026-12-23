"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import { StatusNotice } from "@/components/StatusNotice";
import type {
  BriefBlock,
  BriefChart,
  BriefInsight,
  BriefKpi,
  BriefOtherRow,
  BriefSection,
  BriefTone,
  BriefView,
  ConsumptionBrief as BriefData,
  WeeklyReport,
} from "@/lib/consumption-brief-types";
import { formatShortDate } from "@/lib/format";
import { useNarrow } from "@/lib/useNarrow";

/*
 * "4. 국내 소비동향"의 브리핑 화면 — 서버가 만든 해석(lib/consumption-brief.ts)을 그린다. 주간 · 월간 · 분기 세 벌.
 *
 * 생김새는 "3. 주간 모니터링" 보고서와 한 식구로 맞췄다(사용자 지시, 2026-11-30: 참고한 실적 브리핑 화면과 너무 닮지 않게,
 * 서체는 주간 모니터링의 것). 그래서
 *   서체 CJ ONLYONE · 글은 검정, 꼬리표([최근 흐름])만 보고서의 파랑(#0000CC) · 수치는 증가 빨강/감소 파랑
 *   구간은 색 띠 없이 번호와 굵은 밑줄 · 요약은 "⇨" 한 줄 · 해석은 색 상자가 아니라 "·" 개조식 줄
 *   차트는 왼쪽, 글은 오른쪽 · 막대는 연회색, 최근 값만 청록 · 견주는 선은 파랑/주황
 * 차트는 값이 몇 개 안 돼 SVG 로 직접 그린다(값 라벨을 막대 위에 적는다).
 */

type State =
  | { status: "loading"; data: BriefData | null }
  | { status: "ready"; data: BriefData }
  | { status: "error"; data: BriefData | null; error: string };

/** 탭을 오가도 다시 받지 않게 모듈에 들고 있는다 (서버도 6시간 캐시) */
let cached: BriefData | null = null;

function useBrief() {
  const [state, setState] = useState<State>(
    cached
      ? { status: "ready", data: cached }
      : { status: "loading", data: null },
  );

  const load = useCallback(async (force: boolean, signal?: AbortSignal) => {
    setState((previous) => ({ status: "loading", data: previous.data }));
    try {
      const res = await fetch(
        force ? "/api/consumption/brief?refresh=1" : "/api/consumption/brief",
        { cache: "no-store", signal },
      );
      const body = (await res.json().catch(() => null)) as
        BriefData | { error?: string } | null;
      if (!res.ok || !body || !("fetchedAt" in body)) {
        throw new Error(
          body && "error" in body && body.error
            ? body.error
            : `서버 응답 오류 (HTTP ${res.status})`,
        );
      }
      cached = body;
      setState({ status: "ready", data: body });
    } catch (cause) {
      if (signal?.aborted) return;
      setState((previous) => ({
        status: "error",
        data: previous.data,
        error:
          cause instanceof Error
            ? cause.message
            : "브리핑을 불러오지 못했습니다.",
      }));
    }
  }, []);

  useEffect(() => {
    if (cached) return;
    const controller = new AbortController();
    void load(false, controller.signal);
    return () => controller.abort();
  }, [load]);

  return { state, reload: () => void load(true) };
}

/** 보고서의 강조 파랑 — "3. 주간 모니터링"의 [주간이슈] 라벨과 같은 색 */
/* 글은 짙은 남회색, 꼬리표는 짙은 청록 — 검정 일색이 우울해 보인다는 지적(사용자, 2026-11-30)으로 밝혔다 */
const INK = "#111827";
const ACCENT = "#006ecd";
/* 막대는 밝게 — 어둡다는 지적(사용자, 2026-11-30)에 따라 연회색 막대에 최근 값만 청록으로 */
/* 회색 막대와 짙은 파랑이 어둡다는 지적(사용자, 2026-12-01)에 따라 막대는 옅은 하늘색, 최근 값 막대는 밝은 파랑으로 */
const BAR = "#cfe4f9";
/** 최근 값 막대 — 선·글씨의 파랑(BAR_LAST)보다 한 단계 밝게 */
const BAR_NOW = "#2f97f2";
const AXIS = "#9ca3af";
const LINE_COLORS = ["#ff8a00", "#ef151e", "#6b7280"];
/**
 * 카드 실적은 모든 차트에서 파랑 하나로 통일한다 (사용자 지시, 2026-12-01) — 막대면 옅은 파랑(최근 값은 밝은 파랑), 선이면 진한 파랑.
 * 카드가 아닌 막대는 청록, 카드가 아닌 선은 주황 · 빨강 · 회색 순서. 그래서 파랑이 보이면 언제나 카드다.
 */
const CARD_LINE = "#006ecd";
const CARD_LIGHT = "#7db9ee";
/* 월간·분기 브리핑의 주인공 — 소매판매·서비스업생산의 경상 지수 선. 주황보다 진한 파랑으로 (사용자 지시, 2026-12-01) */
const OFFICIAL_MAIN = "#0000FF";
const OTHER_BAR = "#bfe5dc";
const OTHER_BAR_NOW = "#22a38f";
const isCardLabel = (label: string) => /^카드 이용금액|\(카드\)/.test(label);
/** 주인공이 아닌 선 — 주간 브리핑에서 카드 지표와 견주는 지표 */
const MUTED_LINE = "#8a94a3";
/** 주인공 막대 — 연회색 대신 옅은 파랑(최근 값은 그대로 진한 파랑) */
const MAIN_BAR = "#a9d3f7";

const TONE_COLOR: Record<BriefTone, string> = {
  up: "var(--up)",
  down: "var(--down)",
  flat: INK,
};
const valueColor = (value: number | null) =>
  value === null || value === 0
    ? "var(--ink-2)"
    : value > 0
      ? "var(--up)"
      : "var(--down)";
const signed = (value: number | null) =>
  value === null
    ? "—"
    : // 감소는 세모(△) — 문장의 표기(lib/consumption-brief.ts 의 fmt)와 같다
      `${value > 0 ? "+" : value < 0 ? "△" : ""}${Math.abs(value).toFixed(1)}`;

export type BriefMode = "weekly" | "monthly" | "quarterly";
const MODE_LABEL: Record<BriefMode, string> = {
  weekly: "주간",
  monthly: "월간",
  quarterly: "분기",
};

/**
 * raw · onRaw · rawContent — 종이 안의 "브리핑 | 원자료" 전환 (사용자 지시, 2026-12-01: 가계동향조사의 "요약 | 원자료"와 같은 형태로).
 * 원자료 화면(표·그래프)은 ConsumptionPanel 이 만들어 rawContent 로 넘긴다. 원자료를 볼 때는 바로가기와 브리핑 본문을 빼고 그 자리에 놓는다.
 */
/**
 * "워드 파일로 내려받기 (보고서 1장)" — 화면이 이미 받아 둔 그 주의 보고서 자료를 서버에 보내 양식에 끼워 넣은 파일만 돌려받는다.
 * 서버가 자료를 다시 모으지 않으므로 배포 서버의 시간 제한에 걸리지 않는다(2026-12-23: 주소로 바로 받는 방식은 배포 사이트에서 실패).
 * 실패하면 서버가 알려 준 이유를 그대로 보여 준다.
 */
function WordDownload({ report, week }: { report: WeeklyReport | null; week: string | null }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const download = async () => {
    setBusy(true);
    setError(null);
    try {
      const response = report
        ? await fetch("/api/consumption/docx", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ report }) })
        : await fetch(`/api/consumption/docx${week ? `?week=${week}` : ""}`);
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new Error(body?.error ?? `서버 응답 ${response.status}`);
      }
      const blob = await response.blob();
      const now = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(2, 10).replaceAll("-", "");
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = `[미경연] 소비동향 모니터링 ${now}.docx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "알 수 없는 오류");
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button type="button" onClick={download} disabled={busy} className="cb-print" title="주간 소비동향 보고서 1장을 워드 파일로 내려받습니다(요약 · 그래프 8개)">
        <span aria-hidden>⬇</span> {busy ? "워드 파일 만드는 중…" : "워드 파일로 내려받기 (보고서 1장)"}
      </button>
      {error ? (
        <span role="alert" className="text-[14px] font-bold text-[#c00000]">
          내려받기 실패 : {error}
        </span>
      ) : null}
    </>
  );
}

export function ConsumptionBrief({ mode, raw = false, onRaw, rawContent }: { mode: BriefMode; raw?: boolean; onRaw?: (raw: boolean) => void; rawContent?: ReactNode }) {
  const { state, reload } = useBrief();
  const toggle = onRaw ? (
    <nav className="cb-view-toggle flex items-center gap-1 rounded-lg bg-[#eef2f7] p-1" role="tablist" aria-label="보기">
      {(
        [
          [false, "브리핑"],
          [true, "원자료"],
        ] as const
      ).map(([value, label]) => (
        <button
          key={label}
          type="button"
          role="tab"
          aria-selected={raw === value}
          onClick={() => onRaw(value)}
          className={["rounded-md px-4 py-1 text-[15px] transition-colors", raw === value ? "bg-white font-bold text-ink shadow-[0_1px_2px_rgba(0,0,0,0.1)]" : "text-ink-2 hover:text-ink"].join(" ")}
        >
          {label}
        </button>
      ))}
    </nav>
  ) : null;
  // 달·분기 버튼으로 고른 기간 — 고르지 않았으면 가장 최근 기간
  const [picked, setPicked] = useState<Partial<Record<BriefMode, string>>>({});

  // 브리핑을 아직 못 받았어도 원자료는 볼 수 있게 — 종이 없이 전환 버튼과 원자료만
  if (!state.data && raw) {
    return (
      <div className="cb space-y-4">
        {toggle}
        {rawContent}
      </div>
    );
  }
  if (!state.data) {
    if (state.status === "error") {
      return (
        <div className="cb flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-card px-5 py-6">
          <p className="text-[15px]">
            소비동향 브리핑을 불러오지 못했습니다 : {state.error}
          </p>
          <button
            type="button"
            onClick={reload}
            className="rounded-md border border-line bg-card px-3 py-1 text-[14px] hover:bg-[#f1f1f1]"
          >
            다시 시도
          </button>
        </div>
      );
    }
    return (
      <div
        className="cb rounded-2xl border border-line bg-card px-5 py-6"
        aria-busy
      >
        <p className="text-[15px]">
          소매판매·서비스업생산·카드 이용금액·민간소비 자료를 모아 최근 동향을
          정리하는 중입니다…
        </p>
        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
          {Array.from({ length: 3 }, (_, i) => (
            <div
              key={i}
              className="h-[150px] animate-pulse rounded-xl bg-[#ececec]"
            />
          ))}
        </div>
        <p className="mt-3 text-[14px] text-muted">
          처음에는 20초쯤 걸립니다. 받은 뒤에는 6시간 동안 바로 열립니다.
        </p>
      </div>
    );
  }

  const data = state.data;
  const periodViews =
    mode === "monthly"
      ? (data.monthlyViews ?? [])
      : mode === "quarterly"
        ? (data.quarterlyViews ?? [])
        : (data.weeklyViews ?? []);
  const pickedView = periodViews.find((item) => item.key === picked[mode]);
  const view = pickedView?.view ?? data[mode];
  const activeKey = pickedView?.key ?? periodViews.at(-1)?.key ?? null;
  const failed = data.status.filter((entry) => !entry.ok);

  return (
    <div className="cb space-y-4">
      {state.status === "error" ? (
        <p className="rounded-xl border border-line bg-[#fff8e6] px-4 py-2 text-[14px]">
          새로 받지 못했습니다 : {state.error}
        </p>
      ) : null}
      {data.stale ? (
        <p className="rounded-xl border border-line bg-[#fff8e6] px-4 py-2 text-[14px]">
          {data.stale}
        </p>
      ) : null}
      {failed.length ? <StatusNotice status={failed} /> : null}

      {view ? (
        <div className={raw ? undefined : "cb-layout"}>
          {raw ? null : <SideNav view={view} />}
          <article className="cb-sheet min-w-0">
            <header className="cb-hero cb-anchor" id="cb-top">
              <div className="min-w-0">
                <p className="cb-kicker">
                  국내 소비동향 · {MODE_LABEL[mode]} {raw ? "원자료" : "브리핑"}
                </p>
                <h2 className="cb-hero-title">
                  <Parens text={view.periodLabel} />
                </h2>
                <p className="cb-hero-basis">{view.basis}</p>
              </div>
              <div className="cb-hero-meta">
                {/* 인쇄본 첫 쪽 오른쪽 위에만 보인다 — 화면에서는 대시보드 머리에 이미 있어 숨긴다(globals.css 의 .cb-org) (사용자 지시, 2026-12-01) */}
                <span className="cb-org">CJ미래경영연구원</span>
                <span className="cb-chip tabular">
                  {formatShortDate(data.fetchedAt.slice(0, 10))} 조회
                </span>
                <button
                  type="button"
                  onClick={reload}
                  disabled={state.status === "loading"}
                  className="cb-refresh"
                >
                  <span aria-hidden>↻</span>{" "}
                  {state.status === "loading" ? "받는 중…" : "새로 받기"}
                </button>
                {/* A3 한 장 폭에 맞춰 인쇄 — 쪽 나눔은 globals.css 의 @media print */}
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="cb-print"
                  title="A3 용지에 맞춰 인쇄합니다(인쇄 창에서 용지 A3 선택)"
                >
                  <span aria-hidden>⎙</span> 인쇄
                </button>
                {/* 주간 보고서 한 장(워드) — 주간 모니터링 탭의 "워드 파일로 내려받기"와 같은 방식. 양식은 documents/consumption-report-template.docx */}
                {mode === "weekly" ? <WordDownload report={(activeKey ? data.reports?.[activeKey] : null) ?? data.report ?? null} week={activeKey} /> : null}
              </div>
            </header>

            <div className="cb-picker-row mt-3 flex flex-wrap items-center gap-3">
              {!raw && periodViews.length > 1 && activeKey ? (
                <PeriodPicker
                  label={mode === "monthly" ? "월 선택" : mode === "quarterly" ? "분기 선택" : "주 선택"}
                  items={periodViews}
                  activeKey={activeKey}
                  onPick={(key) =>
                    setPicked((previous) => ({ ...previous, [mode]: key }))
                  }
                />
              ) : null}
              {toggle}
            </div>

            {raw ? <div className="cb-raw mt-5">{rawContent}</div> : null}
            {raw ? null : (
              <>
            <ReferenceBox view={view} />
            <KeyMessage view={view} />
            <KpiStrip kpis={view.kpis} />
            {view.sections.map((section, index) => (
              <SectionBlock
                key={section.id}
                section={section}
                number={index + 1}
                extra={section.id === "total" ? <MonthlyGallery view={view} /> : undefined}
              />
            ))}
            <OthersTable rows={view.others} number={view.sections.length + 1} />
            <ul className="mt-5 space-y-1 border-t border-line pt-3 text-[14px] leading-relaxed text-ink-2">
              {view.notes.map((note, index) => (
                <li key={index}>※ {note}</li>
              ))}
            </ul>
            {view.references?.length ? (
              <div className="mt-3 text-[14px] leading-relaxed text-ink-2">
                <p className="cb-bold">참고 자료([배경] 출처)</p>
                <ul className="mt-1 space-y-0.5">
                  {view.references.map((ref) => (
                    <li key={ref.url}>
                      ·{" "}
                      <a href={ref.url} target="_blank" rel="noreferrer" className="underline underline-offset-2">
                        {ref.title}
                      </a>{" "}
                      ({ref.publisher}
                      {ref.date ? `, ${ref.date}` : ""})
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
              </>
            )}
          </article>
        </div>
      ) : (
        <p className="rounded-2xl border border-dashed border-line bg-card px-5 py-10 text-center text-[15px] text-muted">
          {MODE_LABEL[mode]} 브리핑을 만들 자료가 부족합니다.
        </p>
      )}
    </div>
  );
}

/** 달·분기 고르기 — 버튼을 누르면 아래로 목록이 펼쳐지고, 고르면 닫힌다 (사용자 지시, 2026-11-30) */
function PeriodPicker({
  label,
  items,
  activeKey,
  onPick,
}: {
  label: string;
  items: Array<{ key: string; label: string; view: BriefView }>;
  activeKey: string;
  onPick: (key: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement | null>(null);
  // 바깥을 누르거나 Esc 를 누르면 닫는다
  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(event.target as Node))
        setOpen(false);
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
  const active = items.find((item) => item.key === activeKey);
  const latestKey = items.at(-1)?.key;
  return (
    <div className="cb-picker" ref={boxRef}>
      <button
        type="button"
        className="cb-picker-button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="cb-picker-caption">{label}</span>
        <span className="cb-bold">
          {active?.view.periodLabel ?? active?.label}
        </span>
        <span aria-hidden className="cb-picker-caret">
          {open ? "▴" : "▾"}
        </span>
      </button>
      {open ? (
        <ul className="cb-picker-list" role="listbox" aria-label={label}>
          {[...items].reverse().map((item) => (
            <li
              key={item.key}
              role="option"
              aria-selected={item.key === activeKey}
            >
              <button
                type="button"
                className={
                  item.key === activeKey
                    ? "cb-picker-item cb-picker-item-on"
                    : "cb-picker-item"
                }
                onClick={() => {
                  onPick(item.key);
                  setOpen(false);
                }}
              >
                {item.view.periodLabel}
                {item.key === latestKey ? (
                  <span className="cb-picker-tag">최근</span>
                ) : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/**
 * 문장 속 괄호 부분은 글자를 2pt 작게 (사용자 지시, 2026-12-01) — "소매판매 +3.0%(증가폭 확대)" 의 "(증가폭 확대)".
 * 괄호가 겹친 경우는 바깥 괄호째 한 덩어리로 줄인다.
 */
function Parens({ text }: { text: string }) {
  const parts: Array<{ text: string; paren: boolean }> = [];
  let depth = 0;
  let buffer = "";
  for (const ch of text) {
    if (ch === "(") {
      if (depth === 0 && buffer) {
        parts.push({ text: buffer, paren: false });
        buffer = "";
      }
      depth += 1;
      buffer += ch;
    } else if (ch === ")" && depth > 0) {
      buffer += ch;
      depth -= 1;
      if (depth === 0) {
        parts.push({ text: buffer, paren: true });
        buffer = "";
      }
    } else buffer += ch;
  }
  if (buffer) parts.push({ text: buffer, paren: false });
  return (
    <>
      {parts.map((part, index) =>
        part.paren ? (
          <span key={index} className="cb-paren">
            <Numbers text={part.text} />
          </span>
        ) : (
          <Numbers key={index} text={part.text} />
        ),
      )}
    </>
  );
}

/** 부호가 붙은 증감 수치("+3.0%" · "−0.6%" · "+2.4%p")를 굵게, 증가는 빨강·감소는 파랑으로 */
const SIGNED = /([+△−-]\d[\d,]*(?:\.\d+)?%p?)/;
function Numbers({ text }: { text: string }) {
  return (
    <>
      {text.split(SIGNED).map((piece, index) =>
        index % 2 ? (
          <span
            key={index}
            className={
              piece.startsWith("+") ? "cb-num cb-num-up" : "cb-num cb-num-down"
            }
          >
            {piece}
          </span>
        ) : (
          <span key={index}>{piece}</span>
        ),
      )}
    </>
  );
}

const sectionAnchor = (id: string) => `cb-sec-${id}`;
const blockAnchor = (sectionId: string, index: number) =>
  `cb-blk-${sectionId}-${index}`;
/** "식품 — 내식 · 외식" → "식품", "내식 — 음식료품 소매판매" → "내식" */
const shortTitle = (title: string) =>
  title
    .split(/ [—:] /)[0]
    .replace(/\s*\([^)]*\)\s*$/, "")
    .trim();

function jumpTo(id: string) {
  document
    .getElementById(id)
    ?.scrollIntoView({ behavior: "smooth", block: "start" });
}

/** 왼쪽 바로가기 — 품목(구간)별(세부 목록은 두지 않는다 — 사용자 지시, 2026-11-30). 넓은 화면에서는 왼쪽에 붙어 따라오고, 좁으면 위에 가로로 놓인다 */
function SideNav({ view }: { view: BriefView }) {
  return (
    <nav className="cb-nav" aria-label="품목별 바로가기">
      <p className="cb-nav-title">바로가기</p>
      <ul className="cb-nav-list">
        <li>
          <button
            type="button"
            className="cb-nav-item"
            onClick={() => jumpTo("cb-top")}
          >
            주요 특징
          </button>
        </li>
        {view.sections.map((section, index) => (
          <li key={section.id}>
            <button
              type="button"
              className="cb-nav-item"
              onClick={() => jumpTo(sectionAnchor(section.id))}
            >
              <span className="cb-nav-no">
                {String(index + 1).padStart(2, "0")}
              </span>
              {shortTitle(section.title)}
            </button>
          </li>
        ))}
        {view.others.length ? (
          <li>
            <button
              type="button"
              className="cb-nav-item"
              onClick={() => jumpTo(sectionAnchor("others"))}
            >
              <span className="cb-nav-no">
                {String(view.sections.length + 1).padStart(2, "0")}
              </span>
              그 밖의 품목
            </button>
          </li>
        ) : null}
      </ul>
    </nav>
  );
}

/**
 * 제목 바로 아래 — 자료 출처 (사용자 지시, 2026-12-01).
 * 블록마다 "자료: …"를 되풀이해 지저분하다는 지적에 따라 출처는 여기 한 번만 적고 본문에서는 뺐다.
 * 처음에는 용어정리도 함께 두었으나 필요 없다고 해 뺐다(같은 날).
 */
function ReferenceBox({ view }: { view: BriefView }) {
  const sources = view.sources ?? [];
  // 휴대폰에서는 접어 둔다 — 펼치면 본문이 너무 아래로 밀린다. PC 화면과 인쇄에서는 늘 펼쳐져 있다(접는 줄은 숨긴다)
  const narrow = useNarrow();
  if (!sources.length) return null;
  return (
    <details className="cb-ref" open={!narrow}>
      <summary className="cb-ref-summary">자료 출처</summary>
      <div className="cb-ref-row">
        <p className="cb-ref-label">자료 출처</p>
        <ul className="cb-ref-sources">
          {sources.map((source) => (
            <li key={source}>{source}</li>
          ))}
        </ul>
      </div>
    </details>
  );
}

/**
 * 품목별 월간환산 그래프 모음 — 주간 브리핑의 "전체" 구간 아래 (사용자 지시, 2026-12-01).
 * 인쇄 첫 쪽의 빈자리를 채워, 첫 쪽만 뽑아도 품목별 흐름까지 파악되게 한다. 아래 품목 구간의 "월간환산" 그래프와 같은 자료다.
 */
function MonthlyGallery({ view }: { view: BriefView }) {
  const items = view.sections
    .filter((section) => section.id !== "total" && section.id !== "context")
    .flatMap((section) =>
      section.blocks.flatMap((block) => {
        const chart = block.charts?.find((item) => item.title?.startsWith("월간환산"));
        return chart ? [{ title: shortTitle(block.title), chart }] : [];
      }),
    );
  if (items.length < 2) return null;
  const provisional = [...new Set(items.map((item) => item.chart.provisional).filter((text): text is string => Boolean(text)))];
  return (
    <div className="cb-block cb-gallery">
      <h4 className="cb-block-title">
        <span>품목별 월간환산</span>
      </h4>
      <div className="cb-gallery-grid">
        {items.map((item) => (
          <ComboChart key={item.title} chart={item.chart} gallery={item.title} />
        ))}
      </div>
      <p className="mt-1 text-[13px] text-muted">
        (%, YoY) ※ 공식 통계는 경상(명목)금액 기준 · 점선은 공식 통계 발표 전 카드로 먼저 본 달
        {provisional.map((text) => ` · ${text}`).join("")}
      </p>
    </div>
  );
}

/** 요약 상자 — 주간 모니터링의 요약 상자처럼 "- [꼬리표] 문장" */
function KeyMessage({ view }: { view: BriefView }) {
  return (
    <div className="cb-summary">
      <p className="cb-summary-label">주요 특징</p>
      <p className="cb-summary-headline">
        <Parens text={view.headline} />
      </p>
      {view.subHeadline ? (
        <p className="cb-summary-sub">
          <Parens text={view.subHeadline} />
        </p>
      ) : null}
      <ul className="cb-summary-list">
        {view.bullets.map((bullet, index) => (
          <li key={index} className="cb-summary-item">
            <span className="cb-tag">{bullet.tag}</span>
            <span className="cb-line">
              <Parens text={bullet.text} />
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** 지표 요약 — 한 줄짜리 띠. 칸마다 큰 숫자와 작은 막대 */
function KpiStrip({ kpis }: { kpis: BriefKpi[] }) {
  // 카드가 두 장 이하(주간)면 넓은 화면과 인쇄에서 카드 안에 빈자리가 많다 — 막대 그림을 넓게 그려 채운다 (사용자 지시, 2026-12-01).
  // 넓은 그림과 보통 그림을 둘 다 그려 두고 CSS(.cb-kpi-wide)가 고른다 — 인쇄할 때도 어김없이 바뀌게 화면 폭을 스크립트로 재지 않는다.
  const roomy = kpis.length <= 2;
  if (!kpis.length) return null;
  return (
    <div className="cb-kpis mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-flow-col xl:auto-cols-fr xl:grid-cols-none">
      {kpis.map((kpi) => (
        <div
          key={kpi.label}
          className="cb-kpi"
          title={`${kpi.definition} : ${kpi.source}`}
        >
          <div className="flex items-end gap-3">
            <div className="min-w-0 shrink-0">
              <p className="cb-bold text-[15px]">{kpi.label}</p>
              <p
                className="cb-bold tabular mt-1 text-[30px] leading-none"
                style={{
                  color:
                    TONE_COLOR[kpi.tone] === INK ? INK : TONE_COLOR[kpi.tone],
                }}
              >
                {kpi.value}
              </p>
              <p className="mt-1 text-[13px] text-ink-2">{kpi.caption}</p>
            </div>
            {/* 그림을 카드 폭만큼 그대로 키우면 그 안의 글자가 제목보다 커진다 — 넓은 그림은 좌표계도 넓혀(막대 사이가 벌어진다) 글자 크기를 지키고, 폭에 상한을 둔다 */}
            <div className={`ml-auto min-w-0 max-w-[250px] flex-1 ${roomy ? "cb-kpi-std" : ""}`}>
              <MiniBars periods={kpi.periods} values={kpi.values} />
            </div>
            {roomy ? (
              <div className="cb-kpi-wide ml-auto min-w-0 max-w-[480px] flex-1">
                <MiniBars periods={kpi.periods} values={kpi.values} wide />
              </div>
            ) : null}
          </div>
          {kpi.footnote ? (
            <p className="mt-2 border-t border-dotted border-[#cfdbe8] pt-1.5 text-[13px] leading-relaxed text-ink-2">
              {kpi.footnote}
            </p>
          ) : null}
        </div>
      ))}
    </div>
  );
}

function MiniBars({
  periods,
  values,
  wide = false,
}: {
  periods: string[];
  values: Array<number | null>;
  /** 넓은 자리 — 좌표계를 가로로 넓혀 막대와 간격을 키운다(글자 크기는 그대로) */
  wide?: boolean;
}) {
  const width = wide ? 360 : 200;
  const height = wide ? 100 : 94;
  // 위아래에 값 라벨 한 줄씩, 맨 아래에 기간 글자 한 줄 — 서로 겹치지 않게 자리를 따로 잡는다
  const top = 16;
  const labelRoom = 13;
  const axisRoom = 15;
  const plotBottom = height - axisRoom - labelRoom;
  const numbers = values.filter((v): v is number => v !== null);
  const max = Math.max(0, ...numbers);
  const min = Math.min(0, ...numbers);
  const span = max - min || 1;
  const y = (v: number) => top + ((max - v) / span) * (plotBottom - top);
  const slot = width / Math.max(values.length, 1);
  const barWidth = Math.min(wide ? 30 : 18, slot * 0.5);
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="w-full"
      role="img"
      aria-label="최근 추이"
    >
      <line
        x1={0}
        x2={width}
        y1={y(0)}
        y2={y(0)}
        stroke={AXIS}
        strokeWidth={0.7}
      />
      {values.map((value, index) => {
        if (value === null) return null;
        const x = slot * index + (slot - barWidth) / 2;
        const last = index === values.length - 1;
        const barTop = Math.min(y(value), y(0));
        const barHeight = Math.max(1.5, Math.abs(y(value) - y(0)));
        return (
          <g key={index}>
            <rect
              x={x}
              y={barTop}
              width={barWidth}
              height={barHeight}
              fill={last ? BAR_NOW : BAR}
            />
            <text
              x={x + barWidth / 2}
              y={value >= 0 ? barTop - 3 : barTop + barHeight + 11}
              textAnchor="middle"
              fontSize={12}
              fontWeight={last ? 700 : 400}
              fill={INK}
            >
              {signed(value)}
            </text>
            <text
              x={x + barWidth / 2}
              y={height - 2}
              textAnchor="middle"
              fontSize={11.5}
              fill="var(--ink-2)"
            >
              {periods[index]}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function SectionBlock({
  section,
  number,
  extra,
}: {
  section: BriefSection;
  number: number;
  /** 블록들 아래에 덧붙일 것 — "전체" 구간의 품목별 월간환산 모음 */
  extra?: ReactNode;
}) {
  // 좌우로 견주는 구간(주간의 내식 · 외식) — 블록이 꼭 둘일 때만. 한쪽 자료가 없으면 평소처럼 쌓는다
  const pair = section.layout === "pair" && section.blocks.length === 2;
  const pairDomains = pair ? sharedDomains(section.blocks) : undefined;
  return (
    <section className="cb-section cb-anchor mt-10" id={sectionAnchor(section.id)}>
      <h3 className="cb-heading">
        <span className={`cb-number cb-number-${(number - 1) % 3}`}>{String(number).padStart(2, "0")}</span>
        {section.title}
      </h3>
      <p className="cb-section-summary">
        <span aria-hidden>⇨</span> <Parens text={section.summary} />
      </p>
      {section.background?.length ? (
        <ul className="cb-background">
          {section.background.map((line, index) => (
            <li key={index} className="cb-insight">
              <span className="cb-tag cb-tag-sm">{index === 0 ? "배경" : ""}</span>
              <span>
                <Parens text={line} />
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {pair ? (
        // 두 블록을 좌우로 — 블록 안에서는 글 아래에 차트를 두고, 같은 자리의 차트끼리 세로축 범위를 맞춘다
        <div className="cb-blocks cb-pair mt-4">
          {section.blocks.map((block, index) => (
            <BlockRow
              key={block.title}
              block={block}
              anchor={blockAnchor(section.id, index)}
              stacked
              domains={pairDomains}
            />
          ))}
        </div>
      ) : (
        <div className="cb-blocks mt-4 space-y-4">
          {section.blocks.map((block, index) => (
            <BlockRow
              key={block.title}
              block={block}
              anchor={blockAnchor(section.id, index)}
            />
          ))}
          {extra}
        </div>
      )}
    </section>
  );
}

type Domain = [number, number];

/** 차트의 세로 범위 — 막대(주 지표)가 정하고, 선은 막대 범위의 2.5배까지만 넣는다(ComboChart 와 같은 셈법) */
function chartExtent(chart: BriefChart): Domain | null {
  const all = [...chart.bar.values, ...chart.lines.flatMap((line) => line.values)].filter((v): v is number => v !== null);
  if (!all.length) return null;
  const bars = chart.bar.values.filter((v): v is number => v !== null);
  const reach = Math.max(2, ...bars.map(Math.abs)) * 2.5;
  const clamped = all.map((v) => Math.max(-reach, Math.min(reach, v)));
  return [Math.min(0, ...clamped), Math.max(0, ...clamped)];
}

const chartsOf = (block: BriefBlock): BriefChart[] => (block.charts?.length ? block.charts : [block.chart]);

/** 좌우로 견주는 두 블록 — 같은 자리의 차트끼리 세로 범위를 합친다. 눈금이 다르면 막대 높이를 서로 견줄 수 없다 */
function sharedDomains(blocks: BriefBlock[]): Array<Domain | undefined> {
  const lists = blocks.map(chartsOf);
  const count = Math.min(...lists.map((list) => list.length));
  return Array.from({ length: count }, (_, index) => {
    const extents = lists.map((list) => chartExtent(list[index]));
    if (extents.some((extent) => extent === null)) return undefined;
    return [Math.min(...extents.map((extent) => extent![0])), Math.max(...extents.map((extent) => extent![1]))];
  });
}

/** 세부 블록 — 왼쪽에 수치와 개조식 해석, 오른쪽에 차트 (사용자 지시, 2026-11-30) */
function BlockRow({
  block,
  anchor,
  stacked = false,
  domains,
}: {
  block: BriefBlock;
  anchor: string;
  /** 좌우로 놓인 블록 — 폭이 절반이라 글 아래에 차트를 둔다 */
  stacked?: boolean;
  /** 차트 자리별 세로 범위 — 옆 블록과 맞춘 값 */
  domains?: Array<Domain | undefined>;
}) {
  // 차트가 둘이면 글 폭을 줄이고 차트 자리를 넓힌다 (사용자 지시, 2026-11-30)
  const paired = (block.charts?.length ?? 0) > 1;
  const narrow = useNarrow();
  const flow = block.insights.find((insight) => insight.tag === "최근 흐름");
  const insights = block.insights.filter((insight) => insight !== flow);
  return (
    <div
      id={anchor}
      className={`cb-anchor cb-block grid grid-cols-1 gap-x-6 gap-y-3 ${
        stacked
          ? "cb-block-stacked"
          : paired
            ? "cb-block-paired lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]"
            : "lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.95fr)]"
      }`}
    >
      {/* 최근 흐름은 본문이 아니라 블록 제목 옆에 적는다 (사용자 지시, 2026-12-01) */}
      <h4 className="cb-block-title">
        <span>{block.title}</span>
        {flow ? (
          <span className="cb-block-flow">
            <Parens text={flow.text} />
          </span>
        ) : null}
      </h4>
      <div className="cb-block-text">
        <dl className="cb-metrics flex flex-wrap gap-y-2 border-y border-line py-2">
          {block.metrics.map((metric, index) => (
            <div
              key={metric.label}
              className={`min-w-[140px] flex-1 px-3 ${index ? "border-l border-line" : "pl-0"}`}
            >
              <dt className="text-[14px] leading-tight text-ink-2">
                {metric.label}
              </dt>
              <dd
                className="cb-bold tabular text-[22px]"
                style={{ color: TONE_COLOR[metric.tone] }}
              >
                {metric.value}
                {metric.sub ? (
                  <span className="block text-[14px] font-normal leading-tight text-ink-2">
                    {metric.sub}
                  </span>
                ) : null}
              </dd>
            </div>
          ))}
        </dl>
        <ul className="mt-2 space-y-1">
          {insights.map((insight, index) => (
            <InsightLine key={index} insight={insight} lead={false} />
          ))}
        </ul>
      </div>
      <div>
        {block.charts && block.charts.length > 1 ? (
          // 차트 한 개 자리에 두 개 — 폭을 줄여 나란히. 휴대폰에서는 나란히 놓으면 글자를 읽을 수 없어 위아래로 쌓는다
          <div className={narrow ? "grid grid-cols-1 gap-5" : "grid grid-cols-2 gap-3"}>
            {block.charts.map((chart, index) => (
              <ComboChart key={chart.bar.label} chart={chart} compact={!narrow} domain={domains?.[index]} />
            ))}
          </div>
        ) : (
          <ComboChart chart={block.chart} domain={domains?.[0]} />
        )}
      </div>
    </div>
  );
}

/** 해석 한 줄 — 첫 줄(최근 흐름)은 굵게, "읽는 법" 같은 안내 줄은 작고 옅게 */
function InsightLine({
  insight,
  lead,
}: {
  insight: BriefInsight;
  lead: boolean;
}) {
  const aside = insight.tag === "읽는 법";
  return (
    <li
      className={
        aside
          ? "cb-insight cb-insight-aside"
          : lead
            ? "cb-insight cb-insight-lead"
            : "cb-insight"
      }
    >
      <span className="cb-tag cb-tag-sm">{insight.tag}</span>
      <span>
        <Parens text={insight.text} />
      </span>
    </li>
  );
}

/**
 * 막대(주 지표) + 선(견주는 지표). 값 라벨은 막대 위(음수는 아래), 선은 마지막 값만 오른쪽 여백에 적는다.
 * 글자가 겹치지 않게(사용자 지시, 2026-11-30): 그림 영역 아래에 음수 값 라벨 한 줄과 축 글자 한 줄의 자리를 따로 두고,
 * 선 끝 라벨은 오른쪽 여백에 모아 서로 11px 이상 떨어뜨리며, 막대 값 라벨이 촘촘하면 하나 걸러 적는다(최근 값은 늘 적는다).
 */

function ComboChart({
  chart,
  compact = false,
  domain,
  gallery,
}: {
  chart: BriefChart;
  compact?: boolean;
  /** 모음(품목별 월간환산)의 한 칸 — 값은 그 칸의 제목. 낮고 넓게 그리고, 제목과 범례를 한 줄에, 각주는 모음 아래에 한 번만 적는다 */
  gallery?: string;
  /** 세로 범위를 밖에서 정할 때 — 좌우로 견주는 차트끼리 눈금을 맞춘다 */
  domain?: Domain;
}) {
  // compact: 한 자리에 둘을 나란히 놓을 때 — 그림 폭이 절반이라 좌표계를 좁혀 글자가 작아지지 않게 하고, 라벨을 솎는다
  // narrow: 휴대폰 — 그림 폭이 330px 안팎이라 좌표계를 그만큼 좁힌다(축 글자·값 라벨은 아래에서 자리에 맞춰 알아서 솎인다)
  const narrow = useNarrow();
  const mini = gallery !== undefined;
  const width = mini ? 340 : compact ? 250 : narrow ? 340 : 460;
  const height = mini ? 110 : compact ? 192 : narrow ? 218 : 234;
  const padLeft = 4;
  const padRight = compact || mini ? 42 : 48;
  // 모음에서는 올해의 사건만 한 줄로 적는다 — 그림이 낮아 이름표 두 줄을 둘 자리가 없다
  const events = (chart.events ?? []).filter((event) => !mini || !event.past);
  // 사건 이름표가 있으면 위에 두 줄(엇갈려 적는다)의 자리를 더 둔다
  const top = mini ? 30 : events.length ? 50 : 26;
  const labelRoom = 14;
  const axisRoom = 19;
  const plotBottom = height - axisRoom - labelRoom;
  const all = [
    ...chart.bar.values,
    ...chart.lines.flatMap((line) => line.values),
  ].filter((v): v is number => v !== null);
  if (!all.length)
    return (
      <p className="text-[14px] text-muted">차트로 그릴 자료가 없습니다.</p>
    );
  // 세로 범위는 막대(주 지표)가 정한다 — 견주는 선(특히 명절이 끼면 크게 튀는 카드 업종 지표)이 막대를 납작하게 누르지 않게,
  // 선은 막대 범위의 2.5배까지만 범위에 넣고 그 밖의 값은 가장자리에 붙여 그린다(끝 값 라벨은 실제 값).
  const bars = chart.bar.values.filter((v): v is number => v !== null);
  const reach = Math.max(2, ...bars.map(Math.abs)) * 2.5;
  const clamp = (v: number) => Math.max(-reach, Math.min(reach, v));
  const max = domain ? domain[1] : Math.max(0, ...all.map(clamp));
  const min = domain ? domain[0] : Math.min(0, ...all.map(clamp));
  const span = max - min || 1;
  const y = (v: number) => top + ((max - clamp(v)) / span) * (plotBottom - top);
  const n = chart.periods.length;
  const slot = (width - padLeft - padRight) / Math.max(n, 1);
  const cx = (index: number) => padLeft + slot * index + slot / 2;
  const barWidth = Math.min(20, slot * (compact ? 0.66 : 0.58));
  const lastBar = chart.bar.values.reduce<number>(
    (acc, value, index) => (value === null ? acc : index),
    -1,
  );
  // 축 글자와 막대 값 라벨은 자리가 좁으면 건너뛰며 적는다 (글자 한 개에 필요한 폭으로 어림)
  const axisEvery = Math.max(1, Math.ceil(37 / slot));
  const valueEvery = compact || mini ? Infinity : Math.max(1, Math.ceil(33 / slot));

  // 선으로 그릴 계열 — allLines 면 주 지표도 선(파랑 실선)으로 그린다
  const allLines = chart.allLines === true;
  // highlight(주인공 계열)가 있으면 그 계열만 진한 색·굵은 선, 나머지 선은 회색 — 모두 선일 때는 주인공이 파랑
  const highlight = chart.highlight?.length ? new Set(chart.highlight) : null;
  const isMain = (label: string) => highlight?.has(label) ?? false;
  // 선 색 — 카드는 언제나 파랑. 카드가 아닌 선은 주황 · 빨강 · 회색 순서(주인공이 따로 있는 주간 차트에서는 회색)
  // (렌더 중에 만든 함수 안에서 바깥 변수를 바꾸면 린트(react-hooks/immutability)에 걸려, 차례로 도는 반복문으로 색을 나눠 준다)
  const lineInputs = [
    ...(allLines ? [{ label: chart.bar.label, values: chart.bar.values, dashed: false }] : []),
    ...chart.lines.map((line, index) => ({ label: line.label, values: line.values, dashed: !allLines && index > 0 && !isCardLabel(line.label) && highlight !== null })),
  ];
  const lineSeries: Array<{ label: string; values: Array<number | null>; color: string; dash: string | undefined; width: number }> = [];
  let otherIndex = 0;
  let mainTaken = false;
  for (const { label, values, dashed } of lineInputs) {
    const card = isCardLabel(label);
    const muted = highlight !== null && !isMain(label) && !card;
    const cardMuted = chart.cardMuted === true;
    const official = /\((경상|불변)/.test(label);
    // 차트의 첫 "(경상)" 선이 주인공(진한 파랑). 같은 차트의 다른 경상 선(견주는 품목)은 겹치지 않게 주황·빨강 차례로 받는다.
    // 공식 통계 선(경상·불변)은 카드가 있든 없든 같은 굵기로 그린다.
    const mainOfficial = !muted && !mainTaken && /\(경상/.test(label);
    if (mainOfficial) mainTaken = true;
    let color: string;
    if (card) color = cardMuted ? CARD_LIGHT : CARD_LINE;
    else if (muted) color = MUTED_LINE;
    else if (mainOfficial) color = OFFICIAL_MAIN;
    else {
      color = LINE_COLORS[otherIndex % LINE_COLORS.length];
      otherIndex += 1;
    }
    const width = card ? (cardMuted ? 1.6 : 2.2) : official && !muted ? 2.6 : isMain(label) ? 2.2 : 1.6;
    lineSeries.push({ label, values, color, dash: dashed ? "4 2" : undefined, width });
  }
  const cardBar = isCardLabel(chart.bar.label);
  const barColor = cardBar ? MAIN_BAR : OTHER_BAR;
  const barNowColor = cardBar ? BAR_NOW : OTHER_BAR_NOW;
  // allLines: 주 지표(공식 통계)가 끝난 달 뒤로 이어지는 선은 점선 — 공식 통계가 아직 없는 달임을 알린다
  const dashedFrom = allLines && lastBar >= 0 ? lastBar : Infinity;

  // 선 끝 라벨 — 오른쪽 여백에 모아 세로로 서로 떨어뜨린다
  const lineEnds = lineSeries
    .map((line, lineIndex) => {
      const index = line.values.reduce<number>(
        (acc, value, i) => (value === null ? acc : i),
        -1,
      );
      if (index < 0) return null;
      const value = line.values[index] as number;
      return { lineIndex, index, value, y: y(value) };
    })
    .filter(
      (
        item,
      ): item is {
        lineIndex: number;
        index: number;
        value: number;
        y: number;
      } => item !== null,
    )
    .sort((a, b) => a.y - b.y);
  const labelY: number[] = [];
  lineEnds.forEach((item, i) => {
    labelY[i] = Math.max(item.y + 3, i ? labelY[i - 1] + 13 : top - 6);
  });
  // 아래로 밀려 그림 밖으로 나가면 통째로 올린다
  const overflow = labelY.length
    ? labelY[labelY.length - 1] - (plotBottom + 8)
    : 0;
  if (overflow > 0)
    for (let i = 0; i < labelY.length; i += 1) labelY[i] -= overflow;

  return (
    <figure>
      {chart.title && !mini ? (
        <p className="cb-bold mb-1 text-[14.5px]" style={{ color: ACCENT }}>
          {chart.title}
        </p>
      ) : null}
      <figcaption className={`flex flex-wrap items-center justify-between gap-x-3 text-ink-2 ${mini ? "gap-y-0 text-[12.5px] leading-tight" : "gap-y-1 text-[14px]"}`}>
        <span className={`flex flex-wrap items-center gap-x-3 ${mini ? "gap-y-0" : "gap-y-1"}`}>
          {mini ? (
            <span className="cb-bold text-[15px]" style={{ color: ACCENT }}>
              {gallery}
            </span>
          ) : null}
          {allLines ? null : (
            <span className="inline-flex items-center gap-1">
              <span
                className="inline-block h-2.5 w-2.5"
                style={{ background: barNowColor }}
              />
              {chart.bar.label}
            </span>
          )}
          {lineSeries.map((line) => (
            <span key={line.label} className="inline-flex items-center gap-1">
              <span
                className="inline-block h-[3px] w-5"
                style={{ background: line.color }}
              />
              {line.label}
            </span>
          ))}
        </span>
        {compact || mini ? null : <span>({chart.unit})</span>}
      </figcaption>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="mt-1 w-full"
        role="img"
        aria-label={`${chart.bar.label} 추이`}
      >
        <line
          x1={padLeft}
          x2={width - padRight}
          y1={y(0)}
          y2={y(0)}
          stroke={AXIS}
          strokeWidth={0.8}
        />
        {chart.bar.values.map((value, index) => {
          if (value === null || allLines) return null;
          const barTop = Math.min(y(value), y(0));
          const barHeight = Math.max(1.5, Math.abs(y(value) - y(0)));
          return (
            <g key={index}>
              <rect
                x={cx(index) - barWidth / 2}
                y={barTop}
                width={barWidth}
                height={barHeight}
                fill={index === lastBar ? barNowColor : barColor}
              />
            </g>
          );
        })}
        {lineSeries.map((line) => {
          // 빈 값에서 선을 끊고, dashedFrom 뒤 구간은 점선으로 따로 그린다
          const segments: Array<{ points: string; tail: boolean }> = [];
          let current: string[] = [];
          let tail = false;
          const flush = () => {
            if (current.length > 1) segments.push({ points: current.join(" "), tail });
            current = [];
          };
          line.values.forEach((value, index) => {
            if (value === null) {
              flush();
              return;
            }
            const point = `${cx(index)},${y(value)}`;
            const nowTail = index > dashedFrom;
            if (nowTail !== tail) {
              // 실선에서 점선으로 넘어가는 자리 — 앞 점에서 이어 그린다
              const previous = current.at(-1);
              flush();
              tail = nowTail;
              if (previous) current.push(previous);
            }
            current.push(point);
          });
          flush();
          return (
            <g key={line.label}>
              {segments.map((segment, index) => (
                <polyline
                  key={index}
                  points={segment.points}
                  fill="none"
                  stroke={line.color}
                  strokeWidth={line.width}
                  strokeDasharray={segment.tail ? "3 3" : line.dash}
                />
              ))}
            </g>
          );
        })}
        {lineEnds.map((item, i) => {
          const color = lineSeries[item.lineIndex].color;
          const x = cx(item.index);
          const labelX = width - padRight + 5;
          return (
            <g key={item.lineIndex}>
              <circle cx={x} cy={item.y} r={2.4} fill={color} />
              <text
                x={labelX}
                y={labelY[i]}
                fontSize={12.5}
                fontWeight={700}
                fill={color}
              >
                {signed(item.value)}
              </text>
            </g>
          );
        })}
        {/* 사건 표시 — 그 기간에 세로 점선, 위에 이름. 이웃한 이름끼리 겹치지 않게 두 줄로 엇갈린다 */}
        {(() => {
          const byIndex = new Map<
            number,
            { labels: string[]; past: boolean }
          >();
          for (const event of events) {
            const slotEvents = byIndex.get(event.index) ?? {
              labels: [],
              past: true,
            };
            slotEvents.labels.push(event.label);
            if (!event.past) slotEvents.past = false;
            byIndex.set(event.index, slotEvents);
          }
          return [...byIndex.entries()]
            .sort(([a], [b]) => a - b)
            .map(([index, item], order) => {
              const x = cx(index);
              const color = item.past ? "#9ca3af" : "#c2410c";
              const text = item.labels.join(" · ");
              // 왼쪽·오른쪽 끝에서는 이름표가 그림 밖으로 나가지 않게 정렬을 바꾼다
              const anchor =
                x < 60 ? "start" : x > width - padRight - 60 ? "end" : "middle";
              return (
                <g key={`event-${index}`}>
                  <line
                    x1={x}
                    x2={x}
                    y1={top - 8}
                    y2={plotBottom}
                    stroke={color}
                    strokeWidth={0.9}
                    strokeDasharray="2 2"
                  />
                  <text
                    className="cb-chart-label"
                    x={
                      anchor === "start" ? x - 2 : anchor === "end" ? x + 2 : x
                    }
                    y={!mini && order % 2 ? 26 : 13}
                    textAnchor={anchor}
                    fontSize={compact ? 11.5 : 12}
                    fontWeight={item.past ? 400 : 700}
                    fill={color}
                  >
                    {compact && text.length > 8 ? `${text.slice(0, 7)}…` : text}
                  </text>
                </g>
              );
            });
        })()}
        {/* 막대 값 라벨은 선 위에 그린다 — 흰 테두리(.cb-chart-label)로 선과 겹쳐도 읽힌다 */}
        {chart.bar.values.map((value, index) => {
          if (value === null || allLines) return null;
          const labelled =
            index === lastBar ||
            (Number.isFinite(valueEvery) &&
              (lastBar - index) % valueEvery === 0);
          if (!labelled) return null;
          const barTop = Math.min(y(value), y(0));
          const barHeight = Math.max(1.5, Math.abs(y(value) - y(0)));
          return (
            <text
              key={`label-${index}`}
              className="cb-chart-label"
              x={cx(index)}
              y={value >= 0 ? barTop - 4 : barTop + barHeight + 12}
              textAnchor="middle"
              fontSize={12.5}
              fontWeight={index === lastBar ? 700 : 400}
              fill={INK}
            >
              {signed(value)}
            </text>
          );
        })}
        {chart.periods.map((label, index) =>
          (n - 1 - index) % axisEvery === 0 ? (
            <text
              key={index}
              // 맨 왼쪽 글자는 그림 밖으로 잘리지 않게 왼쪽 맞춤
              x={cx(index) < 18 ? 0 : cx(index)}
              y={height - 4}
              textAnchor={cx(index) < 18 ? "start" : "middle"}
              fontSize={12.5}
              fill="var(--ink-2)"
            >
              {label}
            </text>
          ) : null,
        )}
      </svg>
      {/* 나란히 놓인 차트는 단위와 각주를 한 줄에 — 인쇄 쪽수를 아끼려고 줄 수를 줄였다 (사용자 지시, 2026-12-01) */}
      {mini ? null : compact ? (
        <p className="text-[13px] text-muted">
          ({chart.unit}){chart.note ? ` ※ ${chart.note}` : ""}
        </p>
      ) : chart.note ? (
        <p className="text-[13px] text-muted">※ {chart.note}</p>
      ) : null}
      {chart.provisional && !mini ? (
        <p className="text-[13px] text-muted">※ {chart.provisional}</p>
      ) : null}
    </figure>
  );
}

function OthersTable({
  rows,
  number,
}: {
  rows: BriefOtherRow[];
  number: number;
}) {
  if (!rows.length) return null;
  return (
    <section className="cb-section cb-anchor mt-10" id={sectionAnchor("others")}>
      <h3 className="cb-heading">
        <span className={`cb-number cb-number-${(number - 1) % 3}`}>{String(number).padStart(2, "0")}</span>그
        밖의 품목 · 업종
      </h3>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full min-w-[720px] border-b-2 border-[#006ecd] text-[15px]">
          <thead>
            <tr className="bg-[#eef5fc] text-left text-[14px]">
              <th className="cb-bold px-3 py-1.5">구분</th>
              <th className="cb-bold px-2 py-1.5">품목 · 업종</th>
              <th className="cb-bold px-2 py-1.5 text-right">최근 (%)</th>
              <th className="cb-bold px-2 py-1.5 text-right">직전</th>
              <th className="cb-bold px-2 py-1.5 text-right">단기 평균</th>
              <th className="cb-bold px-2 py-1.5 text-right">장기 평균</th>
              <th className="cb-bold px-2 py-1.5">추이</th>
              <th className="cb-bold px-3 py-1.5">특징</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr
                key={`${row.group}-${row.label}`}
                className="border-b border-dotted border-[#cfdbe8] last:border-b-0"
              >
                <td className="cb-bold px-3 py-1.5">
                  {index === 0 || rows[index - 1].group !== row.group
                    ? row.group
                    : ""}
                </td>
                <td className="px-2 py-1.5">
                  {row.label}{" "}
                  <span className="text-[13px] text-ink-2">({row.period})</span>
                </td>
                <td
                  className="cb-bold tabular px-2 py-1.5 text-right"
                  style={{ color: valueColor(row.latest) }}
                >
                  {signed(row.latest)}
                </td>
                <td className="tabular px-2 py-1.5 text-right">
                  {signed(row.previous)}
                </td>
                <td className="tabular px-2 py-1.5 text-right">
                  {signed(row.avg3)}
                </td>
                <td className="tabular px-2 py-1.5 text-right">
                  {signed(row.avg12)}
                </td>
                <td className="px-2 py-1.5">
                  <Spark values={row.spark} />
                </td>
                <td className="px-3 py-1.5">{row.comment}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-1 text-[13px] text-muted">
        단기 평균은 최근 3개 기간, 장기 평균은 1년(월 12 · 분기 4 · 주 13개
        기간).
      </p>
    </section>
  );
}

function Spark({ values }: { values: Array<number | null> }) {
  const width = 90;
  const height = 22;
  const numbers = values.filter((v): v is number => v !== null);
  if (numbers.length < 2) return null;
  const max = Math.max(0, ...numbers);
  const min = Math.min(0, ...numbers);
  const span = max - min || 1;
  const y = (v: number) => 2 + ((max - v) / span) * (height - 4);
  const step = width / (values.length - 1);
  const points = values
    .map((value, index) =>
      value === null ? null : `${index * step},${y(value)}`,
    )
    .filter(Boolean)
    .join(" ");
  const last = numbers.at(-1)!;
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      width={width}
      height={height}
      aria-hidden
    >
      <line
        x1={0}
        x2={width}
        y1={y(0)}
        y2={y(0)}
        stroke="#d1d5db"
        strokeWidth={1}
      />
      <polyline points={points} fill="none" stroke={INK} strokeWidth={1.2} />
      <circle cx={width} cy={y(last)} r={2.2} fill={valueColor(last)} />
    </svg>
  );
}
