import type { RangeKey } from "@/lib/series";
import type { ChangeStyle } from "@/lib/types";

/**
 * 대시보드가 다루는 모든 시계열의 정의.
 * 지표를 추가할 때는 여기 SERIES 에 한 줄 넣고, CARDS / CHARTS 에서 참조하면 된다.
 *
 * ECOS 통계표·항목 코드는 StatisticItemList API 로 실제 확인한 값이다.
 * (특히 회사채 AA- 는 010300000 이고, 010320000 은 BBB- 라 헷갈리기 쉽다.)
 * 환율은 모두 CNBC 시세를 쓴다 (사용자 지시, 2026-11-16) — 한국은행 고시보다 하루 빠르고 오늘 값은 장중에 움직인다.
 */

/** 모든 계열의 조회 시작 시점. 1997년 외환위기가 들어오도록 1995년부터. */
const ECOS_DAILY_START = "19950101";
const ECOS_MONTHLY_START = "199501";
const FRED_START = "1995-01-01";

export type SeriesDef =
  | {
      source: "ecos";
      label: string;
      statCode: string;
      cycle: "D" | "M";
      itemCode1: string;
      start: string;
    }
  | {
      source: "fred";
      label: string;
      seriesId: string;
      start: string;
    }
  | {
      source: "cnbc";
      label: string;
      /** CNBC 심볼 — 환율은 "KRW=" 처럼 RIC 모양, 지수는 ".DXY" */
      symbol: string;
      /** 값에 곱할 배수. 원/엔은 1엔당 원 시세(JPYKRW=)에 100 을 곱해 100엔당 원으로 맞춘다 */
      scale?: number;
      /**
       * 종합 지표 카드에만 쓰는 계열 — 최근 몇 달의 일별 봉만 받는다(주별 이력은 받지 않는다).
       * 카드는 최근 값 · 전일대비 · 전월대비 · 석 달 추세선만 그리므로 3년치를 받아 내려보낼 이유가 없다.
       */
      recent?: boolean;
      /**
       * 실시간 시세를 어느 날짜의 점으로 넣을지.
       *   "today"(기본) — 오늘(KST). 24시간 도는 환율에 맞다.
       *   "quote" — 시세가 찍힌 날. 주가지수 · 국채 · 원자재처럼 장이 닫히는 시장은 이렇게 해야 한다:
       *             오늘(KST) 점으로 넣으면 장이 닫힌 동안 어제 종가가 오늘 점으로 한 번 더 들어가 전일대비가 0 으로 나온다.
       */
      live?: "today" | "quote";
    }
  | {
      source: "bis";
      label: string;
      /** BIS 지역 코드 — lib/sources/bis.ts */
      area: string;
    };

