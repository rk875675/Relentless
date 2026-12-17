// Route table for the `road` function. Pure: maps (method, pathname) to a route name.

export type RouteName =
  | "status"
  | "preview"
  | "road"
  | "setup"
  | "event"
  | "finish_setup"
  | "meet_create"
  | "meet_update"
  | "meet_delete"
  | "reflection"
  | "answers"
  | "dev_reset";

export type RouteMatch =
  | { ok: true; route: RouteName; meetId: string | null }
  | { ok: false; status: 404 | 405 };

/** The path after the function name: "/road/meets/abc" -> "meets/abc"; "/road" -> "". */
export function subPathOf(pathname: string): string | null {
  const m = pathname.match(/\/road(?:\/(.*))?$/);
  if (!m) return null;
  return (m[1] ?? "").replace(/\/+$/, "");
}

export function matchRoute(method: string, pathname: string): RouteMatch {
  const sub = subPathOf(pathname);
  if (sub === null) return { ok: false, status: 404 };

  const fixed: Record<string, Partial<Record<string, RouteName>>> = {
    "": { GET: "road" },
    "status": { GET: "status" },
    "preview": { POST: "preview" },
    "setup": { POST: "setup" },
    "event": { POST: "event" },
    "finish-setup": { POST: "finish_setup" },
    "meets": { POST: "meet_create" },
    "answers": { POST: "answers" },
    "dev-reset": { POST: "dev_reset" },
  };
  if (Object.hasOwn(fixed, sub)) {
    const byMethod = fixed[sub];
    const route = Object.hasOwn(byMethod, method) ? byMethod[method] : undefined;
    return route ? { ok: true, route, meetId: null } : { ok: false, status: 405 };
  }

  const parts = sub.split("/");
  if (parts[0] === "meets" && parts.length === 2 && parts[1] !== "") {
    const route = method === "PATCH" ? "meet_update" : method === "DELETE" ? "meet_delete" : null;
    return route ? { ok: true, route, meetId: parts[1] } : { ok: false, status: 405 };
  }
  if (parts[0] === "meets" && parts.length === 3 && parts[1] !== "" && parts[2] === "reflection") {
    return method === "POST"
      ? { ok: true, route: "reflection", meetId: parts[1] }
      : { ok: false, status: 405 };
  }
  return { ok: false, status: 404 };
}
