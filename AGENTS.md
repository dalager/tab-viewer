# AGENTS.md

# tab-viewer: Maintainability Playbook

Every source file met the limits below as of 2026-09-29. Keep it that way: a
file that goes past them is a regression to fix before the change is done,
not debt to schedule.

## Gates, cheapest first

1. `npm run lint`: oxlint rejects `complexity` > 12 and `max-depth` > 4.
   This is a **backstop, not the standard**. It is calibrated to catch gross
   regressions (it would have flagged the old 37-branch `App`), and it
   counts differently from the limits below: nested callbacks are scored on
   their own, and `??`/`?.` weigh more. Passing lint does not mean the limits
   are met. Do not tighten it to those numbers; that was tried, and it
   rejected code that is within them.
2. Check every file you touched against the limits below before each commit.
   No tool measures them, so count by hand. This is the standard.
3. `npm test` and `npm run test:e2e` after any refactor. Refactors here have
   changed behavior in small ways (see below) that only the tests caught.

## The limits, and how to count them

- **Limits:** cyclomatic complexity < 9 for `.ts`, < 10 for `.tsx`;
  function length 70 lines (`.ts`) and 120 lines (`.tsx`); no `if` with
  2 or more logical operators in its condition.
- **Callbacks count toward the enclosing hook or component.** A hook's
  complexity is the sum of all its `useCallback`/`useEffect` bodies.
  Extracting helpers inside the hook does not help.
- **Every `??`, `?.`, `&&`, `||` and ternary is a branch.**
  `book?.name ?? null` costs two.
- **Wiring into a big hook can tip it over.** `useAlphaTab` was fine until
  three lines composing a new hook took it to complexity 27: it had been
  just under the limit. Check the files you *wire into*, not only the new
  ones. The fix was the split that was due anyway (`useInstance`,
  `useTransport`, `usePlayerSettings`).
- **Fixing one problem exposes the next.** Expect an over-complex function,
  then an over-long one, then a file whose functions are too complex on
  average, then too many primitive arguments (≥ 30% of arguments are
  primitives, e.g. `string`). Re-check after each step.

## Refactorings that worked here

- **Split hooks by responsibility, not by helper.** `useSongbooks` went from
  complexity 18 to 13 with helpers alone, and came within the limits only
  once history (`useRememberedBooks`), the open book (`useActiveBook`) and
  loading were separate hooks.
- **Move decisions into pure module functions**, which are also easy to unit
  test: `fallbackFor`, `linkOf`, `firstOnlyToggled`, `loadLatest`,
  `withoutImport`.
- **Event handlers with branching become module functions taking a context
  object** (`followPop(ctx)` for Back/Forward). The hook only wires the listener.
- **Split components along their visual sections** (`Toolbar`,
  `SongbookPicker`), with `Pick<Props, ...>` for each section's props.
- **Long prop lists or action tables become builder functions**
  (`toolbarProps(ctx)`, `shortcutActions(ctx)` in `App.tsx`).
- **String-heavy arguments:** use the real type (`URL`, not `string`), or
  group related arguments into one object (`SongContext`).
- **`components/ui/` is generated shadcn code.** Delete components nothing
  imports instead of refactoring them; re-check after any `shadcn add`.

## Behavior traps met while refactoring

- `a === undefined ? b : a` is not `a ?? b`: `null` must still be refused
  (`songbook: null`).
- Keep call sites exact: `fetch(url.href)`, not `fetch(url)`; tests assert
  the argument.
- Skipping a call is behavior: `importFiles([])` clears the import error,
  so keep the `length > 0` guard.
- Keep effect order when moving effects into hooks: selection ref → pending
  bar → persist → address bar → popstate → load piece.

## If asked to go past the limits

- Warn about long-term maintainability and risk.
- Keep changes minimal and reversible.
- Recommend follow-up refactoring.
