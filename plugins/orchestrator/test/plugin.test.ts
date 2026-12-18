import assert from "node:assert/strict";
import { mock, test } from "node:test";
import type { AgentToolContext, AgentToolDefinition } from "@getpaseo/plugin/server";
import { ITEMS_KEY, MAX_DECISIONS, answerMessage, cancelMessage, decisionQueue, isStatusStale, latestStatus, readItems, withStatus, type Decision, type Item, type Status } from "../shared/items";
import { compilePatterns, invalidPatterns, isStillWorkingNotice } from "../shared/settings";
import { PRS_KEY, STALE_AFTER_MS, addDiscovered, groupPrs, isStale, openGroup, toggleGroup, linkWorkspaces, mergePrs, parsePrRef, parseRemote, readPrs, type TrackedPr } from "../shared/pull-requests";
import { fetchPullRequest, findPullRequest, toSnapshot, type RawPullRequest } from "../server/github";
import { createItemTools, validateDecision } from "../server/item-tools";
import { ListStore, type Paseo } from "../server/list-store";
import { PrMonitor, applyCheck } from "../server/pr-monitor";
import { createPrTools } from "../server/pr-tools";

const status = (doing: string, updatedAt = "2026-01-01T00:00:00Z"): Status => ({ id: "status", kind: "status", done: "d", doing, updatedAt });
const decisionItem = (id: string): Decision => ({
  id,
  kind: "decision",
  question: id,
  context: "c",
  options: [option("A"), option("B")],
  recommendation: { option: "A", reason: "r" },
  createdAt: "2026-01-01T00:00:00Z",
});
const option = (label: string) => ({ label, details: "d", tradeoffs: "t" });
const tick = () => new Promise((resolve) => setTimeout(resolve, 1));

/** In-memory stand-in for the part of the Paseo API the store uses. */
function fakePaseo(initial: unknown[] = [], key = ITEMS_KEY) {
  const state = { stored: initial as unknown };
  const paseo = {
    agents: {
      ref: () => ({
        metadata: null as Record<string, unknown> | null,
        async refresh() {
          await tick();
          this.metadata = { [key]: state.stored };
        },
        async setMetadata(patch: Record<string, unknown>) {
          await tick();
          state.stored = patch[key];
        },
      }),
    },
  } as unknown as Paseo;
  return { paseo, items: () => readItems(state.stored), prs: () => readPrs(state.stored) };
}

function runTool(tool: AgentToolDefinition | undefined, input: unknown, paseo: Paseo) {
  assert.ok(tool);
  const context = { agent: { id: "agent-1" }, paseo, signal: new AbortController().signal } as unknown as AgentToolContext;
  return tool.execute(tool.input.parse(input), context);
}

const decisionInput = {
  question: "Ship it?",
  context: "Everything is green.",
  options: [option("Yes"), option("No")],
  recommendation: { option: "Yes", reason: "Ready." },
};

test("still-working notices are recognized; final replies are not", () => {
  assert.ok(isStillWorkingNotice("Agent 0000 (Build API) ended its turn but is still working: background work"));
  assert.ok(!isStillWorkingNotice("Agent 0000 (Build API) finished."));
});

test("invalid patterns are skipped instead of breaking the timeline", () => {
  assert.equal(compilePatterns(["^status \\d+$", "(", " "]).length, 1);
  assert.deepEqual(invalidPatterns(["ok", "(", ""]), ["("]);
});

test("readItems drops malformed entries", () => {
  assert.equal(readItems([status("x"), { id: "x" }, { kind: "update", id: "u-1", text: "old" }, "junk"]).length, 1);
  assert.deepEqual(readItems(undefined), []);
});

test("decisions need unique labels and a recommendation among them", () => {
  assert.equal(validateDecision([option("A"), option("B")], "A"), null);
  assert.match(validateDecision([option("A"), option("A")], "A") ?? "", /unique/);
  assert.match(validateDecision([option("A"), option("B")], "C") ?? "", /must be one of/);
});