export const SERIES = {
  // ── 환율 (CNBC 시세, lib/sources/cnbc.ts) ──
  // 과거는 종가(최근 3년 일별, 그 앞은 2011년부터 주별), 오늘(KST)은 실시간 시세로 덮어쓴다 (lib/dashboard.ts).
  // 한국은행 고시가 필요하면 ECOS 731Y001(원화 환율)·731Y002(대미달러환율)에 있다 — 주간 모니터링 스크립트가 쓴다.
  usdkrw: { source: "cnbc", label: "원/달러", symbol: "KRW=" },
  // 원/엔(100엔)은 종합 지표 카드에만 쓴다 — 환율 탭은 엔/달러를 그린다
  jpykrw: { source: "cnbc", label: "원/엔(100엔)", symbol: "JPYKRW=", scale: 100 },
  usdjpy: { source: "cnbc", label: "엔/달러", symbol: "JPY=" },
  dxy: { source: "cnbc", label: "달러인덱스", symbol: ".DXY" },
  eurusd: { source: "cnbc", label: "달러/유로", symbol: "EUR=" },
  usdcny: { source: "cnbc", label: "위안/달러", symbol: "CNY=" },
  usdvnd: { source: "cnbc", label: "베트남 동/달러", symbol: "VND=" },
  usdinr: { source: "cnbc", label: "인도 루피/달러", symbol: "INR=" },
  usdidr: { source: "cnbc", label: "인도네시아 루피아/달러", symbol: "IDR=" },
  usdmyr: { source: "cnbc", label: "말레이시아 링깃/달러", symbol: "MYR=" },
  usdtry: { source: "cnbc", label: "튀르키예 리라/달러", symbol: "TRY=" },
  usdbrl: { source: "cnbc", label: "브라질 헤알/달러", symbol: "BRL=" },
  usdrub: { source: "cnbc", label: "러시아 루블/달러", symbol: "RUB=" },

  // 종합 지표의 환율 카드에만 쓰는 원화 교차환율
  eurkrw: { source: "cnbc", label: "원/유로", symbol: "EURKRW=", recent: true },
  cnykrw: { source: "cnbc", label: "원/위안", symbol: "CNYKRW=", recent: true },

  // ── 종합 지표 카드 전용 (사용자 지시, 2026-12-01: 금리 · 주가 · 환율 · 원자재가를 한국 · 미국 · 중국 · 일본 · EU 로) ──
  // 심볼은 2026-12-01 에 CNBC 이력(일별 봉)과 시세가 모두 오는 것을 확인한 것만 넣었다.
  // 정책금리 (BIS — lib/sources/bis.ts). 한국은 아래 ECOS 기준금리.
  polUs: { source: "bis", label: "미국 정책금리(목표범위 상단값)", area: "US" },
  polCn: { source: "bis", label: "중국 대출우대금리(LPR 1년)", area: "CN" },
  polJp: { source: "bis", label: "일본 정책금리(콜금리 목표)", area: "JP" },
  polEu: { source: "bis", label: "유로존 정책금리(ECB 예금금리)", area: "XM" },
  // 금리 탭 전용 — 환율 탭의 나라들 (사용자 지시, 2026-12-01). 베트남은 BIS 에 없다(2026-12-01 조회: 오류 응답).
  polIn: { source: "bis", label: "인도 정책금리", area: "IN" },
  polId: { source: "bis", label: "인도네시아 정책금리", area: "ID" },
  polMy: { source: "bis", label: "말레이시아 정책금리", area: "MY" },
  polTr: { source: "bis", label: "튀르키예 정책금리", area: "TR" },
  polBr: { source: "bis", label: "브라질 정책금리", area: "BR" },
  polRu: { source: "bis", label: "러시아 정책금리", area: "RU" },
  // 국채 금리
  us2y: { source: "cnbc", label: "미국 국채 2년", symbol: "US2Y", live: "quote" },
  us10y: { source: "cnbc", label: "미국 국채 10년", symbol: "US10Y", live: "quote" },
  cn10y: { source: "cnbc", label: "중국 국채 10년", symbol: "CN10Y", live: "quote" },
  jp10y: { source: "cnbc", label: "일본 국채 10년", symbol: "JP10Y", live: "quote" },
  de10y: { source: "cnbc", label: "독일 국채 10년", symbol: "DE10Y", live: "quote" },
  fr10y: { source: "cnbc", label: "프랑스 국채 10년", symbol: "FR10Y", recent: true, live: "quote" },
  it10y: { source: "cnbc", label: "이탈리아 국채 10년", symbol: "IT10Y", recent: true, live: "quote" },
  // 금리 탭 전용 국채 10년 — CNBC 에 일별 이력이 있는 나라만 (2026-12-01 조회).
  // 베트남 · 말레이시아는 심볼이 없고, 인도(IN10Y)는 시세만 있고 이력이 없으며, 러시아(RU10Y)는 2024-06 에서 끊겼다.
  id10y: { source: "cnbc", label: "인도네시아 국채 10년", symbol: "ID10Y", live: "quote" },
  tr10y: { source: "cnbc", label: "튀르키예 국채 10년", symbol: "TR10Y", live: "quote" },
  br10y: { source: "cnbc", label: "브라질 국채 10년", symbol: "BR10Y", live: "quote" },
  // 주가지수
  // KOSPI · KOSDAQ 카드는 당일 값이 필요해 CNBC 시세로 받는다 (사용자 지시, 2026-12-01) — ECOS(아래 kospi · kosdaq)는 다음 날 반영된다.
  // CNBC 의 한국 지수 시세는 15분쯤 늦다. ECOS 계열은 주간 모니터링이 계속 쓴다.
  kospiLive: { source: "cnbc", label: "KOSPI", symbol: ".KS11", live: "quote" },
  kosdaqLive: { source: "cnbc", label: "KOSDAQ", symbol: ".KQ11", recent: true, live: "quote" },
  spx: { source: "cnbc", label: "S&P 500", symbol: ".SPX", live: "quote" },
  nasdaq: { source: "cnbc", label: "나스닥 종합", symbol: ".IXIC", recent: true, live: "quote" },
  dow: { source: "cnbc", label: "다우존스", symbol: ".DJI", recent: true, live: "quote" },
  shanghai: { source: "cnbc", label: "상하이종합", symbol: ".SSEC", live: "quote" },
  hangseng: { source: "cnbc", label: "항셍", symbol: ".HSI", recent: true, live: "quote" },
  nikkei: { source: "cnbc", label: "닛케이 225", symbol: ".N225", live: "quote" },
  stoxx50: { source: "cnbc", label: "유로스톡스 50", symbol: ".STOXX50E", live: "quote" },
  dax: { source: "cnbc", label: "독일 DAX", symbol: ".GDAXI", recent: true, live: "quote" },
  cac: { source: "cnbc", label: "프랑스 CAC 40", symbol: ".FCHI", recent: true, live: "quote" },
  ftsemib: { source: "cnbc", label: "이탈리아 FTSE MIB", symbol: ".FTMIB", recent: true, live: "quote" },
  // 주가 탭 전용 — 환율 탭과 같은 나라들 (사용자 지시, 2026-12-01). 심볼은 2026-12-01 에 CNBC 이력이 오는 것을 확인했다.
  // 인도는 센섹스(.BSESN)가 시세를 주지 않아 니프티 50 을 쓴다. 인도네시아(.JKSE)는 시세가 없어 일별 봉만 쓴다(당일 봉은 온다).
  // 러시아(MOEX)는 CNBC 자료가 2024-06 에서 끊겨 넣지 않았다.
  vni: { source: "cnbc", label: "베트남 VN지수", symbol: ".VNI", live: "quote" },
  nifty: { source: "cnbc", label: "인도 니프티 50", symbol: ".NSEI", live: "quote" },
  jkse: { source: "cnbc", label: "인도네시아 자카르타종합", symbol: ".JKSE", live: "quote" },
  klci: { source: "cnbc", label: "말레이시아 KLCI", symbol: ".KLSE", live: "quote" },
  bist: { source: "cnbc", label: "튀르키예 BIST 100", symbol: ".XU100", live: "quote" },
  bovespa: { source: "cnbc", label: "브라질 보베스파", symbol: ".BVSP", live: "quote" },
  // 원자재 — 선물 근월물(활성 계약). 국가별이 아니라 에너지 · 금속 · 농산물로 나눈다.
  wtiFut: { source: "cnbc", label: "WTI 선물", symbol: "@CL.1", live: "quote" },
  brent: { source: "cnbc", label: "브렌트유 선물", symbol: "@LCO.1", live: "quote" },
  natgas: { source: "cnbc", label: "천연가스 선물", symbol: "@NG.1", live: "quote" },
  gold: { source: "cnbc", label: "금 선물", symbol: "@GC.1", live: "quote" },
  silver: { source: "cnbc", label: "은 선물", symbol: "@SI.1", live: "quote" },
  copper: { source: "cnbc", label: "구리 선물", symbol: "@HG.1", live: "quote" },
  corn: { source: "cnbc", label: "옥수수 선물", symbol: "@C.1", live: "quote" },
  wheat: { source: "cnbc", label: "밀 선물", symbol: "@W.1", live: "quote" },
  soybean: { source: "cnbc", label: "대두 선물", symbol: "@S.1", live: "quote" },
  sugar: { source: "cnbc", label: "원당 선물", symbol: "@SB.1", live: "quote" },
  coffee: { source: "cnbc", label: "커피 선물", symbol: "@KC.1", live: "quote" },

  // ── 한국은행 기준금리 (722Y001) ──
  // 월별 계열은 당월이 끝나야 채워져서, 금리를 인상한 날 카드가 한 달 내내 옛 값을
  // 보여주게 된다. 그래서 화면에는 일별을 쓰고 월별 정의는 참고용으로만 남겨 둔다.
  baseRateMonthly: {
    source: "ecos", label: "한국은행 기준금리(월)",
    statCode: "722Y001", cycle: "M", itemCode1: "0101000", start: ECOS_MONTHLY_START,
  },
  baseRate: {
    source: "ecos", label: "한국은행 기준금리(일)",
    statCode: "722Y001", cycle: "D", itemCode1: "0101000", start: ECOS_DAILY_START,
  },

  // ── 시장금리(일별) (817Y002) ──
  callRate: {
    source: "ecos", label: "콜금리(1일, 전체거래)",
    statCode: "817Y002", cycle: "D", itemCode1: "010101000", start: ECOS_DAILY_START,
  },
  cd91: {
    source: "ecos", label: "CD(91일)",
    statCode: "817Y002", cycle: "D", itemCode1: "010502000", start: ECOS_DAILY_START,
  },
  ktb3: {
    source: "ecos", label: "국고채(3년)",
    statCode: "817Y002", cycle: "D", itemCode1: "010200000", start: ECOS_DAILY_START,
  },
  ktb10: {
    source: "ecos", label: "국고채(10년)",
    statCode: "817Y002", cycle: "D", itemCode1: "010210000", start: ECOS_DAILY_START,
  },
  corpAA: {
    source: "ecos", label: "회사채(3년, AA-)",
    statCode: "817Y002", cycle: "D", itemCode1: "010300000", start: ECOS_DAILY_START,
  },

  // 회사채 BBB- — 코드가 AA-(010300000)와 헷갈리기 쉽다. 2026-12-01 에 항목 이름("회사채(3년, BBB-)")을 응답으로 확인했다.
  corpBBB: {
    source: "ecos", label: "회사채(3년, BBB-)",
    statCode: "817Y002", cycle: "D", itemCode1: "010320000", start: ECOS_DAILY_START,
  },

  // ── 주가지수 (802Y001 주식시장(일)) ──
  kospi: {
    source: "ecos", label: "KOSPI지수",
    statCode: "802Y001", cycle: "D", itemCode1: "0001000", start: ECOS_DAILY_START,
  },
  kosdaq: {
    source: "ecos", label: "KOSDAQ지수",
    // 코스닥 일별 자료는 2003년부터라, 그 이전을 조회해 봐야 빈 요청만 늘어난다.
    statCode: "802Y001", cycle: "D", itemCode1: "0089000", start: "20030101",
  },

  // ── 해외 (FRED) ──
  ust10: { source: "fred", label: "미국 국채 10년물", seriesId: "DGS10", start: FRED_START },
  fedFunds: {
    source: "fred", label: "미국 연방기금금리(실효)", seriesId: "DFF", start: FRED_START,
  },
  ecbDeposit: {
    source: "fred", label: "ECB 예금금리", seriesId: "ECBDFR", start: FRED_START,
  },
  // 회사채 금리 (금리 탭) — 나라별 회사채 금리를 무료로 일별 제공하는 곳은 드물다. FRED 에 있는 것만 넣었다 (2026-12-01 조회).
  // 무디스 Aaa · Baa 는 긴 이력, ICE BofA 지수(실효 수익률)는 FRED 가 최근 3년치만 준다.
  usAaa: { source: "fred", label: "미국 회사채 Aaa(무디스)", seriesId: "DAAA", start: FRED_START },
  usBaa: { source: "fred", label: "미국 회사채 Baa(무디스)", seriesId: "DBAA", start: FRED_START },
  usIg: { source: "fred", label: "미국 투자등급 회사채(ICE BofA)", seriesId: "BAMLC0A0CMEY", start: FRED_START },
  usHy: { source: "fred", label: "미국 하이일드 회사채(ICE BofA)", seriesId: "BAMLH0A0HYM2EY", start: FRED_START },
  euHy: { source: "fred", label: "유로 하이일드 회사채(ICE BofA)", seriesId: "BAMLHE00EHYIEY", start: FRED_START },
  emCorp: { source: "fred", label: "신흥국 회사채(ICE BofA)", seriesId: "BAMLEMCBPIEY", start: FRED_START },
  asiaCorp: { source: "fred", label: "아시아 신흥국 회사채(ICE BofA)", seriesId: "BAMLEMRACRPIASIAEY", start: FRED_START },
  // FRED 의 S&P 500 은 라이선스 때문에 최근 10년치만 제공된다.
  sp500: { source: "fred", label: "S&P 500", seriesId: "SP500", start: FRED_START },
  // WTI 현물(쿠싱). 주간 모니터링의 원자재 항목에 쓴다 — EIA 집계라 며칠 늦게 올라온다.
  wti: { source: "fred", label: "WTI", seriesId: "DCOILWTICO", start: FRED_START },
} as const satisfies Record<string, SeriesDef>;

