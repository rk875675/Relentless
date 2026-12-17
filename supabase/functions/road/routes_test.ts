import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { matchRoute, subPathOf } from "./routes.ts";

const ID = "7d2f8e0a-1b3c-4d5e-8f90-123456789abc";

Deno.test("subPathOf handles the function prefix and trailing slashes", () => {
  assertEquals(subPathOf("/road"), "");
  assertEquals(subPathOf("/road/"), "");
  assertEquals(subPathOf("/functions/v1/road"), "");
  assertEquals(subPathOf("/functions/v1/road/status"), "status");
  assertEquals(subPathOf("/road/meets/abc/reflection/"), "meets/abc/reflection");
  assertEquals(subPathOf("/other"), null);
});

Deno.test("matchRoute: every route", () => {
  const ok = (m: string, p: string) => matchRoute(m, p);
  assertEquals(ok("GET", "/road"), { ok: true, route: "road", meetId: null });
  assertEquals(ok("GET", "/road/status"), { ok: true, route: "status", meetId: null });
  assertEquals(ok("POST", "/road/preview"), { ok: true, route: "preview", meetId: null });
  assertEquals(ok("POST", "/road/setup"), { ok: true, route: "setup", meetId: null });
  assertEquals(ok("POST", "/road/event"), { ok: true, route: "event", meetId: null });
  assertEquals(ok("POST", "/road/finish-setup"), { ok: true, route: "finish_setup", meetId: null });
  assertEquals(ok("POST", "/road/meets"), { ok: true, route: "meet_create", meetId: null });
  assertEquals(ok("PATCH", `/road/meets/${ID}`), { ok: true, route: "meet_update", meetId: ID });
  assertEquals(ok("DELETE", `/road/meets/${ID}`), { ok: true, route: "meet_delete", meetId: ID });
  assertEquals(ok("POST", `/road/meets/${ID}/reflection`), { ok: true, route: "reflection", meetId: ID });
  assertEquals(ok("POST", "/road/answers"), { ok: true, route: "answers", meetId: null });
  assertEquals(ok("POST", "/road/dev-reset"), { ok: true, route: "dev_reset", meetId: null });
});

Deno.test("matchRoute: wrong method -> 405, unknown path -> 404", () => {
  assertEquals(matchRoute("POST", "/road"), { ok: false, status: 405 });
  assertEquals(matchRoute("GET", "/road/setup"), { ok: false, status: 405 });
  assertEquals(matchRoute("PUT", "/road/meets"), { ok: false, status: 405 });
  assertEquals(matchRoute("GET", `/road/meets/${ID}`), { ok: false, status: 405 });
  assertEquals(matchRoute("GET", `/road/meets/${ID}/reflection`), { ok: false, status: 405 });
  assertEquals(matchRoute("GET", "/road/nope"), { ok: false, status: 404 });
  assertEquals(matchRoute("GET", `/road/meets/${ID}/other`), { ok: false, status: 404 });
  assertEquals(matchRoute("GET", "/road/meets/a/b/c"), { ok: false, status: 404 });
  assertEquals(matchRoute("GET", "/other"), { ok: false, status: 404 });
  assertEquals(matchRoute("GET", "/road/constructor"), { ok: false, status: 404 }); // no prototype keys
});
