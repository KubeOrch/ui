# UI dependency vulnerability remediation

## Baseline (2026-10-12)

`npm audit --json` on the current UI `main` reports **27 vulnerabilities**: 1 critical, 17 high, 9 moderate, 0 low. The direct packages implicated are `next` (critical), `axios` (high), `js-yaml` (high), `@vitest/coverage-v8` (moderate), `vitest` (moderate), and `uuid` (moderate). High transitive paths include `eslint-config-next` → `@next/eslint-plugin-next`/`fast-glob`/`braces`/`micromatch`, plus `brace-expansion`, `flatted`, `form-data`, `nanoid`, `picomatch`, `postcss`, `sharp`, `source-map-js`, `undici`, and `vite`.

## Upgrade plan and risk

* Upgrade direct security fixes within the existing framework line where available: `axios` to the latest patched 1.x, `js-yaml` to the latest patched 4.x, `uuid` to the latest patched 13.x, and Vitest packages to their latest compatible 4.x patch. These should have low application risk; run unit tests and type-check afterward.
* Upgrade `next` only to the npm audit recommended patched release if it remains compatible with the app's Next 16 configuration. Next 16.4.0 is the current audit fix recommendation and is a patch/minor-level update from 16.2.3, but build and route behavior must be verified. Do not use `npm audit fix --force`.
* Update `eslint-config-next` only as needed for its transitive `fast-glob` chain, preferring a compatible Next 16 release. If npm requires a framework major migration, leave that advisory documented rather than forcing it.
* Refresh lockfile transitive packages through targeted `npm install` updates. Avoid unrelated major upgrades and preserve optional platform packages.

## Verification

1. Capture `npm audit --json` counts and direct/transitive package deltas before and after.
2. Run `npm run test:run`, `npm run type-check`, and `npm run build`.
3. Inspect `git diff -- package.json package-lock.json` and `npm ls` for unexpected majors or peer conflicts.
4. Re-run `npm audit --json`; any unfixable advisory must include its package, advisory URL/range, and compatibility reason in this file.

## Result and remaining audit items

The targeted updates removed all critical and moderate findings and reduced high findings from 17 to 5. The remaining five are the `braces` stack exhaustion advisory (GHSA-vfj7-8cjw-p6xm, `<=3.0.3`) and its dependency-chain effects reported against `fast-glob`, `micromatch`, `@next/eslint-plugin-next`, and `eslint-config-next`. `braces` 3.0.3 is the latest published release and npm provides no non-forced fix; the Next lint stack is required by the existing ESLint configuration. Remediating this requires either an upstream patched `braces` release or replacing/migrating the Next ESLint integration, so no unsafe override or framework migration was applied.
