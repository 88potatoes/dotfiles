import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

const IDLE_MINUTES = Number(process.env.PI_IDLE_COMPACT_MINUTES ?? 5);
const MIN_PERCENT = Number(process.env.PI_IDLE_COMPACT_MIN_PERCENT ?? 20);
const STATUS_KEY = "idle-compact";

/**
 * Compacts the session once after it has sat idle for IDLE_MINUTES, so the next
 * prompt starts from a summary instead of a full context. Small contexts are left alone.
 * The footer status shows when it will run and why it last skipped.
 */
export default function (pi: ExtensionAPI) {
  let timer: ReturnType<typeof setTimeout> | undefined;

  const cancel = (ctx?: ExtensionContext) => {
    if (timer) clearTimeout(timer);
    timer = undefined;
    ctx?.ui.setStatus(STATUS_KEY, undefined);
  };

  const compactIfStillIdle = (ctx: ExtensionContext) => {
    timer = undefined;
    if (!ctx.isIdle() || ctx.hasPendingMessages()) {
      ctx.ui.setStatus(STATUS_KEY, "idle-compact: skipped, busy");
      return;
    }
    const usage = ctx.getContextUsage();
    if (usage?.percent == null) {
      ctx.ui.setStatus(STATUS_KEY, "idle-compact: skipped, context size unknown");
      return;
    }
    if (usage.percent < MIN_PERCENT) {
      ctx.ui.setStatus(
        STATUS_KEY,
        `idle-compact: skipped, ${Math.round(usage.percent)}% < ${MIN_PERCENT}%`
      );
      return;
    }
    ctx.ui.setStatus(STATUS_KEY, "idle-compact: compacting");
    ctx.ui.notify(
      `Idle ${IDLE_MINUTES}m at ${Math.round(usage.percent)}% context: compacting`,
      "info"
    );
    ctx.compact({
      onComplete: () => ctx.ui.setStatus(STATUS_KEY, undefined),
      onError: (error) => {
        ctx.ui.setStatus(STATUS_KEY, "idle-compact: failed");
        ctx.ui.notify(`Idle compaction failed: ${error.message}`, "warning");
      },
    });
  };

  pi.on("agent_settled", async (_event, ctx) => {
    cancel(ctx);
    const percent = ctx.getContextUsage()?.percent;
    if (percent == null || percent < MIN_PERCENT) return;
    const at = new Date(Date.now() + IDLE_MINUTES * 60_000);
    const hhmm = at.toTimeString().slice(0, 5);
    ctx.ui.setStatus(STATUS_KEY, `idle-compact: ${hhmm}`);
    timer = setTimeout(() => compactIfStillIdle(ctx), IDLE_MINUTES * 60_000);
  });

  pi.on("input", async (_event, ctx) => {
    cancel(ctx);
  });
  pi.on("agent_start", async (_event, ctx) => {
    cancel(ctx);
  });
  pi.on("session_compact", async (_event, ctx) => {
    cancel(ctx);
  });
  pi.on("session_shutdown", async () => {
    cancel();
  });
}
