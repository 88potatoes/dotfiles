import { StringEnum } from "@earendil-works/pi-ai";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { MouseRegion, Text, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { Type } from "typebox";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);

const ENTRY_TYPE = "notes";
const TOOL_NAME = "notes";
const TOGGLE_KEY = "ctrl+shift+n";
const PRUNE_INTERVAL_MS = 5 * 60_000;
const PREVIEW_REPO = "oscerai/scribe-fe-v2";

interface PrRef {
  repo?: string;
  number: string;
}

function prRefsIn(note: string): PrRef[] {
  if (/\bTODO\b/i.test(note)) return [];
  const refs = new Map<string, PrRef>();
  const add = (ref: PrRef) => refs.set(`${ref.repo ?? ""}#${ref.number}`, ref);
  const urlRepos = [...note.matchAll(/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)/g)];
  for (const [, repo, number] of urlRepos) add({ repo, number });
  for (const [, number] of note.matchAll(/\bpr-(\d+)\.scribe\.dev\b/g)) add({ repo: PREVIEW_REPO, number });
  const defaultRepo = urlRepos[0]?.[1];
  const withoutStacks = note.replace(/\bStack #\d+/gi, "").replace(/https?:\/\/\S+/g, "");
  for (const [, number] of withoutStacks.matchAll(/(?<![\w-])#(\d{2,})\b/g)) {
    if (![...refs.values()].some((ref) => ref.number === number)) add({ repo: defaultRepo, number });
  }
  return [...refs.values()];
}

interface NotesDetails {
  notes: string[];
  error?: string;
}

const NotesParams = Type.Object({
  action: StringEnum(["add", "remove", "clear", "list"] as const),
  text: Type.Optional(Type.String({ description: "Note text (for add)" })),
  index: Type.Optional(Type.Number({ description: "1-based note number (for remove)" })),
});

export default function notesExtension(pi: ExtensionAPI) {
  let notes: string[] = [];
  let hidden = false;
  let lastCtx: ExtensionContext | undefined;

  const render = (ctx: ExtensionContext) => {
    lastCtx = ctx;
    if (!ctx.hasUI) return;
    if (notes.length === 0) {
      ctx.ui.setWidget("notes", undefined);
      return;
    }
    ctx.ui.setWidget(
      "notes",
      (tui, theme) => {
        const body = {
          render(width: number): string[] {
            const header = theme.fg(
              "muted",
              ` ${hidden ? "▸" : "▾"} Notes (${notes.length}) · ${TOGGLE_KEY} or click to ${hidden ? "show" : "hide"}`,
            );
            if (hidden) return [header];
            const lines = notes.flatMap((note, index) =>
              wrapTextWithAnsi(
                `${theme.fg("accent", `${index + 1}.`)} ${theme.fg("text", note)}`,
                Math.max(1, width - 2),
              ).map((line) => ` ${line}`),
            );
            return [header, ...lines];
          },
          invalidate() {},
        };
        return new MouseRegion(body, (event) => {
          if (event.type !== "click" || event.button !== "left" || event.y !== 0) return undefined;
          toggle(ctx);
          tui.requestRender();
          return { handled: true };
        });
      },
      { placement: "aboveEditor" },
    );
  };

  const toggle = (ctx: ExtensionContext) => {
    hidden = !hidden;
    render(ctx);
  };

  const restore = (ctx: ExtensionContext) => {
    notes = [];
    for (const entry of ctx.sessionManager.getBranch()) {
      if (entry.type === "custom" && entry.customType === ENTRY_TYPE) {
        notes = [...((entry.data as NotesDetails | undefined)?.notes ?? [])];
      } else if (
        entry.type === "message" &&
        entry.message.role === "toolResult" &&
        entry.message.toolName === TOOL_NAME
      ) {
        const details = entry.message.details as NotesDetails | undefined;
        if (details && !details.error) notes = [...details.notes];
      }
    }
    render(ctx);
  };

  const apply = (
    action: "add" | "remove" | "clear" | "list",
    { text, index }: { text?: string; index?: number },
  ): { message: string; error?: string } => {
    switch (action) {
      case "add": {
        const note = text?.trim();
        if (!note) return { message: "Nothing to add", error: "text required" };
        notes = [...notes, note];
        return { message: `Added note ${notes.length}: ${note}` };
      }
      case "remove": {
        if (index === undefined || index < 1 || index > notes.length) {
          return { message: `No note ${index ?? ""}`.trim(), error: "invalid index" };
        }
        const [removed] = notes.splice(index - 1, 1);
        notes = [...notes];
        return { message: `Removed note ${index}: ${removed}` };
      }
      case "clear": {
        const count = notes.length;
        notes = [];
        return { message: `Cleared ${count} notes` };
      }
      case "list":
        return {
          message: notes.length
            ? notes.map((note, i) => `${i + 1}. ${note}`).join("\n")
            : "No notes",
        };
    }
  };

  const finishedStates = new Map<string, string>();
  let pruneTimer: ReturnType<typeof setInterval> | undefined;
  let pruning = false;

  const prState = async (ref: PrRef, cwd: string): Promise<string | undefined> => {
    const key = `${ref.repo ?? cwd}#${ref.number}`;
    const cached = finishedStates.get(key);
    if (cached) return cached;
    try {
      const args = ["pr", "view", ref.number, "--json", "state", "-q", ".state"];
      if (ref.repo) args.push("-R", ref.repo);
      const { stdout } = await run("gh", args, { cwd, timeout: 20_000 });
      const state = stdout.trim();
      if (state === "MERGED" || state === "CLOSED") finishedStates.set(key, state);
      return state;
    } catch {
      return undefined;
    }
  };

  const pruneFinishedPrNotes = async () => {
    const ctx = lastCtx;
    if (!ctx || pruning || notes.length === 0) return;
    pruning = true;
    try {
      const stale: string[] = [];
      for (const note of notes) {
        const refs = prRefsIn(note);
        if (refs.length === 0) continue;
        const states = await Promise.all(refs.map((ref) => prState(ref, ctx.cwd)));
        if (states.every((state) => state === "MERGED" || state === "CLOSED")) stale.push(note);
      }
      if (stale.length === 0) return;
      notes = notes.filter((note) => !stale.includes(note));
      pi.appendEntry(ENTRY_TYPE, { notes: [...notes] });
      render(ctx);
      if (ctx.hasUI) ctx.ui.notify(`Removed ${stale.length} note(s) for merged or closed PRs`, "info");
    } finally {
      pruning = false;
    }
  };

  pi.on("session_start", async (_event, ctx) => {
    restore(ctx);
    if (!pruneTimer) pruneTimer = setInterval(() => void pruneFinishedPrNotes(), PRUNE_INTERVAL_MS);
    void pruneFinishedPrNotes();
  });
  pi.on("session_tree", async (_event, ctx) => restore(ctx));
  pi.on("session_shutdown", async () => {
    if (pruneTimer) clearInterval(pruneTimer);
    pruneTimer = undefined;
  });

  pi.registerTool({
    name: TOOL_NAME,
    label: "Notes",
    description:
      "Manage persistent notes shown above the user's input box. Actions: add (text), remove (index, 1-based), clear, list.",
    promptGuidelines: [
      "Whenever you open a pull request, add its URL to the notes with the notes tool (e.g. `PR: <title> <url>`).",
    ],
    parameters: NotesParams,
    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      const { message, error } = apply(params.action, params);
      render(ctx);
      return {
        content: [{ type: "text", text: message }],
        details: { notes: [...notes], error } satisfies NotesDetails,
      };
    },
    renderCall(args, theme) {
      let text = theme.fg("toolTitle", theme.bold("notes ")) + theme.fg("muted", args.action);
      if (args.text) text += ` ${theme.fg("dim", args.text)}`;
      if (args.index !== undefined) text += ` ${theme.fg("accent", `#${args.index}`)}`;
      return new Text(text, 0, 0);
    },
    renderResult(result, _options, theme) {
      const details = result.details as NotesDetails | undefined;
      const first = result.content[0];
      const message = first?.type === "text" ? first.text : "";
      return new Text(
        details?.error ? theme.fg("error", message) : theme.fg("success", "✓ ") + theme.fg("muted", message),
        0,
        0,
      );
    },
  });

  pi.registerShortcut(TOGGLE_KEY, {
    description: "Show or hide the notes above the input",
    handler: (ctx) => toggle(lastCtx ?? ctx),
  });

  pi.registerCommand("note", {
    description: "Notes above the input: /note <text> | /note rm <n> | /note clear | /note toggle | /note prune",
    handler: async (args, ctx) => {
      const input = args.trim();
      const [first, second] = input.split(/\s+/);
      if (input === "prune") {
        lastCtx = ctx;
        await pruneFinishedPrNotes();
        return;
      }
      if (input === "toggle") {
        toggle(ctx);
        return;
      }
      const result =
        input === ""
          ? apply("list", {})
          : first === "clear" && !second
            ? apply("clear", {})
            : (first === "rm" || first === "remove") && second && /^\d+$/.test(second)
              ? apply("remove", { index: Number(second) })
              : apply("add", { text: input });
      if (!result.error && input !== "") pi.appendEntry(ENTRY_TYPE, { notes: [...notes] });
      render(ctx);
      ctx.ui.notify(result.message, result.error ? "error" : "info");
    },
  });
}
