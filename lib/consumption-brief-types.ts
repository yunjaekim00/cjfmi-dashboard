import type { SourceStatus } from "@/lib/types";

/*
 * "4. 국내 소비동향"의 브리핑(해석) 화면이 받는 자료 — 서버(lib/consumption-brief.ts)가 지표를 모아 계산하고 문장까지 만들어 내려준다.
 * 화면(components/ConsumptionBrief.tsx)은 그리기만 한다. 구성은 사용자가 보여 준 실적 브리핑 화면을 따랐다(2026-11-30):
 *   핵심 메시지 → 지표 카드 → 분야별(전체·식품·뷰티·패션·여가) 요약문 + 세부 블록(수치 · [주제] 해석 · 차트) → 그 밖의 품목 표.
 */

/** 방향 — 색에 쓴다 (up 빨강 · down 파랑 · flat 회색, 국내 관례) */
export type BriefTone = "up" | "down" | "flat";

/** 블록 머리의 수치 한 칸 — "소매판매(경상) +4.2%" 아래 "(전월 +2.9%)" */
export type BriefMetric = { label: string; value: string; sub?: string; tone: BriefTone };

/** "[최근 흐름] …" 해석 한 줄 */
export type BriefInsight = { tag: string; text: string; tone: BriefTone };

/** 차트 — 막대(주 지표)와 선(견주는 지표). 값은 모두 전년동기대비 % */
export type BriefChart = {
  /** 차트 위 작은 제목 — 한 자리에 둘을 나란히 놓을 때 어느 것인지("주간" · "월간환산") */
  title?: string;
  unit: string;
  /** x축 라벨 — "25.9" · "26.3Q" */
  periods: string[];
  bar: { label: string; values: Array<number | null> };
  lines: Array<{ label: string; values: Array<number | null> }>;
  /** 그래프에 표시할 사건 — index 는 periods 의 자리. past 면 1년 전 같은 때의 사건(전년동기비의 기저) */
  events?: Array<{ index: number; label: string; past?: boolean }>;
  /** 주 지표(bar)도 막대가 아니라 선으로 그린다 — 주 지표가 끝난 뒤의 달은 다른 선을 점선으로 잇는다 */
  allLines?: boolean;
  /** 주인공 계열의 이름(주간 브리핑의 카드 지표) — 있으면 이 계열을 가장 진하게, 나머지 선은 회색으로 그린다 */
  highlight?: string[];
  /** 월간·분기 브리핑에서 카드 실적은 보조지표 — 카드 선은 옅고 가늘게, 공식 통계(소매판매·서비스업생산) 선은 진하고 굵게 그린다 (사용자 지시, 2026-12-01) */
  cardMuted?: boolean;
  /** 차트 아래 각주 — "경상(명목)금액 기준" */
  note?: string;
  /** 마지막 막대가 잠정치(달이 덜 찬 카드 지표 등)면 그 사유 */
  provisional?: string;
};

export type BriefBlock = {
  title: string;
  /** 출처·정의 한 줄 */
  source: string;
  metrics: BriefMetric[];
  insights: BriefInsight[];
  chart: BriefChart;
  /** 차트 자리에 나란히 놓을 차트들(두 개) — 있으면 chart 대신 이것을 폭을 줄여 그린다 */
  charts?: BriefChart[];
};

export type BriefSection = {
  id: string;
  title: string;
  /** 분야 요약 한두 문장 */
  summary: string;
  /** 왜 그렇게 움직였는지 — 정부 발표·언론 보도에서 확인한 배경(data/consumption-commentary.json). 없으면 비운다 */
  background?: string[];
  tone: BriefTone;
  blocks: BriefBlock[];
  /** "pair" — 블록 두 개를 좌우로 나란히 놓아 견준다(주간의 내식 · 외식). 없으면 위아래로 쌓는다 */
  layout?: "pair";
};

/** [배경] 문구의 출처 */
export type BriefReference = { title: string; publisher: string; url: string; date: string | null };

/** 맨 위 지표 카드 */
export type BriefKpi = {
  label: string;
  /** 큰 글씨 — "+4.2%" */
  value: string;
  /** 그 옆 — "9월 · 전년동월비" */
  caption: string;
  tone: BriefTone;
  periods: string[];
  values: Array<number | null>;
  source: string;
  definition: string;
  /** 차트 아래에 붙이는 각주 — "주) …" */
  footnote?: string;
};

