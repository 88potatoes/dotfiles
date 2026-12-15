import { StringEnum } from "@earendil-works/pi-ai";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Text, truncateToWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { Type } from "typebox";

const ENTRY_TYPE = "schedule";
const MESSAGE_TYPE = "scheduled-message";
const TOOL_NAME = "schedule";
const MAX_DELAY_MS = 7 * 24 * 60 * 60 * 1000;
const SNOOZE_MS = 10 * 60 * 1000;

interface ScheduledItem {
  id: number;
  message: string;
  dueAt: number;
  createdAt: number;
  sessionId: string;
}

interface ScheduleState {
  items: ScheduledItem[];
  nextId: number;
}

type Outcome = { text: string; error?: string };

interface ScheduleDetails extends ScheduleState {
  error?: string;
}

const ScheduleParams = Type.Object({
  action: StringEnum(["add", "list", "cancel"] as const),
  message: Type.Optional(
    Type.String({ description: "Message to send yourself when the time comes (for add)" }),
  ),
  in: Type.Optional(
    Type.String({ description: "Delay from now, e.g. '90s', '10m', '1h30m' (for add)" }),
  ),
  at: Type.Optional(
    Type.String({ description: "Absolute time as ISO 8601, instead of 'in' (for add)" }),
  ),
  id: Type.Optional(Type.Number({ description: "Scheduled message id (for cancel)" })),
});

function parseDuration(input: string): number | undefined {
  const text = input.trim().toLowerCase();
  if (/^\d+$/.test(text)) return Number(text) * 60_000;
  const pattern = /(\d+(?:\.\d+)?)\s*(d|h|m|s)/g;
  const units: Record<string, number> = { d: 86_400_000, h: 3_600_000, m: 60_000, s: 1_000 };
  let total = 0;
  let consumed = "";
  for (const match of text.matchAll(pattern)) {
    total += Number(match[1]) * units[match[2]];
    consumed += match[0];
  }
  if (total === 0 || consumed.replace(/\s/g, "") !== text.replace(/\s/g, "")) return undefined;
  return total;
}

function formatIn(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours}h${rest}m` : `${hours}h`;
}

function formatClock(time: number): string {
  return new Date(time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function describe(item: ScheduledItem, now = Date.now()): string {
  return `#${item.id} in ${formatIn(item.dueAt - now)} (${formatClock(item.dueAt)}): ${item.message}`;
}

const byDue = (items: ScheduledItem[]) => [...items].sort((a, b) => a.dueAt - b.dueAt);

type ManagerResult = { kind: "fire"; id: number } | { kind: "new" } | undefined;

