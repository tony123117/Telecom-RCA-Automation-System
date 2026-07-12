// lazySteps.ts
// Lazy-load the heavy wizard steps so the initial page load only downloads
// the Upload step. Steps 3-6 are only fetched when the user reaches them.
//
// Usage in Wizard.tsx • replace direct imports with these:
//
//   import { LazyStep3Preview, LazyStep4RcaInput, ... } from "./lazySteps";
//
// Then use <LazyStep3Preview ... /> exactly like <Step3Preview ... />
// The Suspense boundary in Wizard handles the loading state.

import { lazy } from "react";

// Step 1 + 2 are lightweight • keep them eager (normal imports in Wizard.tsx)

// Step 3 • loads rnaParser + XLSX (heaviest)
export const LazyStep3Preview = lazy(() =>
  import("./Step3Preview").then((m) => ({ default: m.Step3Preview }))
);

// Step 4 • loads geminiClassify + partnerClassify + textParser
export const LazyStep4RcaInput = lazy(() =>
  import("./Step4RcaInput").then((m) => ({ default: m.Step4RcaInput }))
);

// Step 5 • review table, moderately heavy
export const LazyStep5Review = lazy(() =>
  import("./Step5Review").then((m) => ({ default: m.Step5Review }))
);

// Step 6 • export, loads exporter
export const LazyStep6Export = lazy(() =>
  import("./Step6Export").then((m) => ({ default: m.Step6Export }))
);