export type SeriesId = keyof typeof SERIES;

/**
 * 계열 색.
 * dataviz 검증 스크립트로 색각 이상 판별 가능 여부를 확인한 조합만 쓴다.
 * 참고 화면은 초록·주황을 같이 썼지만 그 쌍은 적록색약에서 사실상 구분되지 않아
 * (ΔE 3.2) 초록 대신 보라를 쓴다.
 */
export const COLOR = {
  blue: "#2a78d6",
  orange: "#eb6834",
  violet: "#4a3aa7",
  red: "#e34948",
} as const;

// ───────────────────────── 종합지표 카드 ─────────────────────────

/** 종합 지표의 네 묶음 — 화면의 순서 (사용자 지시, 2026-12-01) */
export type CardGroupId = "rates" | "stocks" | "fx" | "commodities";

export const CARD_GROUPS: Array<{ id: CardGroupId; label: string; note: string }> = [
  { id: "rates", label: "금리", note: "정책금리 · 국채 금리" },
  { id: "stocks", label: "주가", note: "대표 주가지수" },
  { id: "fx", label: "환율", note: "달러 대비 · 원화 대비" },
  { id: "commodities", label: "원자재가", note: "선물 근월물" },
];

export type CardSpec = {
  id: string;
  /** 묶음 — 금리 · 주가 · 환율 · 원자재가 */
  group: CardGroupId;
  /** 묶음 안의 줄 — 한국 · 미국 · 중국 · 일본 · 유럽. 원자재는 나라가 아니라 에너지 · 금속 · 농산물 */
  region: string;
  label: string;
  seriesId: SeriesId;
  /** 스파크라인을 다른 계열로 그릴 때 (월별 카드 + 일별 추세선) */
  sparkSeriesId?: SeriesId;
  unit: string;
  digits: number;
  changeStyle: ChangeStyle;
  period: "day" | "month";
  /**
   * 직전 관측치 대신 n 개월 전 값과 비교한다.
   * 정책금리처럼 값이 며칠씩 그대로인 계열에 필요하다.
   */
  compareMonthsBack?: number;
  sparkMonths: number;
  /** 계단 함수인 계열은 스파크라인도 계단으로 */
  stepSpark?: boolean;
};

