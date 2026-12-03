import { execFile, spawn } from "node:child_process";
import type { ExtensionAPI, ExtensionContext } from "@mariozechner/pi-coding-agent";

const ENABLE_MOUSE = "\x1b[?1000h\x1b[?1006h";
const DISABLE_MOUSE = "\x1b[?1000l\x1b[?1006l";
const MOUSE_EVENT = /\x1b\[<(\d+);(\d+);(\d+)([Mm])/g;
const SHELL_LANGS = new Set(["", "bash", "sh", "zsh", "shell", "console"]);
const WHEEL_LINES = 3;
const RECENT_MESSAGES = 10;

type Click = { x: number; y: number };

const normalize = (text: string) => text.replace(/\s+/g, " ").trim();

function commandsFromMarkdown(markdown: string): string[] {
  const commands: string[] = [];
  for (const match of markdown.matchAll(/```([^\n`]*)\n([\s\S]*?)```/g)) {
    if (!SHELL_LANGS.has(match[1].trim().toLowerCase())) continue;
    let pending = "";
    for (const rawLine of match[2].split("\n")) {
      const line = rawLine.trim().replace(/^\$\s+/, "");
      if (!pending && (!line || line.startsWith("#"))) continue;
      if (line.endsWith("\\")) {
        pending += `${line.slice(0, -1)} `;
        continue;
      }
      commands.push(normalize(pending + line));
      pending = "";
    }
    if (pending) commands.push(normalize(pending));
  }
  return commands;
}

function recentCommands(ctx: ExtensionContext): string[] {
  const texts: string[] = [];
  for (const entry of ctx.sessionManager.getBranch()) {
    if (entry.type !== "message" || entry.message.role !== "assistant") continue;
    const content = entry.message.content;
    if (!Array.isArray(content)) continue;
    texts.push(
      content
        .filter((part): part is { type: "text"; text: string } => part.type === "text")
        .map((part) => part.text)
        .join("\n"),
    );
  }
  return texts.slice(-RECENT_MESSAGES).reverse().flatMap(commandsFromMarkdown);
}

function findCommand(row: string, commands: string[]): string | undefined {
  const text = normalize(row);
  if (text.length < 3) return undefined;
  return (
    commands.find((command) => command === text) ??
    commands.find((command) => command.includes(text)) ??
    commands.find((command) => text.includes(command))
  );
}

function captureRow(block: string, click: Click, scrollOffset: number): Promise<string | undefined> {
  return new Promise((resolve) => {
    execFile("rex", ["capture", "-b", block], { maxBuffer: 256 * 1024 * 1024 }, (error, stdout) => {
      if (error) return resolve(undefined);
      const lines = stdout.replace(/\n$/, "").split("\n");
      const rows = process.stdout.rows ?? 0;
      resolve(lines[lines.length - rows + click.y - 1 - scrollOffset]);
    });
  });
}

function rexDo(block: string, args: string[]) {
  spawn("rex", ["do", "-b", block, ...args], { detached: true, stdio: "ignore" }).unref();
}

export default function (pi: ExtensionAPI) {
  const block = process.env.REX_BLOCK;
  let enabled = false;
  let unsubscribe: (() => void) | undefined;
  let pressed: Click | undefined;
  let scrollOffset = 0;
  let pendingWheel = 0;
  let wheelTimer: ReturnType<typeof setTimeout> | undefined;

  const disable = () => {
    if (!enabled) return;
    enabled = false;
    process.stdout.write(DISABLE_MOUSE);
  };

  const flushWheel = () => {
    wheelTimer = undefined;
    if (!block || pendingWheel === 0) return;
    rexDo(block, ["client.scroll.lines", `count=${pendingWheel}`]);
    pendingWheel = 0;
  };

  const wheel = (lines: number) => {
    scrollOffset = Math.max(0, scrollOffset - lines);
    pendingWheel += lines;
    wheelTimer ??= setTimeout(flushWheel, 16);
  };

  const click = async (ctx: ExtensionContext, at: Click) => {
    if (!block) return;
    const row = await captureRow(block, at, scrollOffset);
    if (!row) return;
    const command = findCommand(row, recentCommands(ctx));
    if (!command) return;
    rexDo(block, ["run_float", `command=${command}`, `cwd=${ctx.cwd}`]);
  };

  pi.on("session_start", (_event, ctx) => {
    if (!block || ctx.mode !== "tui" || !process.stdout.isTTY) return;
    enabled = true;
    process.stdout.write(ENABLE_MOUSE);
    process.once("exit", disable);

    unsubscribe = ctx.ui.onTerminalInput((data) => {
      if (!data.includes("\x1b[<")) {
        scrollOffset = 0;
        return undefined;
      }
      for (const [, rawButton, rawX, rawY, kind] of data.matchAll(MOUSE_EVENT)) {
        const button = Number(rawButton);
        const at = { x: Number(rawX), y: Number(rawY) };
        if (button & 64) {
          wheel((button & 1 ? 1 : -1) * WHEEL_LINES);
        } else if ((button & 3) === 0 && kind === "M") {
          pressed = at;
        } else if ((button & 3) === 0 && kind === "m") {
          if (pressed?.y === at.y) void click(ctx, at);
          pressed = undefined;
        }
      }
      const rest = data.replace(MOUSE_EVENT, "");
      return rest ? { data: rest } : { consume: true };
    });
  });

  pi.on("session_shutdown", () => {
    unsubscribe?.();
    unsubscribe = undefined;
    disable();
  });
}
