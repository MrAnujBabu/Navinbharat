import re, os, json, subprocess, pathlib
P='/dev-server'; MS=P+'/migration-source'
app=open(MS+'/App.tsx').read()

# ---------- 1. codemods over src ----------
for root,_,files in os.walk(P+'/src'):
    if '/routes' in root or '/integrations/supabase' in root and False: pass
    for f in files:
        if not f.endswith(('.ts','.tsx')): continue
        p=os.path.join(root,f)
        if '/src/routes/' in p or '/src/app/' in p: continue
        s=open(p).read(); o=s
        s=re.sub(r'''from\s+(['"])react-router-dom\1''', 'from "@/lib/router-compat"', s)
        s=re.sub(r'''(['"])((?:\.\./|\./|@/)+)pages/''', lambda m: m.group(1)+m.group(2)+'screens/', s)
        s=s.replace('outline-none','outline-hidden')
        # bare `ring` utility was 3px in Tailwind v3
        if 'className' in s or 'cva(' in s or '/components/ui/' in p:
            s=re.sub(r'''(?<=[\s"'`:])ring(?=[\s"'`])(?=[^\n]*)''', lambda m:'ring-3', s) if False else s
        if s!=o: open(p,'w').write(s)

# helmet -> React 19 native head hoisting
p=P+'/src/screens/ExamLanding.tsx'; s=open(p).read()
s=re.sub(r'import \{ Helmet \} from "react-helmet-async";\n','',s).replace('<Helmet>','<>').replace('</Helmet>','</>')
open(p,'w').write(s)

# ---------- 2. guards ----------
g0=app.index('const PageLoader = memo'); g1=app.index('const App = () =>')
region=app[g0:g1]
idle_start=region.index('// Fire warm-route prefetch'); idle_end=region.index('PageLoader.displayName')
idle=region[idle_start:idle_end]
guards=region[:idle_start]+region[idle_end:]
guards=guards.replace('const PageLoader =','export const PageLoader =').replace('const PublicRoute =','export const PublicRoute =').replace('const ProtectedRoute =','export const ProtectedRoute =').replace('const AdminRoute =','export const AdminRoute =')
os.makedirs(P+'/src/components/routing',exist_ok=True)
open(P+'/src/components/routing/guards.tsx','w').write('''// Route guards carried over from the source app's App.tsx.
import { memo, useState, useEffect, forwardRef } from "react";
import { Navigate, useLocation } from "@/lib/router-compat";
import { useAuth } from "@/contexts/AuthContext";
import { isNativeShellAtBoot, shouldWaitForNativeHome } from "@/lib/native/homeBootstrap";
import BrandMark from "@/components/brand/BrandMark";

'''+guards)

# ---------- 3. AppShell ----------
s=app
a=s.index('// Eager imports'); b=s.index('// Lazy-load ChatWidget')
s=s[:a]+'import PaymentResume from "./hooks/usePaymentResume";\nconst NotFound = lazyWithRetry(() => import("./screens/NotFound"));\n'+s[b:]
g0=s.index('const PageLoader = memo'); g1=s.index('const App = () =>')
s=s[:g0]+idle+'\n'+s[g1:]
r0=s.index('<Routes>'); r1=s.index('</Routes>')+len('</Routes>')
s=s[:r0]+'{children}'+s[r1:]
s=s.replace('const App = () => (','const App = ({ children }: { children: ReactNode }) => (')
s=s.replace('<BrowserRouter>','<>').replace('</BrowserRouter>','</>').replace('<HelmetProvider>','').replace('</HelmetProvider>','')
s=s.replace('import { HelmetProvider } from "react-helmet-async";\n','')
s=re.sub(r'import \{ BrowserRouter[^\n]*\n','import { useLocation } from "@/lib/router-compat";\nimport type { ReactNode } from "react";\nimport "@/app/boot";\n',s)
s=re.sub(r'''from "\./''','from "@/',s); s=re.sub(r'''import\("\./''','import("@/',s)
s=s.replace('import { memo, useState, useEffect, Suspense, forwardRef } from "react";','import { useState, useEffect, Suspense } from "react";')
s=s.replace('export default App;','export { NotFound };\nexport default App;')
os.makedirs(P+'/src/app',exist_ok=True)
open(P+'/src/app/AppShell.tsx','w').write('// App shell (providers + global widgets) carried over from the source App.tsx.\n// Client-only: loaded lazily from src/routes/__root.tsx.\n'+s)