test("the progress summary is replaced, never appended, and the latest one wins", () => {
  let items: Item[] = [decisionItem("d-1")];
  items = withStatus(items, status("first"));
  items = withStatus(items, status("second"));
  assert.deepEqual(items.map((item) => item.kind), ["decision", "status"]);
  assert.equal(latestStatus([status("a", "2026-01-01T10:00:00Z"), status("b", "2026-01-01T11:00:00Z")])?.doing, "b");
  assert.equal(latestStatus([]), undefined);
  const now = Date.parse("2026-01-01T03:00:00Z");
  assert.equal(isStatusStale("2026-01-01T00:00:00Z", 120, now), true);
  assert.equal(isStatusStale("2026-01-01T02:00:00Z", 120, now), false);
  assert.equal(isStatusStale("2026-01-01T00:00:00Z", 0, now), false);
});

test("orq_set_status keeps a single summary per agent", async () => {
  const { paseo, items } = fakePaseo([decisionItem("d-1")]);
  const [, setStatus] = createItemTools(new ListStore<Item>(ITEMS_KEY, readItems));
  assert.ok(!(await runTool(setStatus, { done: "A", doing: "B" }, paseo)).isError);
  assert.ok(!(await runTool(setStatus, { done: "A", doing: "C", blocked: "CI" }, paseo)).isError);
  // Paseo validates the input against the tool schema: line breaks are refused before the tool runs.
  assert.equal(setStatus?.input.safeParse({ done: "A", doing: "one\n- two" }).success, false);
  const kept = items();
  assert.equal(kept.length, 2);
  const summary = kept.find((item) => item.kind === "status");
  assert.equal(summary?.kind === "status" && summary.doing, "C");
});

test("the answer message carries the decision id", () => {
  const decision = { id: "d-1", question: "Q?" } as Decision;
  assert.equal(answerMessage(decision, "Yes"), "[Decision d-1] Q?\nAnswer: Yes");
  const cancelled = cancelMessage(decision);
  assert.match(cancelled, /^\[Decision d-1\] Q\?\nCancelled: /);
  for (const part of ["Do not act on any option", "clarify the topic", "postpone the decision", "ask again"]) assert.ok(cancelled.includes(part), part);
});

test("the store serializes writes per agent so none is lost", async () => {
  const { paseo, items } = fakePaseo();
  const store = new ListStore<Item>(ITEMS_KEY, readItems);
  await Promise.all([
    store.mutate(paseo, "a", (list) => ({ entries: [...list, decisionItem("d-1")], result: null })),
    store.mutate(paseo, "a", (list) => ({ entries: [...list, decisionItem("d-2")], result: null })),
    store.remove(paseo, "a", ["d-1"]),
  ]);
  assert.deepEqual(items().map((item) => item.id), ["d-2"]);
  assert.equal(await store.remove(paseo, "a", ["missing"]), 0);
});

test("orq_request_decision refuses new decisions above the limit and keeps the existing ones", async () => {
  const { paseo, items } = fakePaseo();
  const [requestDecision] = createItemTools(new ListStore<Item>(ITEMS_KEY, readItems));
  for (let i = 0; i < MAX_DECISIONS; i++) {
    const result = await runTool(requestDecision, decisionInput, paseo);
    assert.ok(!result.isError);
  }
  const refused = await runTool(requestDecision, decisionInput, paseo);
  assert.equal(refused.isError, true);
  assert.equal(items().length, MAX_DECISIONS);
});

test("orq_resolve removes a decision, never the summary, and lists open decisions for an unknown id", async () => {
  const { paseo, items } = fakePaseo([decisionItem("d-1"), decisionItem("d-2"), status("now")]);
  const [, , resolve] = createItemTools(new ListStore<Item>(ITEMS_KEY, readItems));
  assert.ok(!(await runTool(resolve, { id: "d-1" }, paseo)).isError);
  assert.equal((await runTool(resolve, { id: "status" }, paseo)).isError, true);
  const missing = await runTool(resolve, { id: "nope" }, paseo);
  assert.equal(missing.isError, true);
  assert.match(missing.text ?? "", /d-2/);
  assert.doesNotMatch(missing.text ?? "", /status/);
  assert.deepEqual(items().map((item) => item.id), ["d-2", "status"]);
});

const rawPr = (patch: Partial<RawPullRequest> = {}): RawPullRequest => ({
  title: "Add retries",
  url: "https://github.com/acme/api/pull/7",
  headRefName: "feat/retries",
  state: "OPEN",
  isDraft: false,
  reviewDecision: null,
  reviewThreads: { nodes: [] },
  latestOpinionatedReviews: { nodes: [] },
  commits: { nodes: [{ commit: { statusCheckRollup: { state: "SUCCESS" } } }] },
  ...patch,
});