/** 줄(카드) 하나를 짧게 적는 도우미들 */
const policy = (id: SeriesId, region: string, label: string): CardSpec => ({
  id, group: "rates", region, label, seriesId: id,
  // 정책금리는 값이 몇 달씩 그대로라 전월대비로 색을 정하고, 2년치를 계단으로 그린다
  unit: "%", digits: 2, changeStyle: "pp", period: "day", compareMonthsBack: 1, sparkMonths: 24, stepSpark: true,
});
const bond = (id: SeriesId, region: string, label: string): CardSpec => ({
  id, group: "rates", region, label, seriesId: id, unit: "%", digits: 2, changeStyle: "bp", period: "day", sparkMonths: 3,
});
const priced = (group: CardGroupId, id: SeriesId, region: string, label: string, unit: string, digits: number): CardSpec => ({
  id, group, region, label, seriesId: id, unit, digits, changeStyle: "pct", period: "day", sparkMonths: 3,
});

/**
 * 종합 지표 — 금리 · 주가 · 환율 · 원자재가 네 묶음, 묶음마다 한국 · 미국 · 중국 · 일본 · 유럽 순서 (사용자 지시, 2026-12-01).
 * 유럽은 유로존 전체 지표를 앞에, 그 뒤에 독일 · 프랑스 · 이탈리아. 원자재는 세계 공통 가격이라 에너지 · 금속 · 농산물로 나눈다.
 */
