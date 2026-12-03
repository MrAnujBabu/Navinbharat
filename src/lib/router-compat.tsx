// Thin react-router-dom compatible API on top of TanStack Router.
// The migrated screens were written against react-router-dom; this keeps their
// call sites (string paths, navigate(-1), location.state) working unchanged.
import {
  forwardRef,
  useCallback,
  useEffect,
  useMemo,
  type AnchorHTMLAttributes,
  type CSSProperties,
  type ReactNode,
} from "react";
import { useParams as useTsParams, useRouter, useRouterState } from "@tanstack/react-router";

export type To = string | { pathname?: string; search?: string; hash?: string };
export interface NavigateOptions {
  replace?: boolean;
  state?: unknown;
  [key: string]: unknown;
}
export type NavigateFunction = (to: To | number, options?: NavigateOptions) => void;
export type NavigationType = "PUSH" | "POP" | "REPLACE";

function toHref(to: To): string {
  let href = typeof to === "string" ? to : `${to.pathname ?? ""}${to.search ?? ""}${to.hash ?? ""}`;
  if (typeof window !== "undefined" && !href.startsWith("/")) {
    const base = window.location.pathname.endsWith("/") ? window.location.pathname : `${window.location.pathname}/`;
    const u = new URL(href || ".", window.location.origin + (href.startsWith("?") || href.startsWith("#") || href === "" ? window.location.pathname : base));
    href = u.pathname + u.search + u.hash;
  }
  return href;
}

let lastAction: NavigationType = "POP";
const subscribed = new WeakSet<object>();
function trackHistory(history: { subscribe: (cb: (o: { action: { type: string } }) => void) => unknown }) {
  if (subscribed.has(history)) return;
  subscribed.add(history);
  history.subscribe(({ action }) => {
    lastAction = action.type === "PUSH" ? "PUSH" : action.type === "REPLACE" ? "REPLACE" : "POP";
  });
}

export function useNavigate(): NavigateFunction {
  const router = useRouter();
  trackHistory(router.history as never);
  return useCallback<NavigateFunction>(
    (to, options) => {
      if (typeof to === "number") {
        router.history.go(to);
        return;
      }
      const href = toHref(to);
      const state = (options?.state !== undefined ? { usr: options.state } : {}) as never;
      if (options?.replace) router.history.replace(href, state);
      else router.history.push(href, state);
    },
    [router],
  );
}

export interface Location {
  pathname: string;
  search: string;
  hash: string;
  state: any;
  key: string;
}

export function useLocation(): Location {
  const loc = useRouterState({ select: (s) => s.location });
  return useMemo(() => {
    const st = (loc.state ?? {}) as { usr?: unknown; key?: string; __TSR_key?: string };
    return {
      pathname: loc.pathname,
      search: loc.searchStr ?? "",
      hash: loc.hash ? `#${loc.hash}` : "",
      state: st.usr ?? null,
      key: st.__TSR_key ?? st.key ?? "default",
    };
  }, [loc]);
}

export function useNavigationType(): NavigationType {
  const router = useRouter();
  trackHistory(router.history as never);
  useRouterState({ select: (s) => s.location.href });
  return lastAction;
}

export function useParams<T extends Record<string, string | undefined> = Record<string, string | undefined>>(): T {
  return useTsParams({ strict: false } as never) as T;
}

type SearchInit = string | URLSearchParams | Record<string, string | string[]> | [string, string][];
type SetSearchParams = (
  next: SearchInit | ((prev: URLSearchParams) => SearchInit),
  options?: NavigateOptions,
) => void;

export function useSearchParams(): [URLSearchParams, SetSearchParams] {
  const { search } = useLocation();
  const navigate = useNavigate();
  const params = useMemo(() => new URLSearchParams(search), [search]);
  const setParams = useCallback<SetSearchParams>(
    (next, options) => {
      const value = typeof next === "function" ? next(new URLSearchParams(window.location.search)) : next;
      const sp = value instanceof URLSearchParams ? value : new URLSearchParams(value as never);
      const qs = sp.toString();
      navigate(`${window.location.pathname}${qs ? `?${qs}` : ""}${window.location.hash}`, options);
    },
    [navigate],
  );
  return [params, setParams];
}

export interface LinkProps extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> {
  to: To;
  replace?: boolean;
  state?: unknown;
}

export const Link = forwardRef<HTMLAnchorElement, LinkProps>(function Link(
  { to, replace, state, onClick, target, ...rest },
  ref,
) {
  const navigate = useNavigate();
  const href = typeof to === "string" ? to : `${to.pathname ?? ""}${to.search ?? ""}${to.hash ?? ""}`;
  return (
    <a
      {...rest}
      ref={ref}
      href={href}
      target={target}
      onClick={(e) => {
        onClick?.(e);
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        if (target && target !== "_self") return;
        if (/^[a-z][a-z0-9+.-]*:/i.test(href)) return;
        e.preventDefault();
        navigate(to, { replace: !!replace, state });
      }}
    />
  );
});

type NavState = { isActive: boolean; isPending: boolean };
export interface NavLinkProps extends Omit<LinkProps, "className" | "style" | "children"> {
  end?: boolean;
  className?: string | ((s: NavState) => string | undefined);
  style?: CSSProperties | ((s: NavState) => CSSProperties | undefined);
  children?: ReactNode | ((s: NavState) => ReactNode);
}

export const NavLink = forwardRef<HTMLAnchorElement, NavLinkProps>(function NavLink(
  { end, className, style, children, to, ...rest },
  ref,
) {
  const { pathname } = useLocation();
  const target = (typeof to === "string" ? to : (to.pathname ?? "")).split(/[?#]/)[0] || "/";
  const isActive = pathname === target || (!end && target !== "/" && pathname.startsWith(`${target}/`));
  const s: NavState = { isActive, isPending: false };
  return (
    <Link
      {...rest}
      ref={ref}
      to={to}
      aria-current={isActive ? "page" : undefined}
      className={typeof className === "function" ? className(s) : className}
      style={typeof style === "function" ? style(s) : style}
    >
      {typeof children === "function" ? children(s) : children}
    </Link>
  );
});

export function Navigate({ to, replace, state }: { to: To; replace?: boolean; state?: unknown }) {
  const navigate = useNavigate();
  useEffect(() => {
    navigate(to, { replace: !!replace, state });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}
