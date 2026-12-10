import assert from "node:assert/strict";
import { test } from "node:test";
import { SEPARATOR, arrange, dropTarget, moveTo } from "../shared/order";
import {
  NO_SERVICE,
  buildRows,
  errorLogQuery,
  errorRatio,
  errorsRising,
  groupErrors,
  hourlySlots,
  isProductionName,
  monitorKey,
  productionVariants,
  projectKeys,
  serviceKey,
  sortMonitors,
  stateOf,
} from "../shared/health";
import { defaultSettings, invalidMapLines, onReadsChange, readsKey, servicesFor } from "../shared/settings";
import { countsByService, timeseries, toMonitor, toMonitors, totalCount } from "../server/datadog";
import { DEFAULT_SITE, Health } from "../server/health";
import { overviewSchema, reportSchema } from "../shared/rpc";
import { createPup, exec, explain, resolveOrg, type Pup } from "../server/pup";

const monitor = (name: string, tags: string[], state = "Alert", muted = false) => ({ id: 1, name, tags, state, since: null, muted });

test("services come from the map, else the project name", () => {
  assert.deepEqual(servicesFor("checkout", []), ["checkout"]);
  assert.deepEqual(servicesFor("checkout", ["search = x", " checkout = a, b ,, "]), ["a", "b"]);
  assert.deepEqual(invalidMapLines(["a = b", "nope", "c =", ""]), ["nope", "c ="]);
  assert.deepEqual(projectKeys(["billing", "billing-prd", "billing-sbx"]), ["billing", "billing-sbx"]);
});

test("a monitor's row: service tag, else a service-like word of its title; non-production environments apart", () => {
  assert.equal(monitorKey(monitor("x", ["service:checkout-prd", "env:prod"])), "checkout");
  assert.equal(monitorKey(monitor("billing-prd panic", [])), "billing");
  assert.equal(monitorKey(monitor("billing-sbx panic", [])), "billing-sbx");
  assert.equal(monitorKey(monitor("x", ["service:checkout", "env:sandbox"])), "checkout-sbx");
  assert.equal(monitorKey(monitor("x", ["service:payments-api-sandbox"])), "payments-api-sbx");
  assert.equal(monitorKey(monitor("x", ["service:checkout", "env:homolog"])), "checkout-hml");
  assert.equal(monitorKey(monitor("x", ["service:checkout", "env:staging"])), "checkout-stg");
  assert.equal(monitorKey(monitor("x", ["service:checkout", "env:qa"])), "checkout-qa");
  assert.equal(monitorKey(monitor("x", ["service:notifier-sbx", "env:sandbox"])), "notifier-sbx");
  assert.equal(monitorKey(monitor("[Error Tracking] New issue", [])), NO_SERVICE);
  assert.equal(monitorKey(monitor("Crash-Free Session Rate is low", [])), NO_SERVICE);
});

test("rows: attention first, production before the rest, errors joined across name variants", () => {
  const now = new Map([["checkout-prd", 300], ["payments-api-prod", 50], ["notifier-sbx", 5], ["search-prod", 40]]);
  const yesterday = new Map([["checkout-prd", 100], ["payments-api-prod", 60], ["search-prod", 10]]);
  const rows = buildRows(
    [
      monitor("p95", ["service:billing", "env:prod"], "Alert"),
      monitor("ok", ["service:checkout"], "OK"),
      monitor("q", ["service:notifier-sbx"], "Warn"),
      monitor("[Error Tracking] New issue", ["env:prod"], "Alert"),
    ],
    now,
    yesterday,
  );
  assert.deepEqual(rows.map((row) => [row.key, row.attention, row.production]), [
    ["billing", true, true],
    ["checkout", true, true],
    ["search", true, true],
    ["notifier-sbx", true, false],
    ["payments-api", false, true],
  ]);
  const checkout = rows.find((row) => row.key === "checkout");
  assert.deepEqual([checkout?.errorsLastHour, checkout?.errorsYesterday, checkout?.state], [300, 100, "ok"]);
  assert.equal(rows[0]?.top?.name, "p95");
  assert.ok(errorsRising(25, 0) && !errorsRising(19, 0) && !errorsRising(30, 20) && errorsRising(40, 20));
});