export const CARDS: CardSpec[] = [
  // ── 금리
  policy("baseRate", "한국", "한국은행 기준금리"),
  bond("ktb3", "한국", "국고채 3년"),
  bond("ktb10", "한국", "국고채 10년"),
  policy("polUs", "미국", "연준 정책금리(목표 상단값)"),
  bond("us2y", "미국", "미국 국채 2년"),
  bond("us10y", "미국", "미국 국채 10년"),
  policy("polCn", "중국", "대출우대금리(LPR 1년)"),
  bond("cn10y", "중국", "중국 국채 10년"),
  policy("polJp", "일본", "일본은행 정책금리"),
  bond("jp10y", "일본", "일본 국채 10년"),
  policy("polEu", "유럽", "ECB 예금금리"),
  bond("de10y", "유럽", "독일 국채 10년"),
  bond("fr10y", "유럽", "프랑스 국채 10년"),
  bond("it10y", "유럽", "이탈리아 국채 10년"),

  // ── 주가
  priced("stocks", "kospiLive", "한국", "KOSPI", "", 2),
  priced("stocks", "kosdaqLive", "한국", "KOSDAQ", "", 2),
  priced("stocks", "spx", "미국", "S&P 500", "", 2),
  priced("stocks", "nasdaq", "미국", "나스닥 종합", "", 2),
  priced("stocks", "dow", "미국", "다우존스", "", 2),
  priced("stocks", "shanghai", "중국", "상하이종합", "", 2),
  priced("stocks", "hangseng", "중국", "홍콩 항셍", "", 2),
  priced("stocks", "nikkei", "일본", "닛케이 225", "", 2),
  priced("stocks", "stoxx50", "유럽", "유로스톡스 50", "", 2),
  priced("stocks", "dax", "유럽", "독일 DAX", "", 2),
  priced("stocks", "cac", "유럽", "프랑스 CAC 40", "", 2),
  priced("stocks", "ftsemib", "유럽", "이탈리아 FTSE MIB", "", 2),

  // ── 환율
  priced("fx", "usdkrw", "한국", "원/달러", "원", 1),
  priced("fx", "dxy", "미국", "달러인덱스", "", 2),
  priced("fx", "usdcny", "중국", "위안/달러", "위안", 4),
  priced("fx", "cnykrw", "중국", "원/위안", "원", 2),
  priced("fx", "usdjpy", "일본", "엔/달러", "엔", 2),
  priced("fx", "jpykrw", "일본", "원/엔(100엔)", "원", 1),
  priced("fx", "eurusd", "유럽", "달러/유로", "달러", 4),
  priced("fx", "eurkrw", "유럽", "원/유로", "원", 1),

  // ── 원자재가 (단위는 거래소 호가 단위 그대로)
  priced("commodities", "wtiFut", "에너지", "WTI", "달러/배럴", 2),
  priced("commodities", "brent", "에너지", "브렌트유", "달러/배럴", 2),
  priced("commodities", "natgas", "에너지", "천연가스", "달러/MMBtu", 3),
  priced("commodities", "gold", "금속", "금", "달러/온스", 1),
  priced("commodities", "silver", "금속", "은", "달러/온스", 2),
  priced("commodities", "copper", "금속", "구리", "달러/파운드", 3),
  priced("commodities", "corn", "농산물", "옥수수", "센트/부셸", 2),
  priced("commodities", "wheat", "농산물", "밀", "센트/부셸", 2),
  priced("commodities", "soybean", "농산물", "대두", "센트/부셸", 2),
  priced("commodities", "sugar", "농산물", "원당", "센트/파운드", 2),
  priced("commodities", "coffee", "농산물", "커피", "센트/파운드", 2),
];

// ───────────────────────── 차트 ─────────────────────────

export type TabId = "overview" | "rates" | "stocks" | "fx" | "commodities" | "weekly" | "consumption" | "household";

/** 차트를 두는 탭. 종합지표는 카드, 주간 모니터링은 뉴스 요약이라 차트가 없다. */
export type ChartTabId = Extract<TabId, "rates" | "stocks" | "fx" | "commodities">;