/** 심층 분석 대상이 아닌 품목 — 표 한 줄 */
export type BriefOtherRow = {
  group: string;
  label: string;
  period: string;
  latest: number | null;
  previous: number | null;
  avg3: number | null;
  avg12: number | null;
  /** 최근 13개 기간의 값 — 작은 선 */
  spark: Array<number | null>;
  comment: string;
  tone: BriefTone;
};

/** 월간 또는 분기 한 벌 */
export type BriefView = {
  /** "2026년 9월" · "2026년 3분기" */
  periodLabel: string;
  /** 기준 설명 — "전년동월비 · 소매판매·서비스업생산은 경상지수" */
  basis: string;
  /** 맨 위 큰 글씨 — 주간은 여건·지표·흐름을 모은 총평 */
  headline: string;
  /** 총평 바로 아래 한 줄 — 지표의 등락 동향(총평이 따로 없던 때의 headline) */
  subHeadline?: string;
  bullets: BriefInsight[];
  kpis: BriefKpi[];
  sections: BriefSection[];
  others: BriefOtherRow[];
  notes: string[];
  references?: BriefReference[];
  /** 제목 바로 아래 "자료 출처" — 블록마다 적던 출처를 한곳에 모은다. 본문에는 출처를 적지 않는다 (사용자 지시, 2026-12-01) */
  sources?: string[];
};

/** 기간 버튼 하나에 해당하는 화면 — "2026-09"·"9월" */
export type BriefPeriodView = { key: string; label: string; view: BriefView };

/** 워드 보고서의 품목별 그래프 하나 — 월간 전년동월비(%). 공식 통계(명목·실질)와 카드 이용금액 월간환산 */
export type ReportChart = {
  title: string;
  /** "2024-12" … 25개월 */
  months: string[];
  series: Array<{ name: string; role: "official" | "real" | "card"; values: Array<number | null> }>;
  /** 혼자 튀는 값은 세로축 범위에서 빼고(축을 줄이고) 선이 넘어간 자리에 물결 표시를 붙인다 — 음식료품(명절 달) */
  clip?: boolean;
};

/** 워드 보고서 맨 위 지표 그림 하나 — 최근 6주의 막대 */
export type ReportTile = { label: string; value: number; periods: string[]; values: number[] };

/**
 * 주간 소비동향 워드 보고서(/api/consumption/docx)에 들어갈 자료 — 양식은 documents/consumption-report-template.docx.
 * 문장의 {{…}} 는 빨간 강조(수치), 괄호 안은 작은 글씨로 나간다.
 */
export type WeeklyReport = {
  /** 주 기준일(금요일) "2026-12-04" */
  week: string;
  /** "12월 1주차" */
  weekLabel: string;
  lines: { card: string; food: string; fashion: string; context: string; official: string };
  /** 문장을 배경 파일(data/consumption-commentary.json 의 report)에서 가져온 줄 — 나머지는 수치에서 규칙으로 만든 문장 */
  authored: string[];
  tiles: ReportTile[];
  charts: ReportChart[];
};

export type ConsumptionBrief = {
  fetchedAt: string;
  /** 주간 워드 보고서 자료 — 카드 지표를 못 받았으면 null */
  report?: WeeklyReport | null;
  /** 주간 — 나우캐스트 카드 이용금액(52주 전 대비)과 4주 평균 */
  weekly: BriefView | null;
  monthly: BriefView | null;
  quarterly: BriefView | null;
  /** 올해 1월부터 최근 달까지 — 달 버튼으로 고른다. 마지막이 최근 달(monthly 와 같다) */
  monthlyViews: BriefPeriodView[];
  /** 최근 8주 — 주 버튼으로 고른다. 마지막이 최근 주(weekly 와 같다) */
  weeklyViews?: BriefPeriodView[];
  /** 주별 워드 보고서 자료 — 열쇠는 주 기준일 */
  reports?: Record<string, WeeklyReport>;
  /** 올해 1분기부터 최근 분기까지 */
  quarterlyViews: BriefPeriodView[];
  status: SourceStatus[];
  /** 받아 둔 자료를 그대로 쓴 사유 */
  stale?: string;
};