test("state counts only unmuted Alert and Warn; the list drops OK and puts muted last", () => {
  assert.deepEqual(stateOf([monitor("a", [], "Alert", true), monitor("b", [], "Warn"), monitor("c", [], "No Data")]), { state: "warn", alerts: 0, warnings: 1 });
  assert.equal(stateOf([monitor("a", [], "Alert")]).state, "alert");
  assert.equal(stateOf([]).state, "ok");
  const sorted = sortMonitors([monitor("muted", [], "Alert", true), monitor("ok", [], "OK"), monitor("warn", [], "Warn"), monitor("alert", [], "Alert")]);
  assert.deepEqual(sorted.map((m) => m.name), ["alert", "warn", "muted"]);
});

test("hourly buckets land in their slot, oldest first, missing hours are 0", () => {
  const now = Date.parse("2026-12-10T15:30:00Z");
  const slots = hourlySlots([{ time: "2026-12-10T15:00:00.000Z", value: 4 }, { time: "2026-12-10T13:00:00.000Z", value: 2 }, { time: "2026-12-08T13:00:00.000Z", value: 9 }], 24, now);
  assert.equal(slots.length, 24);
  assert.equal(slots[23], 4);
  assert.equal(slots[21], 2);
  assert.equal(slots.reduce((a, b) => a + b, 0), 6);
});

test("muted means an active downtime or a silenced scope", () => {
  assert.equal(toMonitor({ id: 1, matching_downtimes: [{ active: true }] }).muted, true);
  assert.equal(toMonitor({ id: 1, options: { silenced: { "*": null } } }).muted, true);
  assert.equal(toMonitor({ id: 1, matching_downtimes: [{ active: false }], options: { silenced: {} } }).muted, false);
});

test("pup failures become reasons the user can act on", () => {
  assert.equal(explain(Object.assign(new Error("spawn pup ENOENT"), {})), "pup not found on the daemon's PATH");
  assert.match(explain(Object.assign(new Error("exit 1"), { stderr: "Error: no tokens found — run 'pup auth login' first" })), /not logged in/);
  assert.match(explain(Object.assign(new Error("Command failed"), { killed: true, signal: "SIGTERM" })), /keyring/);
});

test("pup calls run one at a time, with the session and without the envelope", async () => {
  let running = 0;
  let most = 0;
  const seen: string[][] = [];
  const pup = createPup("acme", async (_command, args) => {
    seen.push(args);
    most = Math.max(most, ++running);
    await new Promise((resolve) => setTimeout(resolve, 5));
    running--;
    if (args.includes("bad")) throw new Error("exit 1");
    return { stdout: "{}" };
  });
  const results = await Promise.allSettled([pup(["a"]), pup(["bad"]), pup(["c"])]);
  assert.equal(most, 1);
  assert.deepEqual(results.map((r) => r.status), ["fulfilled", "rejected", "fulfilled"]);
  assert.deepEqual(seen[0], ["--org", "acme", "a", "--no-envelope"]);
});

function fakePup(fail: Record<string, string> = {}) {
  const calls: string[][] = [];
  const pup: Pup = async (args) => {
    calls.push(args);
    const command = args.slice(0, 2).join(" ");
    if (fail[command]) throw new Error(fail[command]);
    if (command === "auth status") return { site: "datadoghq.eu" };
    if (command === "monitors list")
      return [
        { id: 7, name: "checkout p95", tags: ["service:checkout"], overall_state: "Alert", overall_state_modified: "2026-12-10T15:00:00Z" },
        { id: 8, name: "other", tags: ["service:search"], overall_state: "Warn" },
        { id: 9, name: "checkout ok", tags: ["service:checkout-prd"], overall_state: "OK" },
      ];
    if (args.includes("--group-by")) return { data: { buckets: [] } };
    if (args.includes("--interval")) return { data: { buckets: [{ computes: { c0: [{ time: new Date().toISOString(), value: 3 }] } }] } };
    return { data: { buckets: [{ computes: { c0: args.includes("25h") ? 10 : 30 } }] } };
  };
  return { pup, calls };
}