export type ChartSeries = {
  /** 계열 id — 이 카탈로그의 SERIES 키이거나, 소비동향처럼 따로 받는 자료의 키 */
  seriesId: string;
  label: string;
  color: string;
  /** 계단 함수인 계열 (정책금리) */
  step?: boolean;
};

/** SeriesChart 가 그리는 차트 한 장. 카탈로그 밖(국내 소비동향)에서도 만든다. */
export type ChartSpec = {
  id: string;
  tab: TabId;
  title: string;
  /** y축 라벨 */
  unit: string;
  /** 값 표기 소수점 */
  digits: number;
  /** 탭 안의 구획 — 금리 탭의 "정책금리" · "국고채" · "회사채". 있으면 화면이 구획 제목 아래로 묶어 놓는다 */
  section?: string;
  /** 관측 주기 표기 (차트 머리글). 없으면 "일별" */
  cadence?: string;
  /** 처음 보여줄 구간. 없으면 1Y */
  defaultRange?: RangeKey;
  /** x축 날짜 표기. 없으면 구간에 따라 "8.21" · "Oct 2025" · "2026" */
  axisDate?: "yy.m.d";
  /** 증감률 차트처럼 0선을 그을지 */
  zeroLine?: boolean;
  /** 툴팁 값 뒤에 붙일 글자 ("%" 등) */
  valueSuffix?: string;
  series: ChartSeries[];
  sources: string[];
};

/** 이 카탈로그의 차트 — 계열은 SERIES 에 있는 것만 가리킨다 */
export type CatalogChart = Omit<ChartSpec, "tab" | "series"> & {
  tab: ChartTabId;
  series: Array<ChartSeries & { seriesId: SeriesId }>;
};

/**
 * 환율 차트 한 장 — 모두 CNBC 시세 한 계열 (사용자 지시, 2026-11-16).
 * 제목은 "국가 통화 (통화/달러)" 로 통일, 기본 2Y 구간, x축 yy.m.d. 3Y 까지 일별이고 5Y·10Y·전체는 3년 전부터 주별 봉.
 */
function marketChart(tab: ChartTabId, id: SeriesId, title: string, unit: string, digits: number): CatalogChart {
  const def: SeriesDef = SERIES[id];
  return {
    id, tab, title, unit, digits,
    cadence: "일별 종가 · 3년 전부터는 주별 · 오늘은 실시간",
    defaultRange: "2Y",
    axisDate: "yy.m.d",
    series: [{ seriesId: id, label: def.source === "cnbc" ? `CNBC ${def.symbol}` : def.label, color: COLOR.blue }],
    sources: ["CNBC"],
  };
}
const fxChart = (id: SeriesId, title: string, unit: string, digits: number) => marketChart("fx", id, title, unit, digits);

/*
 * 금리 탭 — 정책금리 · 국고채 · 회사채 세 구획 (사용자 지시, 2026-12-01). 나라 순서는 환율 탭과 같다:
 * 한국 · 일본 · 미국 · 유로 · 중국 · 베트남 · 인도 · 인도네시아 · 말레이시아 · 튀르키예 · 브라질 · 러시아. 자료가 없는 나라는 그 구획에서 빠진다.
 */
/** 정책금리 한 나라 — BIS 일별, 계단. 값이 몇 달씩 그대로라 5년을 기본으로 보여 준다 */
function policyChart(id: SeriesId, title: string, label: string): CatalogChart {
  return {
    id: `policy-${id}`, tab: "rates", section: "정책금리", title, unit: "%", digits: 2,
    cadence: "일별 · BIS 집계라 며칠 늦음",
    defaultRange: "5Y",
    valueSuffix: "%",
    series: [{ seriesId: id, label, color: COLOR.blue, step: true }],
    sources: ["BIS"],
  };
}
/** 국고채 10년 한 나라 — CNBC 시세(환율 차트와 같은 틀) */
const govChart = (id: SeriesId, title: string): CatalogChart => ({
  ...marketChart("rates", id, title, "%", 2),
  section: "국고채",
  valueSuffix: "%",
  series: [{ seriesId: id, label: "10년", color: COLOR.blue }],
});
const corpChart = (id: string, title: string, series: CatalogChart["series"], sources: string[], cadence?: string): CatalogChart => ({
  id, tab: "rates", section: "회사채", title, unit: "%", digits: 2, valueSuffix: "%", series, sources,
  ...(cadence ? { cadence } : {}),
});
/** 주가 탭 — 환율 탭과 같은 나라, 같은 순서 (사용자 지시, 2026-12-01). 환율 차트와 같은 틀이다 */
const stockChart = (id: SeriesId, title: string) => marketChart("stocks", id, title, "", 2);
/** 원자재가 탭 — 선물 근월물. 종합 지표의 원자재 카드와 같은 품목, 같은 순서 */
const commodityChart = (id: SeriesId, title: string, unit: string, digits: number) => marketChart("commodities", id, title, unit, digits);

