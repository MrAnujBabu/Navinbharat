import re
cfg=open('/dev-server/migration-source/tailwind.config.ts').read()
css=open('/dev-server/migration-source/index.css').read()
colors=cfg[cfg.index('colors: {'):cfg.index('borderRadius')]
lines=[]; stack=[]
for ln in colors.splitlines()[1:]:
    m=re.match(r"\s*'?([\w-]+)'?:\s*\{",ln)
    if m: stack.append(m.group(1)); continue
    if re.match(r'\s*\},?\s*$',ln):
        if stack: stack.pop()
        continue
    m=re.match(r"\s*'?([\w-]+)'?:\s*'([^']+)'",ln)
    if m:
        k=m.group(1); name='-'.join(stack+([] if k=='DEFAULT' else [k]))
        lines.append(f'  --color-{name}: {m.group(2)};')
theme='\n'.join(lines)
css=re.sub(r'@tailwind (base|components|utilities);\n','',css)
head='''/*
 * Tailwind v4 entry: config lives here, with no tailwind.config.js or PostCSS plugin.
 * - Keep every @import in this top block, above @theme and the rest of the file. Install an
 *   npm package before @importing its CSS. Never @import a remote URL (web fonts, CDN CSS): the
 *   build resolves @import from the filesystem. Load those with a <link> in the head() of
 *   src/routes/__root.tsx and name the family in a --font-* token in @theme inline below.
 *
 * Ported from the source app's tailwind.config.ts (Tailwind v3) + src/index.css.
 * Colour tokens stay as HSL triplets (`--primary: 218 65% 38%`) because the migrated
 * components reference them as `hsl(var(--token) / alpha)` in hundreds of places.
 */
@import "tailwindcss" source(none);
@source "../src";
@import "tw-animate-css";

@custom-variant dark (&:is(.dark *));

@theme inline {
'''+theme+'''
  --radius-lg: var(--radius);
  --radius-md: calc(var(--radius) - 2px);
  --radius-sm: calc(var(--radius) - 4px);
  --shadow-2xs: var(--shadow-2xs);
  --shadow-xs: var(--shadow-xs);
  --shadow-sm: var(--shadow-sm);
  --shadow-md: var(--shadow-md);
  --shadow-lg: var(--shadow-lg);
  --shadow-xl: var(--shadow-xl);
  --shadow-2xl: var(--shadow-2xl);
  --spacing-safe: env(safe-area-inset-bottom);
  --spacing-safe-t: env(safe-area-inset-top);
  --spacing-safe-b: env(safe-area-inset-bottom);
  --spacing-safe-l: env(safe-area-inset-left);
  --spacing-safe-r: env(safe-area-inset-right);
}

@theme {
  --font-sans: Poppins, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, "Noto Sans", sans-serif;
  --font-mono: "SF Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace;
  --font-serif: "Crimson Pro", ui-serif, Georgia, Cambria, "Times New Roman", Times, serif;
  --font-display: "Archivo Black", Impact, Haettenschweiler, "Arial Black", sans-serif;
  --text-nav: 11px;
  --text-nav--line-height: 14px;
  --text-display-sm: 2.25rem;
  --text-display-sm--line-height: 1.05;
  --text-display-sm--letter-spacing: -0.02em;
  --text-display-md: 3rem;
  --text-display-md--line-height: 1.02;
  --text-display-md--letter-spacing: -0.022em;
  --text-display-lg: 3.75rem;
  --text-display-lg--line-height: 1;
  --text-display-lg--letter-spacing: -0.025em;
  --text-display-xl: 5rem;
  --text-display-xl--line-height: 0.98;
  --text-display-xl--letter-spacing: -0.028em;
  --animate-accordion-down: accordion-down 0.2s ease-out;
  --animate-accordion-up: accordion-up 0.2s ease-out;
  --animate-fade-in-up: fade-in-up 0.6s cubic-bezier(0.22, 1, 0.36, 1) both;
  --animate-marquee: marquee 30s linear infinite;
  @keyframes accordion-down { from { height: 0; } to { height: var(--radix-accordion-content-height); } }
  @keyframes accordion-up { from { height: var(--radix-accordion-content-height); } to { height: 0; } }
  @keyframes float { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-8px); } }
  @keyframes fade-in-up { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: translateY(0); } }
  @keyframes marquee { from { transform: translateX(0); } to { transform: translateX(-50%); } }
}

/* Tailwind v3 `container: { center, padding: 2rem, screens: { 2xl: 1400px } }` */
@utility container {
  margin-inline: auto;
  padding-inline: 2rem;
  @media (width >= 96rem) {
    max-width: 1400px;
  }
}

/* Tailwind v3 defaults the migrated components rely on. */
@layer base {
  button:not(:disabled),
  [role="button"]:not(:disabled) {
    cursor: pointer;
  }
}

/* ───────────── Source app stylesheet (src/index.css) ───────────── */
'''
open('/dev-server/src/styles.css','w').write(head+css)
print(theme[:600]); print(len(lines))