test("a report joins the row's monitors and error logs, with Datadog links", async () => {
  const { pup } = fakePup();
  const report = await new Health(defaultSettings, pup).report("checkout");
  assert.equal(report.state, "alert");
  assert.deepEqual(report.monitors?.map((m) => [m.id, m.url]), [[7, "https://datadoghq.eu/monitors/7"]]);
  assert.deepEqual([report.logs?.lastHour, report.logs?.sameHourYesterday, report.logs?.hourly.at(-1)], [30, 10, 3]);
  assert.ok(report.services.includes("checkout-prd"));
  assert.ok(report.links.logs?.includes(encodeURIComponent(errorLogQuery(report.services))));
  assert.deepEqual(report.errors, []);
  assert.doesNotThrow(() => reportSchema.parse(report));
});

test("the overview lists every service; one monitor list serves the overview and reports until force", async () => {
  const { pup, calls } = fakePup();
  const health = new Health(defaultSettings, pup);
  const overview = await health.overview();
  assert.doesNotThrow(() => overviewSchema.parse(overview));
  assert.deepEqual(overview.rows.map((row) => row.key), ["checkout", "search"]);
  await health.report("checkout");
  const lists = () => calls.filter((args) => args[0] === "monitors").length;
  assert.equal(lists(), 1);
  await health.overview(true);
  assert.equal(lists(), 2);
});

test("a failing part is reported and the rest still shows", async () => {
  const { pup } = fakePup({ "logs aggregate": "the pup login lacks permission for this data" });
  const health = new Health(defaultSettings, pup);
  const report = await health.report("checkout");
  assert.equal(report.logs, null);
  assert.equal(report.state, "alert");
  assert.deepEqual(report.errors, ["logs: the pup login lacks permission for this data"]);
  const overview = await health.overview();
  assert.equal(overview.rows[0]?.errorsLastHour, null);
  assert.equal(overview.errors.length, 2);
});

test("a failed monitor list is not cached", async () => {
  let fail = true;
  const pup: Pup = async (args) => {
    if (args[0] === "monitors" && fail) throw new Error("boom");
    return args[0] === "monitors" ? [] : {};
  };
  const health = new Health(defaultSettings, pup);
  assert.equal((await health.overview()).errors.length, 1);
  fail = false;
  assert.deepEqual((await health.overview(true)).errors, []);
});

test("after a timeout, queued calls fail at once instead of each waiting", async () => {
  let runs = 0;
  const pup = createPup("", async () => {
    runs++;
    throw Object.assign(new Error("pup exited with timeout"), { killed: true });
  });
  const results = await Promise.allSettled([pup(["a"]), pup(["b"]), pup(["c"])]);
  assert.equal(runs, 1);
  assert.ok(results.every((r) => r.status === "rejected" && /keyring/.test(String(r.reason))));
});

test("one cause of several failures reads once", () => {
  assert.equal(groupErrors(["monitors: locked", "logs: locked", "site: other"]), "monitors, logs: locked; site: other");
});

test("without a session in the settings, pup's only session is used", async () => {
  const one = async () => ({ stdout: JSON.stringify([{ org: "acme" }]) });
  const two = async () => ({ stdout: JSON.stringify([{ org: "a" }, { org: "b" }]) });
  assert.equal(await resolveOrg("", one), "acme");
  assert.equal(await resolveOrg("", two), "");
  assert.equal(await resolveOrg("set", one), "set");
  assert.equal(await resolveOrg("", async () => Promise.reject(new Error("x"))), "");
});

test("environment conventions: production names, spellings folded into one key", () => {
  assert.ok(isProductionName("checkout-prd") && isProductionName("env.production") && isProductionName("prod"));
  assert.ok(!isProductionName("product-search") && !isProductionName("checkout-sbx"));
  assert.equal(serviceKey("search_prod"), "search");
  assert.equal(serviceKey("search.sandbox"), "search-sbx");
  assert.equal(serviceKey("search-homolog"), "search-hml");
  assert.equal(serviceKey("search-staging"), "search-stg");
  assert.deepEqual(productionVariants("search"), ["search", "search-prd", "search-prod", "search-production"]);
});

test("error ratio needs a count from yesterday", () => {
  assert.equal(errorRatio(30, 10), 3);
  assert.equal(errorRatio(30, 0), null);
  assert.equal(errorRatio(null, 10), null);
});