export const CHARTS: CatalogChart[] = [
  // ── 금리 › 정책금리
  {
    id: "policyRates", tab: "rates", section: "정책금리", title: "정책금리: 한·미·유로",
    unit: "%", digits: 2,
    series: [
      { seriesId: "ecbDeposit", label: "EA20", color: COLOR.violet, step: true },
      { seriesId: "fedFunds", label: "USA", color: COLOR.blue, step: true },
      { seriesId: "baseRate", label: "KOR", color: COLOR.red, step: true },
    ],
    sources: ["한국은행", "FRED"],
  },
  {
    // 종전의 "한국 단기금리" 차트 — 한국의 정책금리 자리에 둔다
    id: "shortRates", tab: "rates", section: "정책금리", title: "한국 기준금리 · 단기금리",
    unit: "%", digits: 2,
    series: [
      { seriesId: "cd91", label: "CD(91일)", color: COLOR.violet },
      { seriesId: "callRate", label: "콜금리(1일)", color: COLOR.orange },
      { seriesId: "baseRate", label: "기준금리", color: COLOR.blue, step: true },
    ],
    sources: ["한국은행"],
  },
  policyChart("polJp", "일본 정책금리", "콜금리 유도 목표"),
  policyChart("polUs", "미국 정책금리", "연준 목표범위 상단값"),
  policyChart("polEu", "유로존 정책금리", "ECB 예금금리"),
  policyChart("polCn", "중국 정책금리", "대출우대금리(LPR 1년)"),
  policyChart("polIn", "인도 정책금리", "정책금리"),
  policyChart("polId", "인도네시아 정책금리", "정책금리"),
  policyChart("polMy", "말레이시아 정책금리", "정책금리"),
  policyChart("polTr", "튀르키예 정책금리", "정책금리"),
  policyChart("polBr", "브라질 정책금리", "정책금리"),
  policyChart("polRu", "러시아 정책금리", "정책금리"),

  // ── 금리 › 국고채 — 종전의 "한국 채권금리" 차트는 국고채(여기)와 회사채(아래)로 나눴다
  {
    id: "krGov", tab: "rates", section: "국고채", title: "한국 국고채",
    unit: "%", digits: 2, valueSuffix: "%",
    series: [
      { seriesId: "ktb10", label: "10년", color: COLOR.orange },
      { seriesId: "ktb3", label: "3년", color: COLOR.blue },
    ],
    sources: ["한국은행"],
  },
  govChart("jp10y", "일본 국채 10년"),
  {
    ...marketChart("rates", "us10y", "미국 국채", "%", 2),
    id: "usGov", section: "국고채", valueSuffix: "%",
    series: [
      { seriesId: "us10y", label: "10년", color: COLOR.orange },
      { seriesId: "us2y", label: "2년", color: COLOR.blue },
    ],
  },
  govChart("de10y", "독일 국채 10년 (유로존 기준)"),
  govChart("cn10y", "중국 국채 10년"),
  govChart("id10y", "인도네시아 국채 10년"),
  govChart("tr10y", "튀르키예 국채 10년"),
  govChart("br10y", "브라질 국채 10년"),

  // ── 금리 › 회사채 — 나라별 자료가 있는 곳만. 국고채와 견주도록 같은 만기대의 국채를 함께 그린다
  corpChart("krCorp", "한국 회사채 (3년)", [
    { seriesId: "corpBBB", label: "회사채 BBB-", color: COLOR.red },
    { seriesId: "corpAA", label: "회사채 AA-", color: COLOR.violet },
    { seriesId: "ktb3", label: "국고채 3년", color: COLOR.blue },
  ], ["한국은행"]),
  corpChart("usCorpMoody", "미국 회사채 (무디스 Aaa · Baa)", [
    { seriesId: "usBaa", label: "Baa", color: COLOR.red },
    { seriesId: "usAaa", label: "Aaa", color: COLOR.violet },
    { seriesId: "ust10", label: "국채 10년", color: COLOR.blue },
  ], ["FRED"], "일별 · 2영업일쯤 늦음"),
  corpChart("usCorpIce", "미국 회사채 (투자등급 · 하이일드)", [
    { seriesId: "usHy", label: "하이일드", color: COLOR.red },
    { seriesId: "usIg", label: "투자등급", color: COLOR.violet },
  ], ["FRED (ICE BofA 지수 실효 수익률)"], "일별 · 최근 3년만 제공"),
  corpChart("euCorp", "유로 회사채 (하이일드)", [
    { seriesId: "euHy", label: "유로 하이일드", color: COLOR.red },
  ], ["FRED (ICE BofA 지수 실효 수익률)"], "일별 · 최근 3년만 제공"),
  corpChart("emCorpChart", "신흥국 회사채 (전체 · 아시아)", [
    { seriesId: "emCorp", label: "신흥국 전체", color: COLOR.red },
    { seriesId: "asiaCorp", label: "아시아 신흥국", color: COLOR.violet },
  ], ["FRED (ICE BofA 지수 실효 수익률)"], "일별 · 최근 3년만 제공"),
  // ── 환율 (CNBC 시세) — 제목은 "국가 통화 (통화/달러)" ──
  fxChart("usdkrw", "한국 원 (원/달러)", "원", 1),
  fxChart("usdjpy", "일본 엔 (엔/달러)", "엔", 2),
  fxChart("dxy", "달러인덱스 (DXY)", "", 2),
  fxChart("eurusd", "유로 (달러/유로)", "달러", 4),
  fxChart("usdcny", "중국 위안 (위안/달러)", "위안", 4),
  fxChart("usdvnd", "베트남 동 (동/달러)", "동", 0),
  fxChart("usdinr", "인도 루피 (루피/달러)", "루피", 2),
  fxChart("usdidr", "인도네시아 루피아 (루피아/달러)", "루피아", 0),
  fxChart("usdmyr", "말레이시아 링깃 (링깃/달러)", "링깃", 3),
  fxChart("usdtry", "튀르키예 리라 (리라/달러)", "리라", 2),
  fxChart("usdbrl", "브라질 헤알 (헤알/달러)", "헤알", 3),
  fxChart("usdrub", "러시아 루블 (루블/달러)", "루블", 2),
  // ── 주가 — 환율 탭의 나라 순서 그대로: 한국 · 일본 · 미국(달러인덱스 자리) · 유로 · 중국 · 베트남 · 인도 · 인도네시아 · 말레이시아 · 튀르키예 · 브라질.
  // 러시아는 CNBC 에 2024-06 이후 자료가 없어 뺐다.
  stockChart("kospiLive", "한국 KOSPI"),
  stockChart("nikkei", "일본 닛케이 225"),
  stockChart("spx", "미국 S&P 500"),
  stockChart("stoxx50", "유로존 유로스톡스 50"),
  stockChart("shanghai", "중국 상하이종합"),
  stockChart("vni", "베트남 VN지수"),
  stockChart("nifty", "인도 니프티 50"),
  stockChart("jkse", "인도네시아 자카르타종합"),
  stockChart("klci", "말레이시아 KLCI"),
  stockChart("bist", "튀르키예 BIST 100"),
  stockChart("bovespa", "브라질 보베스파"),
  // ── 원자재가 (선물 근월물)
  commodityChart("wtiFut", "WTI (달러/배럴)", "달러", 2),
  commodityChart("brent", "브렌트유 (달러/배럴)", "달러", 2),
  commodityChart("natgas", "천연가스 (달러/MMBtu)", "달러", 3),
  commodityChart("gold", "금 (달러/온스)", "달러", 1),
  commodityChart("silver", "은 (달러/온스)", "달러", 2),
  commodityChart("copper", "구리 (달러/파운드)", "달러", 3),
  commodityChart("corn", "옥수수 (센트/부셸)", "센트", 2),
  commodityChart("wheat", "밀 (센트/부셸)", "센트", 2),
  commodityChart("soybean", "대두 (센트/부셸)", "센트", 2),
  commodityChart("sugar", "원당 (센트/파운드)", "센트", 2),
  commodityChart("coffee", "커피 (센트/파운드)", "센트", 2),
];

