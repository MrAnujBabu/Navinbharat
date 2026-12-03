import os, re, glob
SRC='/dev-server/migration-source/supabase/functions'; OUT='/dev-server/src/lib/functions'
os.makedirs(OUT+'/_shared',exist_ok=True)
def rewrite(s, shared):
    s=re.sub(r'''(['"])(?:npm:|https://esm\.sh/)@supabase/supabase-js@[\d.]+(/cors)?\1''', lambda m: f'"@supabase/supabase-js{m.group(2) or ""}"', s)
    s=re.sub(r'''(['"])https://esm\.sh/notion-client@[\d.]+\1''','"notion-client"',s)
    s=re.sub(r'''^import \{[^}]*\} from ['"]https://deno\.land/std@[\d.]+/http/server\.ts['"];?\n''','',s,flags=re.M)
    pre = './' if shared else './_shared/'
    s=re.sub(r'''(['"])(?:\.\./_shared/|\./)([\w-]+)\.ts\1''', lambda m: f'"{pre}{m.group(2)}.server"', s)
    return s
names=[]
for d in sorted(os.listdir(SRC)):
    p=os.path.join(SRC,d)
    if not os.path.isdir(p): continue
    if d=='_shared':
        for f in sorted(os.listdir(p)):
            if f.endswith('_test.ts') or not f.endswith('.ts'): continue
            s=rewrite(open(os.path.join(p,f)).read(), True)
            open(f'{OUT}/_shared/{f[:-3]}.server.ts','w').write('// @ts-nocheck -- ported from the source backend function (Deno); see migration-source/supabase/functions\nimport { Deno } from "./deno-shim.server";\n'+s)
        continue
    f=os.path.join(p,'index.ts')
    if not os.path.exists(f): continue
    extra=[x for x in os.listdir(p) if x.endswith('.ts') and x!='index.ts' and not x.endswith('_test.ts')]
    if extra: print('EXTRA',d,extra)
    s=rewrite(open(f).read(), False)
    open(f'{OUT}/{d}.server.ts','w').write('// @ts-nocheck -- ported from the source backend function (Deno); see migration-source/supabase/functions\nimport { createDenoShim } from "./_shared/deno-shim.server";\nconst { Deno, serve, getHandler } = createDenoShim();\n'+s+'\n\nexport const handler = getHandler();\n')
    names.append(d)
open(OUT+'/_shared/deno-shim.server.ts','w').write('''// Minimal Deno compatibility for backend functions ported from the source project.
type Handler = (req: Request) => Response | Promise<Response>;

const env = {
  get(key: string): string | undefined {
    const v = process.env[key];
    if (v !== undefined && v !== "") return v;
    // The source functions read the legacy anon key name.
    if (key === "SUPABASE_ANON_KEY") return process.env["SUPABASE_PUBLISHABLE_KEY"];
    return undefined;
  },
};

export const Deno = { env };

export function createDenoShim() {
  let handler: Handler | undefined;
  const serve = (a: unknown, b?: unknown) => {
    handler = (typeof a === "function" ? a : b) as Handler;
  };
  return {
    Deno: { env, serve },
    serve,
    getHandler: (): Handler => (req) => {
      if (!handler) return new Response("Function not initialised", { status: 500 });
      return handler(req);
    },
  };
}
''')
reg='// Registry of backend functions ported from the source project. Each loads on first use.\ntype Mod = { handler: (req: Request) => Response | Promise<Response> };\n\nconst registry: Record<string, () => Promise<Mod>> = {\n'
for n in names: reg+=f'  "{n}": () => import("./{n}.server"),\n'
reg+='''};

/** Functions called by outside services (payment provider webhooks, scheduler). */
export const PUBLIC_FUNCTIONS = new Set(["razorpay-webhook", "razorpay-refund-webhook", "settle-pending-payments"]);

export async function runFunction(name: string, request: Request): Promise<Response> {
  const load = registry[name];
  if (!load) return Response.json({ error: "Function not found" }, { status: 404 });
  try {
    const mod = await load();
    return await mod.handler(request);
  } catch (err) {
    console.error(`[functions/${name}]`, err);
    return Response.json({ error: "Internal error" }, { status: 500 });
  }
}
'''
open(OUT+'/registry.server.ts','w').write(reg)
print(len(names),'functions')