export default function scheduleExtension(pi: ExtensionAPI) {
  let state: ScheduleState = { items: [], nextId: 1 };
  const timers = new Map<number, ReturnType<typeof setTimeout>>();
  let statusTimer: ReturnType<typeof setInterval> | undefined;
  let currentCtx: ExtensionContext | undefined;
  let sessionId = "";

  const snapshot = (): ScheduleState => ({ items: [...state.items], nextId: state.nextId });

  const renderStatus = () => {
    if (!currentCtx?.hasUI) return;
    if (state.items.length === 0) {
      currentCtx.ui.setWidget(TOOL_NAME, undefined);
      return;
    }
    currentCtx.ui.setWidget(
      TOOL_NAME,
      (_tui, theme) => ({
        render(width: number): string[] {
          const now = Date.now();
          const lines = byDue(state.items).map((item) =>
            truncateToWidth(
              ` ${theme.fg("accent", `⏰ in ${formatIn(item.dueAt - now)}`)} ${theme.fg("dim", formatClock(item.dueAt))} ${theme.fg("text", item.message)}`,
              width,
            ),
          );
          return [theme.fg("muted", " Scheduled · /schedule to manage"), ...lines];
        },
        invalidate() {},
      }),
      { placement: "aboveEditor" },
    );
  };

  const persist = () => {
    pi.appendEntry(ENTRY_TYPE, snapshot());
    renderStatus();
  };

  const clearTimers = () => {
    for (const timer of timers.values()) clearTimeout(timer);
    timers.clear();
  };

  const fire = (id: number) => {
    timers.delete(id);
    const item = state.items.find((candidate) => candidate.id === id);
    if (!item) return;
    state = { ...state, items: state.items.filter((candidate) => candidate.id !== id) };
    pi.appendEntry(ENTRY_TYPE, snapshot());
    renderStatus();
    pi.sendMessage(
      {
        customType: MESSAGE_TYPE,
        content: `⏰ Scheduled message to yourself (set at ${formatClock(item.createdAt)}): ${item.message}`,
        display: true,
        details: item,
      },
      { triggerTurn: true, deliverAs: "followUp" },
    );
  };

  const arm = (item: ScheduledItem) => {
    const existing = timers.get(item.id);
    if (existing) clearTimeout(existing);
    timers.set(
      item.id,
      setTimeout(() => fire(item.id), Math.max(0, item.dueAt - Date.now())),
    );
  };

  const restore = (ctx: ExtensionContext) => {
    clearTimers();
    currentCtx = ctx;
    sessionId = ctx.sessionManager.getSessionId();
    state = { items: [], nextId: 1 };
    for (const entry of ctx.sessionManager.getBranch()) {
      if (entry.type === "custom" && entry.customType === ENTRY_TYPE) {
        const data = entry.data as ScheduleState | undefined;
        if (data) state = { items: [...data.items], nextId: data.nextId };
      } else if (
        entry.type === "message" &&
        entry.message.role === "toolResult" &&
        entry.message.toolName === TOOL_NAME
      ) {
        const details = entry.message.details as ScheduleDetails | undefined;
        if (details && !details.error) state = { items: [...details.items], nextId: details.nextId };
      }
    }
    state = { ...state, items: state.items.filter((item) => item.sessionId === sessionId) };
    for (const item of state.items) arm(item);
    renderStatus();
    if (!statusTimer) statusTimer = setInterval(renderStatus, 10_000);
  };

  const add = ({
    message,
    in: delay,
    at,
  }: {
    message?: string;
    in?: string;
    at?: string;
  }): Outcome => {
    const body = message?.trim();
    const now = Date.now();
    let dueAt: number | undefined;
    if (at) {
      const parsed = Date.parse(at);
      if (Number.isNaN(parsed)) return { text: `Can't read time "${at}"`, error: "invalid at" };
      dueAt = parsed;
    } else if (delay) {
      const ms = parseDuration(delay);
      if (ms === undefined) return { text: `Can't read delay "${delay}"`, error: "invalid in" };
      dueAt = now + ms;
    } else {
      return { text: "Give a delay ('in') or a time ('at')", error: "in or at required" };
    }
    if (!body) return { text: "Nothing to schedule", error: "message required" };
    if (dueAt - now > MAX_DELAY_MS) {
      return { text: "Can't schedule more than 7 days ahead", error: "too far ahead" };
    }
    const item: ScheduledItem = {
      id: state.nextId,
      message: body,
      dueAt,
      createdAt: now,
      sessionId,
    };
    state = { items: [...state.items, item], nextId: state.nextId + 1 };
    arm(item);
    renderStatus();
    return { text: `Scheduled ${describe(item, now)}` };
  };

  const cancel = (id?: number): Outcome => {
    const item = state.items.find((candidate) => candidate.id === id);
    if (!item) return { text: `No scheduled message #${id ?? ""}`.trim(), error: "invalid id" };
    const timer = timers.get(item.id);
    if (timer) clearTimeout(timer);
    timers.delete(item.id);
    state = { ...state, items: state.items.filter((candidate) => candidate.id !== item.id) };
    renderStatus();
    return { text: `Cancelled #${item.id}: ${item.message}` };
  };

  const snooze = (id: number, ms: number) => {
    const item = state.items.find((candidate) => candidate.id === id);
    if (!item) return;
    const moved = { ...item, dueAt: Math.max(item.dueAt, Date.now()) + ms };
    state = { ...state, items: state.items.map((candidate) => (candidate.id === id ? moved : candidate)) };
    arm(moved);
    persist();
  };

  const openManager = (ctx: ExtensionContext) =>
    ctx.ui.custom<ManagerResult>((tui, theme, keybindings, done) => {
      let selected = 0;
      const expanded = new Set<number>();
      const tick = setInterval(() => tui.requestRender(), 1_000);
      const finish = (result: ManagerResult) => {
        clearInterval(tick);
        done(result);
      };
      const items = () => byDue(state.items);

      return {
        render(width: number): string[] {
          const now = Date.now();
          const list = items();
          selected = Math.min(selected, Math.max(0, list.length - 1));
          const lines = [theme.fg("accent", theme.bold("⏰ Scheduled messages"))];
          if (list.length === 0) lines.push(theme.fg("dim", "  Nothing scheduled"));
          list.forEach((item, index) => {
            const active = index === selected;
            const head = `${active ? theme.fg("accent", "›") : " "} ${theme.fg("accent", `#${item.id}`)} ${theme.fg("warning", `in ${formatIn(item.dueAt - now)}`)} ${theme.fg("dim", `at ${formatClock(item.dueAt)}`)}`;
            if (expanded.has(item.id)) {
              lines.push(head);
              for (const line of wrapTextWithAnsi(item.message, Math.max(1, width - 4))) {
                lines.push(`    ${theme.fg("text", line)}`);
              }
            } else {
              lines.push(`${head} ${active ? theme.fg("text", item.message) : theme.fg("muted", item.message)}`);
            }
          });
          lines.push(
            "",
            theme.fg("dim", "↑↓ move · enter expand · c cancel · s snooze 10m · f fire now · n new · esc close"),
          );
          return lines.map((line) => truncateToWidth(line, width));
        },
        handleInput(data: string): void {
          const list = items();
          const item = list[selected];
          if (keybindings.matches(data, "tui.select.cancel") || data === "q") {
            finish(undefined);
            return;
          }
          if (data === "n") {
            finish({ kind: "new" });
            return;
          }
          if (keybindings.matches(data, "tui.select.up")) {
            selected = (selected - 1 + list.length) % Math.max(1, list.length);
          } else if (keybindings.matches(data, "tui.select.down")) {
            selected = (selected + 1) % Math.max(1, list.length);
          } else if (!item) {
            return;
          } else if (keybindings.matches(data, "tui.select.confirm")) {
            if (expanded.has(item.id)) expanded.delete(item.id);
            else expanded.add(item.id);
          } else if (data === "c" || data === "d") {
            cancel(item.id);
            persist();
          } else if (data === "s") {
            snooze(item.id, SNOOZE_MS);
          } else if (data === "f") {
            finish({ kind: "fire", id: item.id });
            return;
          } else {
            return;
          }
          tui.requestRender();
        },
        invalidate() {},
      };
    });

  const manage = async (ctx: ExtensionContext) => {
    for (;;) {
      const result = await openManager(ctx);
      if (result?.kind === "fire") {
        fire(result.id);
        return;
      }
      if (result?.kind !== "new") return;
      const delay = await ctx.ui.input("When? (e.g. 10m, 1h30m)", "10m");
      if (!delay) continue;
      const message = await ctx.ui.input("Message to send yourself");
      if (!message) continue;
      const outcome = add({ in: delay, message });
      if (outcome.error) ctx.ui.notify(outcome.text, "error");
      else persist();
    }
  };

  const list = (): Outcome => ({
    text: state.items.length
      ? [...state.items]
          .sort((a, b) => a.dueAt - b.dueAt)
          .map((item) => describe(item))
          .join("\n")
      : "Nothing scheduled",
  });

  pi.on("session_start", async (_event, ctx) => restore(ctx));
  pi.on("session_tree", async (_event, ctx) => restore(ctx));
  pi.on("session_shutdown", async () => {
    clearTimers();
    if (statusTimer) clearInterval(statusTimer);
    statusTimer = undefined;
    currentCtx = undefined;
  });

  pi.registerMessageRenderer<ScheduledItem>(MESSAGE_TYPE, (message, _options, theme) => {
    const item = message.details;
    const body = item?.message ?? String(message.content);
    return new Text(theme.fg("accent", "⏰ ") + theme.fg("text", body), 0, 0);
  });

  pi.registerTool({
    name: TOOL_NAME,
    label: "Schedule",
    description:
      "Send yourself a message in the future. It arrives as a new turn, even if the user is away. Actions: add (message + in like '10m' or at ISO time), list, cancel (id).",
    promptGuidelines: [
      "When waiting on something slow (CI, deploys, long test runs), use the schedule tool to check back later instead of polling with sleep. Put everything you need to resume in the message (run URL, PR number, what to do next).",
    ],
    parameters: ScheduleParams,
    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      currentCtx = ctx;
      const result =
        params.action === "add" ? add(params) : params.action === "cancel" ? cancel(params.id) : list();
      return {
        content: [{ type: "text", text: result.text }],
        details: { ...snapshot(), error: result.error } satisfies ScheduleDetails,
      };
    },
    renderCall(args, theme) {
      let text = theme.fg("toolTitle", theme.bold("schedule ")) + theme.fg("muted", args.action);
      if (args.in) text += ` ${theme.fg("accent", args.in)}`;
      if (args.at) text += ` ${theme.fg("accent", args.at)}`;
      if (args.id !== undefined) text += ` ${theme.fg("accent", `#${args.id}`)}`;
      if (args.message) text += ` ${theme.fg("dim", args.message)}`;
      return new Text(text, 0, 0);
    },
    renderResult(result, _options, theme) {
      const details = result.details as ScheduleDetails | undefined;
      const first = result.content[0];
      const message = first?.type === "text" ? first.text : "";
      return new Text(
        details?.error ? theme.fg("error", message) : theme.fg("success", "✓ ") + theme.fg("muted", message),
        0,
        0,
      );
    },
  });

  pi.registerCommand("schedule", {
    description: "Message yourself later: /schedule (manage) | /schedule 10m <message> | /schedule list | /schedule cancel <id>",
    handler: async (args, ctx) => {
      currentCtx = ctx;
      const input = args.trim();
      if (input === "" && ctx.mode === "tui") {
        await manage(ctx);
        return;
      }
      const [first = "", ...rest] = input.split(/\s+/);
      const result =
        input === "" || first === "list"
          ? list()
          : (first === "cancel" || first === "rm") && /^\d+$/.test(rest[0] ?? "")
            ? cancel(Number(rest[0]))
            : add({ in: first, message: rest.join(" ") });
      if (!result.error && first !== "list" && input !== "") {
        pi.appendEntry(ENTRY_TYPE, snapshot());
      }
      ctx.ui.notify(result.text, result.error ? "error" : "info");
    },
  });
}