test("pull request references parse from URLs and short form only", () => {
  const ref = { owner: "acme", repo: "api", number: 7 };
  assert.deepEqual(parsePrRef("https://github.com/acme/api/pull/7"), ref);
  assert.deepEqual(parsePrRef("https://github.com/acme/api/pull/7/files#diff"), ref);
  assert.deepEqual(parsePrRef(" acme/api#7 "), ref);
  assert.equal(parsePrRef("https://github.com/acme/api/issues/7"), null);
  assert.equal(parsePrRef("acme/api#x"), null);
  assert.equal(parsePrRef("acme/api#0"), null);
  assert.equal(parsePrRef("acme/api#2147483648"), null);
  assert.equal(parsePrRef("-f query=x/y#1"), null);
});

test("the status shown is the most urgent one", () => {
  const unresolved = { nodes: [{ isResolved: false }, { isResolved: true }] };
  assert.equal(toSnapshot(rawPr({ state: "MERGED" })).status, "merged");
  assert.equal(toSnapshot(rawPr({ state: "CLOSED" })).status, "closed");
  assert.equal(toSnapshot(rawPr({ isDraft: true, reviewDecision: "CHANGES_REQUESTED" })).status, "draft");
  assert.equal(toSnapshot(rawPr({ reviewDecision: "CHANGES_REQUESTED", reviewThreads: unresolved })).status, "changes_requested");
  const comments = toSnapshot(rawPr({ reviewDecision: "APPROVED", reviewThreads: unresolved }));
  assert.equal(comments.status, "comments");
  assert.equal(comments.unresolvedComments, 1);
  assert.equal(toSnapshot(rawPr({ reviewDecision: "APPROVED" })).status, "approved");
  assert.equal(toSnapshot(rawPr()).status, "open");
  // No required reviews: GitHub leaves reviewDecision null, so the latest reviews decide.
  assert.equal(toSnapshot(rawPr({ latestOpinionatedReviews: { nodes: [{ state: "APPROVED" }] } })).status, "approved");
  const mixed = { nodes: [{ state: "APPROVED" }, { state: "CHANGES_REQUESTED" }] };
  assert.equal(toSnapshot(rawPr({ latestOpinionatedReviews: mixed })).status, "changes_requested");
});

test("CI collapses to passing, failing, pending or none", () => {
  const ci = (state: string | null) =>
    toSnapshot(rawPr({ commits: { nodes: [{ commit: { statusCheckRollup: state ? { state } : null } }] } })).ci;
  assert.equal(ci("SUCCESS"), "passing");
  assert.equal(ci("ERROR"), "failing");
  assert.equal(ci("EXPECTED"), "pending");
  assert.equal(ci(null), "none");
});

test("fetchPullRequest passes the reference as separate gh arguments and reports a missing PR", async () => {
  let args: string[] = [];
  const ok = async (_: string, received: string[]) => {
    args = received;
    return { stdout: JSON.stringify({ data: { repository: { pullRequest: rawPr() } } }) };
  };
  assert.equal((await fetchPullRequest({ owner: "acme", repo: "api", number: 7 }, ok)).status, "open");
  assert.deepEqual(args.slice(-6), ["-f", "owner=acme", "-f", "name=api", "-F", "number=7"]);
  const missing = async () => ({ stdout: JSON.stringify({ data: { repository: { pullRequest: null } } }) });
  await assert.rejects(fetchPullRequest({ owner: "acme", repo: "api", number: 8 }, missing), /not found/);
});

const tracked = (number: number): TrackedPr => ({
  id: `acme/api#${number}`,
  owner: "acme",
  repo: "api",
  number,
  url: `https://github.com/acme/api/pull/${number}`,
});

test("a failed check keeps the last status and a later success clears the error", () => {
  const known = applyCheck(tracked(7), toSnapshot(rawPr()), "t1");
  const failed = applyCheck(known, new Error("gh: timeout"), "t2");
  assert.equal(failed.status, "open");
  assert.equal(failed.checkedAt, "t1");
  assert.equal(failed.error, "gh: timeout");
  const recovered = applyCheck(failed, toSnapshot(rawPr({ reviewDecision: "APPROVED" })), "t3");
  assert.equal(recovered.status, "approved");
  assert.equal(recovered.error, undefined);
});

