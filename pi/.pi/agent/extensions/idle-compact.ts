import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

const IDLE_MINUTES = Number(process.env.PI_IDLE_COMPACT_MINUTES ?? 5);
const MIN_PERCENT = Number(process.env.PI_IDLE_COMPACT_MIN_PERCENT ?? 20);

/**
 * Compacts the session once after it has sat idle for IDLE_MINUTES, so the next
 * prompt starts from a summary instead of a full context. Small contexts are left alone.
 */
export default function (pi: ExtensionAPI) {
  let timer: ReturnType<typeof setTimeout> | undefined;

  const cancel = () => {
    if (timer) clearTimeout(timer);
    timer = undefined;
  };

  const compactIfStillIdle = (ctx: ExtensionContext) => {
    timer = undefined;
    if (!ctx.isIdle() || ctx.hasPendingMessages()) return;
    const usage = ctx.getContextUsage();
    if (usage?.percent == null || usage.percent < MIN_PERCENT) return;
    ctx.ui.notify(
      `Idle ${IDLE_MINUTES}m at ${Math.round(usage.percent)}% context: compacting`,
      "info"
    );
    ctx.compact({
      onError: (error) => ctx.ui.notify(`Idle compaction failed: ${error.message}`, "warning"),
    });
  };

  pi.on("agent_settled", async (_event, ctx) => {
    cancel();
    timer = setTimeout(() => compactIfStillIdle(ctx), IDLE_MINUTES * 60_000);
  });

  pi.on("input", async () => {
    cancel();
  });
  pi.on("agent_start", async () => {
    cancel();
  });
  pi.on("session_compact", async () => {
    cancel();
  });
  pi.on("session_shutdown", async () => {
    cancel();
  });
}