test("unreadable monitors give unknown rows; a monitor env tag makes a row production", () => {
  const rows = buildRows(null, new Map([["notifier", 3]]), null);
  assert.deepEqual(rows.map((row) => [row.key, row.state, row.errorsLastHour, row.errorsYesterday, row.production]), [["notifier", "unknown", 3, null, false]]);
  const tagged = buildRows([monitor("x", ["service:notifier", "env:production"], "OK")], null, null);
  assert.equal(tagged[0]?.production, true);
  assert.equal(tagged[0]?.top, null);
  const byErrors = buildRows(null, new Map([["a-prd", 1], ["b-prd", 5], ["c-prd", 5]]), null);
  assert.deepEqual(byErrors.map((row) => row.key), ["b", "c", "a"]);
});

test("an error without a label reads as is", () => {
  assert.equal(groupErrors(["boom", "logs: x"]), "boom; logs: x");
});

test("Datadog answers: monitor defaults, counts, grouped counts and series", () => {
  assert.deepEqual(toMonitor({ id: 4 }), { id: 4, name: "4", tags: [], state: "Unknown", since: null, muted: false });
  assert.deepEqual(toMonitors({ errors: ["x"] }), []);
  assert.equal(toMonitors([{ id: 1 }]).length, 1);
  assert.equal(totalCount({}), 0);
  assert.equal(totalCount({ data: { buckets: [{ computes: { c0: 12 } }] } }), 12);
  const grouped = countsByService({
    data: { buckets: [{ by: { service: "search" }, computes: { c0: 4 } }, { by: { service: 7 }, computes: { c0: 1 } }, { by: { service: "x" }, computes: {} }] },
  });
  assert.deepEqual([...grouped], [["search", 4]]);
  assert.deepEqual(timeseries({ data: { buckets: [{ computes: { c0: 3 } }] } }), []);
  assert.deepEqual(timeseries({ data: { buckets: [{ computes: { c0: [{ time: "t", value: 1 }] } }] } }), [{ time: "t", value: 1 }]);
});

test("the overview counts errors per service from the grouped answer", async () => {
  const pup: Pup = async (args) => {
    if (args[0] === "monitors") return [];
    return { data: { buckets: [{ by: { service: args.includes("25h") ? "search-prd" : "search-prod" }, computes: { c0: args.includes("25h") ? 10 : 40 } }] } };
  };
  const overview = await new Health(defaultSettings, pup).overview();
  assert.deepEqual(overview.rows.map((row) => [row.key, row.errorsLastHour, row.errorsYesterday, row.attention]), [["search", 40, 10, true]]);
});

test("new settings or login clear the cache", async () => {
  const first = fakePup();
  const second = fakePup();
  const health = new Health(defaultSettings, first.pup);
  await health.overview();
  health.configure({ ...defaultSettings, refreshMinutes: 10 }, second.pup);
  await health.overview();
  assert.equal(second.calls.filter((args) => args[0] === "monitors").length, 1);
});

test("links fall back to the default site when pup cannot tell it", async () => {
  const { pup } = fakePup({ "auth status": "locked" });
  const report = await new Health(defaultSettings, pup).report("checkout");
  assert.ok(report.links.monitors.startsWith(`https://${DEFAULT_SITE}/monitors/manage?q=checkout`));
  const empty: Pup = async (args) => (args[0] === "auth" ? {} : args[0] === "monitors" ? [] : {});
  assert.ok((await new Health(defaultSettings, empty).report("checkout")).links.monitors.startsWith(`https://${DEFAULT_SITE}/`));
});

test("more pup failures become reasons the user can act on", () => {
  assert.match(explain(Object.assign(new Error("exit 1"), { stderr: "HTTP 403 Forbidden" })), /lacks permission/);
  assert.match(explain(Object.assign(new Error("exit 1"), { stderr: "429 Too Many Requests" })), /rate limit/);
  assert.match(explain(new SyntaxError("Unexpected token")), /not JSON/);
  assert.equal(explain(Object.assign(new Error("exit 2"), { stderr: "warning: x\nError: bad flag --foo\n" })), "Error: bad flag --foo");
  assert.equal(explain(new Error("exit 2")), "exit 2");
  assert.equal(explain("plain"), "plain");
});

