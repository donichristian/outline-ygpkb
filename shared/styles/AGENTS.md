# shared/styles/ — design tokens and style primitives

Seven files imported by ~215 app files. Single source for breakpoints, theme
colors, z-index depths, global CSS, and common style mixins.

## Structure

- `index.ts` — public barrel: `s()`, `hover`, `ellipsis`, `hideScrollbars`,
  `borderRadius`, `hairline`, `extraArea`, `truncateMultiline`, plus
  `breakpoints` and `depths`
- `theme.ts` — colors, spacing, font sizes, and the styled-components theme
- `breakpoint.ts` — `breakpoints` map and the `breakpoint(gte, lt?)` tagged template
- `depths.ts` — named z-index layers (`modal`, `menu`, `tooltip`, …)
- `globals.ts` — `createGlobalStyle` reset, CSS variables, print/static-HTML rules
- `normalize.ts` — CSS normalization
- `breakpoint.test.ts` — colocated tests

## Where to look

| Task | Location |
|------|----------|
| Responsive styles | `breakpoint.ts` — `breakpoint("tablet", "desktop")` |
| Theme color/spacing | `theme.ts` — read via `s("text")` |
| Z-index | `depths.ts` — use a named layer |
| Global CSS/variables | `globals.ts` |
| Shared mixins | `index.ts` |

## Conventions

- Access theme values through `s("key")`; do not read `props.theme` ad hoc.
- Media queries use `breakpoint()`, which converts px to em at a 16px base.
- Pick a `depths` entry instead of a raw z-index; layers are ordered deliberately.
- Theme values are typed by styled-components' `DefaultTheme`; extend the theme
  type when adding a token.
- Keep `normalize.ts` generic; app-specific CSS belongs in `globals.ts`.

## Anti-patterns

- Do not hard-code breakpoint pixel values in components.
- Do not add raw `z-index: 9999`; add or reuse a depth.
- Do not duplicate colors or spacing already in `theme.ts`.
- Do not import `globals.ts` outside the app root; it is a single global style.
