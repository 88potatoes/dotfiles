import { existsSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import {
	createBashToolDefinition,
	createEditToolDefinition,
	createLocalBashOperations,
	createReadToolDefinition,
	createWriteToolDefinition,
} from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";

// Lets the agent and the user move the working directory of read/write/edit/bash
// mid-session (e.g. into a git worktree). Context files and skills still come
// from the directory pi started in.

const ENTRY_TYPE = "workdir";

function expand(path: string, from: string): string {
	const trimmed = path.trim();
	if (trimmed === "~") return homedir();
	if (trimmed.startsWith("~/")) return resolve(homedir(), trimmed.slice(2));
	return resolve(from, trimmed);
}

export default function workdirExtension(pi: ExtensionAPI) {
	const startCwd = process.cwd();
	let cwd = startCwd;

	const setStatus = (ctx: ExtensionContext) => {
		if (!ctx.hasUI) return;
		ctx.ui.setStatus("workdir", cwd === startCwd ? undefined : ctx.ui.theme.fg("accent", `cwd: ${cwd}`));
	};

	const change = (target: string, ctx: ExtensionContext): string => {
		const next = expand(target || startCwd, cwd);
		if (!existsSync(next) || !statSync(next).isDirectory()) {
			throw new Error(`Not a directory: ${next}`);
		}
		cwd = next;
		pi.appendEntry(ENTRY_TYPE, { cwd });
		setStatus(ctx);
		return cwd;
	};

	const withCwd = <T extends object>(ctx: T): T =>
		new Proxy(ctx, {
			get(target, key) {
				if (key === "cwd") return cwd;
				const value = Reflect.get(target, key, target);
				return typeof value === "function" ? value.bind(target) : value;
			},
		});

	for (const tool of [
		createReadToolDefinition(startCwd),
		createWriteToolDefinition(startCwd),
		createEditToolDefinition(startCwd),
		createBashToolDefinition(startCwd),
	]) {
		pi.registerTool({
			...tool,
			execute: (id, params, signal, onUpdate, ctx) =>
				(tool.execute as (...args: unknown[]) => ReturnType<typeof tool.execute>)(
					id,
					params,
					signal,
					onUpdate,
					withCwd(ctx),
				),
		});
	}

	pi.registerTool({
		name: "cd",
		label: "cd",
		description:
			"Change the working directory used by read, write, edit and bash for the rest of the session. " +
			"Relative paths resolve from the current working directory; omit path to return to the starting directory.",
		parameters: Type.Object({
			path: Type.Optional(Type.String({ description: "Directory to switch to (absolute, relative or ~/...)" })),
		}),
		async execute(_id, params, _signal, _onUpdate, ctx) {
			const now = change(params.path ?? "", ctx);
			return { content: [{ type: "text", text: `Working directory: ${now}` }], details: { cwd: now } };
		},
	});

	pi.registerCommand("cd", {
		description: "Change the working directory for read/write/edit/bash (no argument: back to start)",
		handler: async (args, ctx) => {
			try {
				ctx.ui.notify(`Working directory: ${change(args ?? "", ctx)}`, "info");
			} catch (error) {
				ctx.ui.notify(error instanceof Error ? error.message : String(error), "error");
			}
		},
	});

	pi.on("user_bash", () => {
		if (cwd === startCwd) return undefined;
		const local = createLocalBashOperations();
		return { operations: { ...local, exec: (command, _cwd, options) => local.exec(command, cwd, options) } };
	});

	pi.on("before_agent_start", (event) => {
		event.systemPromptOptions.cwd = cwd;
		return undefined;
	});

	pi.on("session_start", (_event, ctx) => {
		cwd = startCwd;
		for (const entry of ctx.sessionManager.getBranch()) {
			const saved =
				entry.type === "custom" && entry.customType === ENTRY_TYPE
					? (entry.data as { cwd?: string } | undefined)?.cwd
					: entry.type === "message" && entry.message.role === "toolResult" && entry.message.toolName === "cd"
						? (entry.message.details as { cwd?: string } | undefined)?.cwd
						: undefined;
			if (saved && existsSync(saved)) cwd = saved;
		}
		setStatus(ctx);
	});
}