test("the process runner returns stdout and reports exits, missing commands and timeouts", async () => {
  const node = process.execPath;
  assert.deepEqual(await exec(node, ["-e", "process.stdout.write('{\"a\":1}')"]), { stdout: '{"a":1}' });
  await assert.rejects(exec(node, ["-e", "process.stderr.write('Error: nope'); process.exit(3)"]), (error: Error & { stderr?: string }) => {
    assert.equal(error.message, "pup exited with code 3");
    assert.equal(error.stderr, "Error: nope");
    return true;
  });
  await assert.rejects(exec("paseo-monitor-missing-command", []), /ENOENT/);
  await assert.rejects(exec(node, ["-e", "setTimeout(() => {}, 10000)"], 200), (error: Error & { killed?: boolean }) => {
    assert.equal(error.message, "pup exited with timeout");
    assert.equal(error.killed, true);
    return true;
  });
});

test("the cool-down ends and pup is called again", async () => {
  let runs = 0;
  const pup = createPup("", async () => {
    runs++;
    if (runs === 1) throw Object.assign(new Error("pup exited with timeout"), { killed: true });
    return { stdout: "[]" };
  }, 20);
  await assert.rejects(pup(["a"]));
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.deepEqual(await pup(["b"]), []);
  assert.equal(runs, 2);
});

test("the saved order puts followed services first and folds the rest, new ones alphabetically", () => {
  const keys = ["search", "billing", "checkout", "notifier"];
  assert.deepEqual(arrange(keys, []), { pinned: [], others: ["billing", "checkout", "notifier", "search"] });
  assert.deepEqual(arrange(keys, ["checkout", "gone", SEPARATOR, "search"]), { pinned: ["checkout"], others: ["search", "billing", "notifier"] });
  assert.deepEqual(arrange(keys, ["notifier", "billing"]), { pinned: ["notifier", "billing"], others: ["checkout", "search"] });
});

test("moving a service or the separator keeps saved services that have no data right now", () => {
  const keys = ["billing", "checkout", "search"];
  assert.deepEqual(moveTo(keys, [], "search", SEPARATOR), ["search", SEPARATOR, "billing", "checkout"]);
  assert.deepEqual(moveTo(keys, ["search", SEPARATOR], SEPARATOR, null), ["search", "billing", "checkout", SEPARATOR]);
  assert.deepEqual(moveTo(["billing"], ["gone", SEPARATOR], "billing", "gone"), ["billing", "gone", SEPARATOR]);
});

test("a dropped line lands before the line it moved to, or at the end", () => {
  const shown = ["checkout", SEPARATOR, "billing", "search"];
  assert.equal(dropTarget(shown, "search", -3, null), "checkout");
  assert.equal(dropTarget(shown, "checkout", 1, null), "billing");
  assert.equal(dropTarget(shown, "checkout", 9, null), null);
  assert.equal(dropTarget(["checkout", SEPARATOR], "checkout", 1, "billing"), "billing");
  assert.equal(dropTarget(shown, "billing", -9, null), "checkout");
});

test("only settings that change what is read from Datadog clear the cache", () => {
  const base = { ...defaultSettings, serviceMap: ["checkout = checkout-api"] };
  assert.equal(readsKey(base), readsKey({ ...base, projectOrder: ["checkout", SEPARATOR] }));
  assert.notEqual(readsKey(base), readsKey({ ...base, org: "acme" }));
  assert.notEqual(readsKey(base), readsKey({ ...base, refreshMinutes: 10 }));
});

test("onReadsChange skips reorders and repeats", () => {
  const base = { ...defaultSettings };
  const seen: string[] = [];
  const apply = onReadsChange((settings) => seen.push(settings.org));
  apply(base);
  apply({ ...base, projectOrder: ["checkout", SEPARATOR] });
  apply({ ...base, org: "acme" });
  apply({ ...base, org: "acme" });
  assert.deepEqual(seen, [base.org, "acme"]);
});

test("dropTarget and moveTo handle the separator", () => {
  // Folded: dropping past the separator lands before the first hidden service.
  assert.equal(dropTarget(["a", SEPARATOR], "a", 1, "b"), "b");
  // No separator saved yet: moving it puts it where asked.
  assert.deepEqual(moveTo(["a", "b"], [], SEPARATOR, "b"), ["a", SEPARATOR, "b"]);
});