# ---------- 4. boot ----------
m=open(MS+'/main.tsx').read()
pre=m[:m.index('import { StrictMode }')]
idle_part=m[m.index('// Defer ALL non-critical boot work'):]
boot=pre+'''import "@fontsource/libre-baskerville/400.css";
import "@fontsource/libre-baskerville/700.css";
import "@fontsource/ibm-plex-sans/400.css";
import "@fontsource/ibm-plex-sans/500.css";
import "@fontsource/ibm-plex-sans/600.css";
import { initNativeDebug } from "@/lib/nativeDebug";

initNativeDebug();
import("@/lib/crashShield").then((m) => m.initCrashShield()).catch(() => {});

'''+idle_part
boot=re.sub(r'''import\("\./''','import("@/',boot)
open(P+'/src/app/boot.ts','w').write('// Client boot side effects carried over from the source main.tsx (browser only).\n'+boot)

# ---------- 5. routes ----------
routes=[]
for mm in re.finditer(r'<Route path="([^"]+)" element=\{(.*)\} />',app):
    routes.append((mm.group(1),mm.group(2)))
paths=[r[0] for r in routes if r[0]!='*']
def fname(path):
    if path=='/': return 'index'
    segs=[('$'+x[1:] if x.startswith(':') else x) for x in path.strip('/').split('/')]
    base='.'.join(segs)
    if any(o!=path and o.startswith(path.rstrip('/')+'/') for o in paths): base+='.index'
    return base
def rid(path): return re.sub(r':(\w+)',r'$\1',path)
def title(path):
    if path=='/': return 'Naveen Bharat — NEET preparation, live classes and tests'
    t=' '.join(w.capitalize() for w in re.sub(r'/:\w+','',path).strip('/').replace('/',' ').replace('-',' ').split())
    return t+' — Naveen Bharat'
os.makedirs(P+'/src/routes',exist_ok=True)
out=[]
for path,el in routes:
    if path in ('*','/index'): continue
    fn=P+'/src/routes/'+fname(path)+'.tsx'
    red=re.match(r'<Navigate to="([^"]+)" replace />',el)
    if red:
        code=f'''import {{ createFileRoute, redirect }} from "@tanstack/react-router";

export const Route = createFileRoute("{rid(path)}")({{
  beforeLoad: () => {{
    throw redirect({{ to: "{red.group(1)}", replace: true }});
  }},
}});
'''
    else:
        comp=re.findall(r'<([A-Z]\w+) />',el)[-1]
        guard=re.match(r'<(PublicRoute|ProtectedRoute|AdminRoute) element=\{',el)
        eb=re.search(r'<ErrorBoundary fallbackTitle="([^"]+)">',el)
        inner='<Screen />'
        imports=['import { createFileRoute } from "@tanstack/react-router";','import { lazyWithRetry } from "@/lib/lazyWithRetry";']
        if eb:
            inner=f'<ErrorBoundary fallbackTitle="{eb.group(1)}">{inner}</ErrorBoundary>'
            imports.append('import ErrorBoundary from "@/components/ErrorBoundary";')
        if guard:
            inner=f'<{guard.group(1)} element={{{inner}}} />'
            imports.append(f'import {{ {guard.group(1)} }} from "@/components/routing/guards";')
        t=title(path); private = bool(guard and guard.group(1)!='PublicRoute') or path.startswith(('/admin','/debug'))
        desc='Naveen Bharat — live classes, lessons, tests and doubt solving for NEET in one app.'
        meta=[f'{{ title: "{t}" }}',f'{{ name: "description", content: "{desc}" }}',f'{{ property: "og:title", content: "{t}" }}',f'{{ property: "og:description", content: "{desc}" }}','{ property: "og:type", content: "website" }','{ name: "twitter:card", content: "summary" }']
        if private: meta.append('{ name: "robots", content: "noindex" }')
        metas=',\n      '.join(meta)
        code='\n'.join(imports)+f'''

const Screen = lazyWithRetry(() => import("@/screens/{comp}"));

export const Route = createFileRoute("{rid(path)}")({{
  head: () => ({{
    meta: [
      {metas},
    ],
  }}),
  component: Page,
}});

function Page() {{
  return {inner};
}}
'''
    open(fn,'w').write(code); out.append(os.path.basename(fn))
print(len(out),'route files'); print(out)