test("a refresh keeps pull requests untracked or tracked while GitHub answered", async () => {
  const { paseo, prs } = fakePaseo([tracked(1), tracked(2)], PRS_KEY);
  const store = new ListStore<TrackedPr>(PRS_KEY, readPrs);
  let release = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  const monitor = new PrMonitor(store, { find: async () => null, fetch: async () => {
    await gate;
    return toSnapshot(rawPr());
  } });
  const refreshing = monitor.refresh(paseo, "a");
  await tick();
  await store.remove(paseo, "a", ["acme/api#1"]);
  await store.mutate(paseo, "a", (list) => ({ entries: [...list, tracked(3)], result: null }));
  release();
  assert.equal(await refreshing, 2);
  assert.deepEqual(
    prs().map((pr) => [pr.id, pr.status]),
    [
      ["acme/api#2", "open"],
      ["acme/api#3", undefined],
    ],
  );
});

test("orq_track_pr refuses non-PR input and does not track twice", async () => {
  const { paseo, prs } = fakePaseo([], PRS_KEY);
  const store = new ListStore<TrackedPr>(PRS_KEY, readPrs);
  const [track] = createPrTools(store, new PrMonitor(store, { fetch: async () => toSnapshot(rawPr()), find: async () => null }));
  assert.equal((await runTool(track, { pr: "not a pr" }, paseo)).isError, true);
  assert.notEqual((await runTool(track, { pr: "acme/api#7" }, paseo)).isError, true);
  await runTool(track, { pr: "https://github.com/acme/api/pull/7" }, paseo);
  assert.deepEqual(prs().map((pr) => pr.id), ["acme/api#7"]);
});

test("a pull request links its named workspace, or the only one on its branch", () => {
  const children = [
    { id: "w1", branch: "feat/a" },
    { id: "w2", branch: "fix/shared" },
    { id: "w3", branch: "fix/shared" },
    { id: "w4", branch: null },
  ];
  const links = linkWorkspaces(
    [
      { id: "p1", branch: "feat/a" },
      { id: "p2", branch: "fix/shared" },
      { id: "p3", workspaceId: "w9", branch: "feat/a" },
      { id: "p4", workspaceId: "gone" },
      { id: "p5" },
    ],
    children,
    new Set(["w1", "w2", "w3", "w4", "w9"]),
  );
  assert.deepEqual([...links], [
    ["p1", "w1"],
    ["p3", "w9"],
  ]);
});

test("refreshes of one agent run in order, so a slow early answer cannot overwrite a later one", async () => {
  const { paseo, prs } = fakePaseo([tracked(1)], PRS_KEY);
  const store = new ListStore<TrackedPr>(PRS_KEY, readPrs);
  const answers = [
    { delay: 20, snapshot: toSnapshot(rawPr()) },
    { delay: 1, snapshot: toSnapshot(rawPr({ reviewDecision: "APPROVED" })) },
  ];
  const monitor = new PrMonitor(store, { find: async () => null, fetch: async () => {
    const answer = answers.shift();
    assert.ok(answer);
    await new Promise((resolve) => setTimeout(resolve, answer.delay));
    return answer.snapshot;
  } }, 0);
  await Promise.all([monitor.refresh(paseo, "a"), monitor.refresh(paseo, "a")]);
  assert.equal(prs()[0]?.status, "approved");
});

test("git remotes map to GitHub repositories; other hosts do not", () => {
  const repo = { owner: "acme", repo: "api" };
  assert.deepEqual(parseRemote("git@github.com:acme/api.git"), repo);
  assert.deepEqual(parseRemote("https://github.com/acme/api"), repo);
  assert.deepEqual(parseRemote("ssh://git@github.com/acme/api.git"), repo);
  assert.deepEqual(parseRemote("https://github.com/acme/my.repo.git"), { owner: "acme", repo: "my.repo" });
  assert.equal(parseRemote("git@gitlab.com:acme/api.git"), null);
  assert.equal(parseRemote(null), null);
});

test("PRs found on workspace branches link to tracked ones or are appended", () => {
  const found = { ...tracked(7), workspaceId: "w7" };
  assert.deepEqual(addDiscovered([tracked(7)], [found])?.[0]?.workspaceId, "w7");
  assert.equal(addDiscovered([{ ...tracked(7), workspaceId: "w1" }], [found]), null);
  assert.deepEqual(addDiscovered([], [found])?.map((pr) => pr.id), ["acme/api#7"]);
});

