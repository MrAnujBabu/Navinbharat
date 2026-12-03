// @ts-nocheck -- ported from the source backend function (Deno); see migration-source/supabase/functions
import { createDenoShim } from "./_shared/deno-shim.server";
const { Deno, serve, getHandler } = createDenoShim();
// Placeholder edge function so Supabase recognizes the directory.
// Real logic lives in policies_test.ts (regression test only).
Deno.serve(() => new Response("ok"));


export const handler = getHandler();
