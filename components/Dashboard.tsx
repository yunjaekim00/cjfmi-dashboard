"use client";

import { useMemo, useState, useSyncExternalStore } from "react";

import { ConsumptionPanel } from "@/components/ConsumptionPanel";
import { HouseholdReport } from "@/components/HouseholdReport";
import { IndicatorCard } from "@/components/IndicatorCard";
import { LiveStatus } from "@/components/LiveStatus";
import { SeriesChart } from "@/components/SeriesChart";
import { StatusNotice } from "@/components/StatusNotice";
import { WeeklyMonitor } from "@/components/WeeklyMonitor";
import { CHARTS, TAB_GROUPS, TABS, type TabId } from "@/lib/catalog";
import { buildSummaries } from "@/lib/summary";
import { useConsumption } from "@/lib/useConsumption";
import { useLiveDashboard } from "@/lib/useLiveDashboard";
import { useWeeklyBrief } from "@/lib/useWeeklyBrief";
import type { DashboardData } from "@/lib/types";

/** 주소의 ?tab=weekly 같은 값. 서버에는 주소가 없으므로 그때는 null — 하이드레이션 뒤 브라우저 값으로 바뀐다. */
function readRequestedTab(): TabId | null {
  const params = new URLSearchParams(window.location.search);
  // 예전 주소(?view=household)도 가계동향조사 탭으로 보낸다
  const requested = params.get("tab") ?? (params.get("view") === "household" ? "household" : null);
  return TABS.find((item) => item.id === requested)?.id ?? null;
}

const noSubscribe = () => () => {};

export function Dashboard({ initial }: { initial: DashboardData }) {
  const requestedTab = useSyncExternalStore(noSubscribe, readRequestedTab, () => null);
  const [chosenTab, setTab] = useState<TabId | null>(null);
  // 사용자가 누른 탭 > 주소로 지정한 탭 > 국내 소비동향
  const tab: TabId = chosenTab ?? requestedTab ?? "consumption";
  const { data, checkedAt, refreshing, error, refresh } = useLiveDashboard(initial);
  // 주간 모니터링은 탭을 처음 열 때 받아오고, 그 뒤로는 탭을 오가도 들고 있는다.
  const weekly = useWeeklyBrief(tab === "weekly");
  // 국내 소비동향도 탭을 처음 열 때 받아오고, 그 뒤로는 들고 있는다.
  const consumption = useConsumption(tab === "consumption");

  const indicators = useMemo(() => buildSummaries(data.series), [data.series]);

  // 차트 탭은 둘 다 같은 3열 그리드를 쓴다.
  const charts = CHARTS.filter((chart) => chart.tab === tab);
  // 탭은 두 묶음(실물경제 · 금융/외환시장) — 지금 탭이 속한 묶음의 탭들만 아랫줄에 보인다
  const group = TABS.find((item) => item.id === tab)?.group ?? "finance";
  const groupTabs = TABS.filter((item) => item.group === group);

  return (
    <div className="mx-auto w-full max-w-[1800px] px-5 py-6 sm:px-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* 윗줄 — 묶음. 누르면 그 묶음의 첫 탭으로 간다 */}
        <nav className="flex items-center gap-2" aria-label="분야">
          {TAB_GROUPS.map((item) => {
            const selected = item.id === group;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={selected}
                onClick={() => {
                  if (selected) return;
                  const first = TABS.find((candidate) => candidate.group === item.id);
                  if (first) setTab(first.id);
                }}
                className={[
                  "rounded-full px-4 py-1.5 text-[14px] transition-colors",
                  selected ? "bg-ink font-bold text-white" : "bg-card text-ink-2 hover:text-ink",
                ].join(" ")}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* 자동 갱신 표시·새로고침은 시장지표(금융/외환시장)용 — 실물경제 탭의 브리핑은 바뀌지 않아 헷갈리므로 숨긴다 (사용자 지시, 2026-11-30) */}
        <div className="flex flex-wrap items-center gap-4">
          {group === "real" ? null : (
            <LiveStatus
              checkedAt={checkedAt}
              refreshing={refreshing}
              error={error}
              onRefresh={refresh}
            />
          )}
          {/* 만든 곳 — 화면 오른쪽 위 (사용자 지시, 2026-12-01) */}
          <span className="text-[15px] font-bold tracking-tight text-ink">CJ미래경영연구원</span>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-end justify-between gap-3 border-b border-line">
        <nav className="flex items-center gap-1" role="tablist">
          {groupTabs.map((item) => {
            const selected = item.id === tab;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setTab(item.id)}
                className={[
                  "-mb-px border-b-2 px-4 py-2.5 text-[14px] transition-colors",
                  selected
                    ? "border-ink font-bold text-ink"
                    : "border-transparent text-ink-2 hover:text-ink",
                ].join(" ")}
              >
                {item.label}
              </button>
            );
          })}
        </nav>
      </div>

      <div className="mt-6 space-y-4">
        <StatusNotice status={data.status} />

        {tab === "overview" ? (
          indicators.length ? (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(255px,1fr))] gap-3">
              {indicators.map((indicator) => (
                <IndicatorCard key={indicator.id} indicator={indicator} />
              ))}
            </div>
          ) : (
            <p className="text-[13px] text-muted">표시할 지표가 없습니다.</p>
          )
        ) : null}

        {tab === "weekly" ? (
          <WeeklyMonitor state={weekly.state} onRegenerate={weekly.regenerate} />
        ) : null}

        {tab === "consumption" ? (
          <ConsumptionPanel state={consumption.state} onReload={consumption.reload} />
        ) : null}

        {tab === "household" ? <HouseholdReport /> : null}

        {charts.length ? (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-3">
            {charts.map((chart) => (
              <SeriesChart
                key={chart.id}
                spec={chart}
                series={data.series}
                fetchedAt={data.fetchedAt}
                height={300}
              />
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