/**
 * 탭은 두 묶음으로 나눈다 (사용자 지시, 2026-11-30): 실물경제 · 금융/외환/원자재시장.
 * 실물경제에는 지금 국내 소비동향 하나 — 뒤에 경기판단 등을 여기에 더한다. 묶음 안의 순서가 화면의 순서다.
 * 둘째 묶음의 이름은 "금융/외환/원자재시장" (사용자 지시, 2026-12-01 — 원자재가 탭을 더하면서 "금융/외환시장"에서 바꿨다).
 */
export type TabGroupId = "real" | "finance";

export const TAB_GROUPS: Array<{ id: TabGroupId; label: string }> = [
  { id: "real", label: "실물경제" },
  { id: "finance", label: "금융/외환/원자재시장" },
];

export const TABS: Array<{ id: TabId; label: string; group: TabGroupId }> = [
  // 실물경제의 두 갈래 — 주간·월간·분기 브리핑(각각 원자료 포함)과 분기마다 올리는 가계동향조사 분석 (사용자 지시, 2026-12-01)
  { id: "consumption", label: "소비동향 모니터링", group: "real" },
  { id: "household", label: "가계동향조사", group: "real" },
  { id: "overview", label: "종합 지표", group: "finance" },
  { id: "weekly", label: "주간 금융시장 모니터링", group: "finance" },
  // 종합 지표의 네 묶음과 같은 순서 — 금리 · 주가 · 환율 · 원자재가 (주가 · 원자재가는 사용자 지시로 추가, 2026-12-01)
  { id: "rates", label: "금리", group: "finance" },
  { id: "stocks", label: "주가", group: "finance" },
  { id: "fx", label: "환율", group: "finance" },
  { id: "commodities", label: "원자재가", group: "finance" },
];

/** 화면에 실제로 쓰이는 계열만 조회한다. */
export const USED_SERIES_IDS: SeriesId[] = [
  ...new Set<SeriesId>([
    ...CARDS.flatMap((card) => [card.seriesId, ...(card.sparkSeriesId ? [card.sparkSeriesId] : [])]),
    ...CHARTS.flatMap((chart) => chart.series.map((s) => s.seriesId)),
  ]),
];