test("findPullRequest asks for the newest PR of the branch and returns null when there is none", async () => {
  let args: string[] = [];
  const one = async (_: string, received: string[]) => {
    args = received;
    return { stdout: JSON.stringify({ data: { repository: { pullRequests: { nodes: [{ number: 12 }] } } } }) };
  };
  assert.equal(await findPullRequest({ owner: "acme", repo: "api" }, "feat/x", one), 12);
  assert.deepEqual(args.slice(-2), ["-f", "branch=feat/x"]);
  const none = async () => ({ stdout: JSON.stringify({ data: { repository: { pullRequests: { nodes: [] } } } }) });
  assert.equal(await findPullRequest({ owner: "acme", repo: "api" }, "feat/x", none), null);
});

test("the workspace list keeps each PR once, the most recently checked copy, with any workspace link", () => {
  const old = { ...tracked(7), status: "open" as const, checkedAt: "2026-01-01T00:00:00Z", workspaceId: "w7" };
  const fresh = { ...tracked(7), status: "approved" as const, checkedAt: "2026-01-02T00:00:00Z" };
  const merged = mergePrs([[old, tracked(8)], [fresh]]);
  assert.deepEqual(merged.map((pr) => [pr.id, pr.status, pr.workspaceId]), [
    ["acme/api#7", "approved", "w7"],
    ["acme/api#8", undefined, undefined],
  ]);
});

test("the workspace list order does not depend on the order of the agents", () => {
  const a = [{ ...tracked(9), repo: "web", id: "acme/web#9" }, tracked(12)];
  const b = [tracked(3)];
  const order = (lists: TrackedPr[][]) => mergePrs(lists).map((pr) => pr.id);
  assert.deepEqual(order([a, b]), ["acme/api#3", "acme/api#12", "acme/web#9"]);
  assert.deepEqual(order([b, a]), order([a, b]));
});

test("a rate limit pauses checks instead of failing every pull request, and recent checks are not repeated", async () => {
  const { paseo, prs } = fakePaseo([tracked(1), tracked(2), tracked(3)], PRS_KEY);
  const store = new ListStore<TrackedPr>(PRS_KEY, readPrs);
  let calls = 0;
  const monitor = new PrMonitor(store, {
    find: async () => null,
    fetch: async () => {
      calls += 1;
      if (calls === 2) throw new Error("gh: API rate limit already exceeded for user ID 1.");
      return toSnapshot(rawPr());
    },
  });
  await monitor.refresh(paseo, "a");
  assert.equal(calls, 2);
  assert.deepEqual(prs().map((pr) => pr.status), ["open", undefined, undefined]);
  assert.equal(await monitor.refresh(paseo, "a"), 0);
  assert.equal(calls, 2);
});

test("a failed check shows only once the last good status is old", () => {
  const now = Date.parse("2026-01-01T12:00:00Z");
  const at = (ms: number) => new Date(now - ms).toISOString();
  assert.equal(isStale({ error: "x", checkedAt: at(60_000) }, now), false);
  assert.equal(isStale({ error: "x", checkedAt: at(STALE_AFTER_MS + 1) }, now), true);
  assert.equal(isStale({ error: "x" }, now), true);
  assert.equal(isStale({ checkedAt: at(STALE_AFTER_MS * 4) }, now), false);
});

/** Adds child workspaces with a branch and a GitHub remote to a fake Paseo. */
function withWorkspaces(paseo: Paseo, branches: Record<string, string | null>) {
  const workspaces = {
    ref: (id: string) => ({
      refresh: async () => ({ archivingAt: null, gitRuntime: { currentBranch: branches[id] ?? null, remoteUrl: "git@github.com:acme/api.git" } }),
    }),
  };
  return Object.assign(paseo, { workspaces }) as Paseo;
}

test("the monitor tracks the pull request of each child workspace by branch, and waits before looking up empty ones again", async () => {
  const fake = fakePaseo([], PRS_KEY);
  const paseo = withWorkspaces(fake.paseo, { w1: "feat/a", w2: "feat/b", w3: null });
  const store = new ListStore<TrackedPr>(PRS_KEY, readPrs);
  const lookups: string[] = [];
  const monitor = new PrMonitor(store, {
    fetch: async () => toSnapshot(rawPr()),
    find: async (_repo, branch) => {
      lookups.push(branch);
      return branch === "feat/a" ? 12 : null;
    },
  });
  monitor.watch(paseo, "a", ["w1", "w2", "w3"]);
  assert.equal(await monitor.refresh(paseo, "a"), 1);
  assert.deepEqual(fake.prs().map((pr) => [pr.id, pr.workspaceId, pr.status]), [["acme/api#12", "w1", "open"]]);
  await monitor.refresh(paseo, "a");
  assert.deepEqual(lookups, ["feat/a", "feat/b"]);
});

