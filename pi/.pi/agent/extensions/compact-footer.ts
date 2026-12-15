import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";

interface Totals {
  input: number;
  output: number;
  cost: number;
}

interface UsageLike {
  input?: number;
  output?: number;
  cost?: { total?: number };
}

function formatTokens(count: number): string {
  if (count < 1000) return `${count}`;
  if (count < 10_000) return `${(count / 1000).toFixed(1)}k`;
  if (count < 1_000_000) return `${Math.round(count / 1000)}k`;
  return `${(count / 1_000_000).toFixed(1)}M`;
}

function formatCwd(cwd: string): string {
  const home = process.env.HOME;
  if (!home || (cwd !== home && !cwd.startsWith(`${home}/`))) return cwd;
  return `~${cwd.slice(home.length)}`;
}

function compactStatus(key: string, text: string): string | undefined {
  const clean = text.replace(/\x1b\[[0-9;]*m/g, "").replace(/\s+/g, " ").trim();
  if (key === "work-context") return clean === "work context: loaded" ? undefined : `⚠ ${clean}`;
  const mcp = /^🔌 MCP: (\d+) servers? enabled$/.exec(clean);
  if (mcp) return `🔌${mcp[1]}`;
  if (clean.startsWith("🔒 Sandbox")) return "🔒";
  if (clean.startsWith("🔓 Sandbox")) return "🔓";
  return clean;
}

export default function compactFooterExtension(pi: ExtensionAPI) {
  let compact = true;
  let cache: { key: string; totals: Totals } | undefined;

  const totalsFor = (ctx: ExtensionContext): Totals => {
    const manager = ctx.sessionManager;
    const entries = manager.getEntries();
    const key = `${manager.getSessionId()}:${manager.getLeafId()}:${entries.length}`;
    if (cache?.key === key) return cache.totals;
    const totals: Totals = { input: 0, output: 0, cost: 0 };
    const add = (usage?: UsageLike) => {
      if (!usage) return;
      totals.input += usage.input ?? 0;
      totals.output += usage.output ?? 0;
      totals.cost += usage.cost?.total ?? 0;
    };
    for (const entry of entries) {
      if (entry.type === "usage") add(entry.usage as UsageLike);
      else if (entry.type === "message" && "usage" in entry.message) add(entry.message.usage as UsageLike);
      else if ((entry.type === "compaction" || entry.type === "branch_summary") && "usage" in entry) {
        add(entry.usage as UsageLike);
      }
    }
    cache = { key, totals };
    return totals;
  };

  const install = (ctx: ExtensionContext) => {
    if (ctx.mode !== "tui") return;
    if (!compact) {
      ctx.ui.setFooter(undefined);
      return;
    }
    ctx.ui.setFooter((tui, theme, footerData) => {
      const unsubscribe = footerData.onBranchChange(() => tui.requestRender());
      return {
        dispose: unsubscribe,
        invalidate() {},
        render(width: number): string[] {
          const branch = footerData.getGitBranch();
          const totals = totalsFor(ctx);
          const usage = ctx.getContextUsage();
          const percent = usage?.percent;
          const window = usage?.contextWindow ?? ctx.model?.contextWindow ?? 0;
          const contextText = `${percent == null ? "?" : Math.round(percent)}%/${formatTokens(window)}`;
          const contextColored =
            (percent ?? 0) > 90
              ? theme.fg("error", contextText)
              : (percent ?? 0) > 70
                ? theme.fg("warning", contextText)
                : theme.fg("dim", contextText);

          const stats = [
            totals.input ? `↑${formatTokens(totals.input)}` : "",
            totals.output ? `↓${formatTokens(totals.output)}` : "",
            totals.cost ? `$${totals.cost.toFixed(2)}` : "",
          ]
            .filter(Boolean)
            .join(" ");
          const dot = theme.fg("dim", " · ");
          const left = [
            theme.fg("dim", `${formatCwd(ctx.cwd)}${branch ? ` (${branch})` : ""}`),
            stats ? theme.fg("dim", stats) : "",
            contextColored,
          ]
            .filter(Boolean)
            .join(dot);

          const statuses = [...footerData.getExtensionStatuses().entries()]
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([key, text]) => compactStatus(key, text))
            .filter((text): text is string => Boolean(text))
            .join(" ");
          const model = ctx.model?.id ?? "no-model";
          const thinking = ctx.model?.reasoning ? ` • ${pi.getThinkingLevel()}` : "";
          const modelText = theme.fg("dim", `${model.replace(/^.*\//, "")}${thinking}`);
          const right = statuses ? `${statuses}${dot}${modelText}` : modelText;

          const gap = width - visibleWidth(left) - visibleWidth(right);
          if (gap >= 2) return [left + " ".repeat(gap) + right];
          return [truncateToWidth(left, width, "…"), truncateToWidth(right, width, "…")];
        },
      };
    });
  };

  pi.on("session_start", async (_event, ctx) => install(ctx));

  pi.registerCommand("footer", {
    description: "Toggle between the compact one-line footer and pi's default footer",
    handler: async (_args, ctx) => {
      compact = !compact;
      install(ctx);
      ctx.ui.notify(compact ? "Compact footer" : "Default footer", "info");
    },
  });
}
