"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { ConsumptionData } from "@/lib/consumption-types";

export type ConsumptionState =
  /** 탭을 아직 열지 않았다 */
  | { status: "idle"; data: null }
  | { status: "loading"; data: ConsumptionData | null }
  | { status: "ready"; data: ConsumptionData }
  | { status: "error"; data: ConsumptionData | null; error: string };

/**
 * 국내 소비동향은 주간 자료라 첫 화면에 끼우지 않고 탭을 처음 열 때 /api/consumption 에 묻는다.
 * 서버가 6시간 캐시하므로 두 번째부터는 바로 온다. 결과는 Dashboard 가 들고 있어 탭을 오가도 다시 묻지 않는다.
 */
export function useConsumption(active: boolean) {
  const [state, setState] = useState<ConsumptionState>({ status: "idle", data: null });
  const startedRef = useRef(false);
  const controllerRef = useRef<AbortController | null>(null);

  const load = useCallback(async (force: boolean) => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setState((previous) => ({ status: "loading", data: previous.data }));

    try {
      const res = await fetch(force ? "/api/consumption?refresh=1" : "/api/consumption", {
        cache: "no-store",
        signal: controller.signal,
      });
      const body = (await res.json().catch(() => null)) as ConsumptionData | { error?: string } | null;
      if (!res.ok || !body || !("series" in body)) {
        const message = body && "error" in body && body.error ? body.error : `서버 응답 오류 (HTTP ${res.status})`;
        throw new Error(message);
      }
      setState({ status: "ready", data: body });
    } catch (cause) {
      if (controller.signal.aborted) return;
      setState((previous) => ({
        status: "error",
        data: previous.data,
        error: cause instanceof Error ? cause.message : "소비동향 자료를 불러오지 못했습니다.",
      }));
    }
  }, []);

  useEffect(() => {
    if (!active || startedRef.current) return;
    startedRef.current = true;
    void load(false);
  }, [active, load]);

  // 화면이 내려갈 때 요청을 끊는다. 끊은 요청은 결과를 남기지 않으므로 "이미 받기 시작했다"는 표시도 함께 지운다 —
  // 안 지우면 다시 올라왔을 때 새로 받지 않아 "받아오는 중"에서 멈춘다. 소비동향이 첫 화면이 된 뒤(2026-11-30) 개발 서버에서
  // 실제로 그랬다: React 가 개발 모드에서 화면을 한 번 내렸다 다시 올리는데, 그때 첫 요청이 끊기고 다시 받지 않았다.
  useEffect(
    () => () => {
      controllerRef.current?.abort();
      startedRef.current = false;
    },
    []
  );

  const reload = useCallback(() => void load(true), [load]);

  return { state, reload };
}