test("a rate limit while looking up a branch pauses every GitHub call", async () => {
  const fake = fakePaseo([tracked(1)], PRS_KEY);
  const paseo = withWorkspaces(fake.paseo, { w1: "feat/a" });
  const store = new ListStore<TrackedPr>(PRS_KEY, readPrs);
  let fetches = 0;
  const monitor = new PrMonitor(store, {
    fetch: async () => {
      fetches++;
      return toSnapshot(rawPr());
    },
    find: async () => {
      throw new Error("API rate limit exceeded");
    },
  });
  monitor.watch(paseo, "a", ["w1"]);
  assert.equal(await monitor.refresh(paseo, "a"), 0);
  assert.equal(fetches, 0);
});

test("the timer checks every watched agent and stops when asked", async () => {
  mock.timers.enable({ apis: ["setInterval"] });
  try {
    const { paseo, prs } = fakePaseo([tracked(1)], PRS_KEY);
    const store = new ListStore<TrackedPr>(PRS_KEY, readPrs);
    const monitor = new PrMonitor(store, { fetch: async () => toSnapshot(rawPr()), find: async () => null });
    monitor.watch(paseo, "a");
    monitor.schedule(5);
    mock.timers.tick(5 * 60_000);
    await new Promise((resolve) => setImmediate(resolve));
    await monitor.refresh(paseo, "a");
    assert.equal(prs()[0]?.status, "open");
    monitor.stop();
  } finally {
    mock.timers.reset();
  }
});

test("orq_untrack_pr removes a tracked pull request and reports unknown ones", async () => {
  const { paseo, prs } = fakePaseo([tracked(1), tracked(2)], PRS_KEY);
  const store = new ListStore<TrackedPr>(PRS_KEY, readPrs);
  const [, untrack] = createPrTools(store, new PrMonitor(store, { fetch: async () => toSnapshot(rawPr()), find: async () => null }));
  assert.notEqual((await runTool(untrack, { pr: "https://github.com/acme/api/pull/1" }, paseo)).isError, true);
  assert.deepEqual(prs().map((pr) => pr.id), ["acme/api#2"]);
  assert.equal((await runTool(untrack, { pr: "acme/api#9" }, paseo)).isError, true);
});

test("PRs group by status in display order, empty groups left out", () => {
  const prs = [{ status: "approved" }, { status: "merged" }, {}, { status: "draft" }, { status: "comments" }, { status: "closed" }] as const;
  const groups = groupPrs(prs);
  assert.deepEqual(groups.map((g) => [g.group, g.prs.length]), [["merged", 1], ["closed", 1], ["open", 3], ["draft", 1]]);
  assert.deepEqual(groupPrs([{ status: "draft" }]).map((g) => g.group), ["draft"]);
  assert.equal(openGroup(["merged", "open"], "open"), "open");
  assert.equal(openGroup(["merged", "open"], null), undefined);
  assert.equal(openGroup(["merged", "open"], "merged"), "merged");
  assert.equal(openGroup(["merged", "draft"], "closed"), "merged");
  assert.equal(openGroup([], "open"), undefined);
  // Clicking the open group closes all; clicking a closed one opens only it.
  assert.equal(toggleGroup("open", "open"), null);
  assert.equal(toggleGroup("merged", "open"), "merged");
  assert.equal(toggleGroup("merged", undefined), "merged");
});

test("decision queue: oldest open, handled ones leave, a chosen one opens", () => {
  const list = [{ key: "a" }, { key: "b" }, { key: "c" }];
  assert.deepEqual(decisionQueue(list, new Set(), null), { pending: list, open: "a" });
  // Sent but not yet removed: it leaves the queue and the next opens.
  assert.equal(decisionQueue(list, new Set(["a"]), null).open, "b");
  assert.equal(decisionQueue(list, new Set(), "c").open, "c");
  // A chosen decision that is gone falls back to the oldest pending.
  assert.equal(decisionQueue(list, new Set(["c"]), "c").open, "a");
  assert.deepEqual(decisionQueue([], new Set(), null), { pending: [], open: null });
});
