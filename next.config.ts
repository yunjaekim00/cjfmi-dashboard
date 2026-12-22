import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /*
   * 주간 모니터링 결과 파일(data/YYMMDD-weekly-brief.json · YYMMDD-weekly-market.json)은 코드가 fs 로
   * 읽을 뿐 import 하지 않아 서버 함수 번들 추적에서 빠질 수 있다. 배포본(Vercel)에도 들어가도록 명시한다.
   */
  outputFileTracingIncludes: {
    "/api/weekly": ["./data/**/*"],
    // 가계동향조사 분기 분석(data/household/YYYYQn.json)
    "/api/household": ["./data/household/**/*"],
    "/api/weekly/xlsx": ["./data/**/*"],
    // 워드 보고서는 양식 파일도 fs 로 읽는다
    "/api/weekly/docx": ["./data/**/*", "./documents/weekly-report-template.docx"],
    "/api/consumption/docx": ["./documents/consumption-report-template.docx"],
  },
};

export default nextConfig;
