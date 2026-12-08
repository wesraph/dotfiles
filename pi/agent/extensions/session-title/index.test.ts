/**
 * Run: node --test index.test.ts
 */
import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import test, { mock } from "node:test";
import extension from "./index.ts";

type Handler = (event: any, ctx: any) => unknown;
interface TitleResult {
	content: { type: string; text: string }[];
	details: { title: string };
	terminate: boolean;
}
interface Tool {
	name: string;
	label: string;
	description: string;
	parameters: { properties: { title: { type: string } }; required: string[] };
	execute: (
		id: string,
		params: { title: string },
		signal: unknown,
		onUpdate: unknown,
		ctx: unknown,
	) => Promise<TitleResult>;
}
type Status = ReturnType<typeof mock.fn<(key: string, text: string | undefined) => void>>;

const TOOL_NAME = "update_title";
const COMMAND_NAME = "update-title";
const MAX_TITLE_LENGTH = 40;
const START_TITLE_PROMPT =
	"Before any other tool call or reply, call update_title with a title of at most five words naming the main subject of the user's request. Then carry on with the user's request.";
const FIRST_TITLE_PROMPT =
	"Call update_title with a title of at most five words naming what the user is asking for in this session. Make no other tool call and write nothing else.";
const UPDATE_TITLE_PROMPT =
	"Call update_title with a title of at most five words naming the task the user has been working on in this session so far, judged from the whole conversation and not from this message. Make no other tool call and write nothing else.";
const TITLE_REQUEST = {
	type: "custom_message",
	customType: "title-request",
	content: FIRST_TITLE_PROMPT,
	display: false,
};
const COMPLETED_SETTLE = {
	outcome: "completed",
	continue: false,
	context: { pendingMessages: [] as unknown[] },
	entries: [{ type: "custom", customType: "earlier" }],
};

function lastStatus(status: Status): unknown[] | undefined {
	const calls = status.mock.calls;
	return calls[calls.length - 1]?.arguments;
}

/** The real pi emits session_info_changed from inside setSessionName; so does the stub. */
function setup(hasUI = true, isIdle: () => boolean = () => true) {
	const handlers = new Map<string, Handler>();
	let sessionName: string | undefined;
	let tool: Tool | undefined;
	let command: Handler | undefined;
	let commandName: string | undefined;
	const pi = {
		on: (name: string, handler: Handler) => handlers.set(name, handler),
		registerTool: (definition: Tool) => (tool = definition),
		registerCommand: (name: string, options: { handler: Handler }) => {
			commandName = name;
			command = options.handler;
		},
		setSessionName: mock.fn((name: string) => {
			sessionName = name.replace(/[\r\n]+/g, " ").trim() || undefined;
			handlers.get("session_info_changed")?.({ name: sessionName }, ctx);
		}),
		getSessionName: () => sessionName,
		sendMessage: mock.fn(),
	};
	extension(pi as never);
	const ctx = {
		hasUI,
		isIdle,
		ui: {
			setStatus: mock.fn<(key: string, text: string | undefined) => void>(),
		},
	};
	const fire = async (event: string, payload: object = {}) => {
		const result = handlers.get(event)?.(payload, ctx);
		await setImmediate();
		return result;
	};
	const title = (text: string): Promise<TitleResult> => {
		if (!tool) throw new Error("tool not registered");
		return tool.execute("call", { title: text }, undefined, undefined, ctx);
	};
	return {
		ctx,
		fire,
		title,
		tool: () => tool,
		commandName: () => commandName,
		runCommand: () => command?.("", ctx),
		sendMessage: pi.sendMessage,
	};
}

test("update_title names the session and shows the title next to the quota; session_start shows it again", async () => {
	const { ctx, title, fire, tool, commandName } = setup();
	assert.equal(tool()?.name, TOOL_NAME);
	assert.equal(tool()?.label, "Update title");
	assert.match(tool()?.description ?? "", /Call it alone, never next to another tool call\./);
	assert.equal(tool()?.parameters.properties.title.type, "string");
	assert.deepEqual(tool()?.parameters.required, ["title"]);
	assert.equal(commandName(), COMMAND_NAME);
	assert.deepEqual(await title("Fix login bug"), {
		content: [{ type: "text", text: "Session title: Fix login bug" }],
		details: { title: "Fix login bug" },
		terminate: false,
	});
	assert.deepEqual(lastStatus(ctx.ui.setStatus), ["title", "Fix login bug"]);
	const calls = ctx.ui.setStatus.mock.callCount();
	await fire("session_start");
	assert.equal(ctx.ui.setStatus.mock.callCount(), calls + 1);
	assert.deepEqual(lastStatus(ctx.ui.setStatus), ["title", "Fix login bug"]);
});

test("a title at the cap is kept whole and one past it is cut with an ellipsis", async () => {
	const { ctx, title } = setup();
	await title("x".repeat(MAX_TITLE_LENGTH));
	assert.equal(lastStatus(ctx.ui.setStatus)?.[1], "x".repeat(MAX_TITLE_LENGTH));
	await title("y".repeat(MAX_TITLE_LENGTH + 1));
	assert.equal(
		lastStatus(ctx.ui.setStatus)?.[1],
		`${"y".repeat(MAX_TITLE_LENGTH - 1)}…`,
	);
});

test("an empty title is refused before it reaches the session", async () => {
	const { ctx, title } = setup();
	await assert.rejects(title("   "), /The title must not be empty/);
	assert.equal(ctx.ui.setStatus.mock.callCount(), 0);
});

test("the first reply of an untitled session asks for a title once", async () => {
	const { fire } = setup();
	await fire("before_agent_start", { messageType: "user" });
	const result = (await fire("agent_before_settle", COMPLETED_SETTLE)) as {
		entries: unknown[];
		continue: boolean;
	};
	assert.equal(result.continue, true);
	assert.deepEqual(result.entries, [{ type: "custom", customType: "earlier" }, TITLE_REQUEST]);
	assert.equal(await fire("agent_before_settle", COMPLETED_SETTLE), undefined);
	// The /update-title run (a custom start) is not a user prompt either: it cannot arm a request.
	await fire("before_agent_start", { messageType: "custom" });
	assert.equal(await fire("agent_before_settle", COMPLETED_SETTLE), undefined);
});

test("the first user prompt of an untitled session carries the title request up front", async () => {
	const { fire, title } = setup();
	const result = (await fire("before_agent_start", { messageType: "user" })) as {
		message: unknown;
	};
	assert.deepEqual(result.message, {
		customType: "title-request",
		content: START_TITLE_PROMPT,
		display: false,
	});
	// Titling up front must not cut the run short: the model carries on with the request.
	assert.equal((await title("Named up front")).terminate, false);

	const again = setup();
	await again.fire("before_agent_start", { messageType: "user" });
	const second = (await again.fire("before_agent_start", {
		messageType: "user",
	})) as { message?: unknown };
	assert.ok(second.message, "an untitled session asks again on the next user prompt");

	const named = setup();
	await named.title("Named by /name");
	assert.equal(await named.fire("before_agent_start", { messageType: "user" }), undefined);

	const headless = setup(false);
	assert.equal(await headless.fire("before_agent_start", { messageType: "user" }), undefined);

	const custom = setup();
	assert.equal(await custom.fire("before_agent_start", { messageType: "custom" }), undefined);
});

test("only a run the extension asked for ends on the tool call", async () => {
	const own = setup();
	assert.equal(
		(await own.title("On its own")).terminate,
		false,
		"an unsolicited call must not cut the user's run short",
	);
	await own.runCommand();
	assert.equal((await own.title("After /update-title")).terminate, true);
	await own.fire("before_agent_start", { messageType: "user" });
	assert.equal((await own.title("Next user prompt")).terminate, false);

	const first = setup();
	await first.fire("before_agent_start", { messageType: "user" });
	await first.fire("agent_before_settle", COMPLETED_SETTLE);
	assert.equal((await first.title("After the first reply")).terminate, true);
	// The call that ended the title run disarmed it: a steer answered in the same outer run cannot.
	assert.equal((await first.title("Answering the steer")).terminate, false);

	const retry = setup();
	await retry.fire("before_agent_start", { messageType: "user" });
	await retry.fire("agent_before_settle", COMPLETED_SETTLE);
	await assert.rejects(retry.title("  "), /The title must not be empty/);
	assert.equal((await retry.title("Retried")).terminate, true, "a refused title keeps the run armed");
	await retry.fire("agent_settled");
	assert.equal((await retry.title("Next run")).terminate, false);
});

test("no request without a UI, in a titled session, or once the agent titled it itself", async () => {
	const noUI = setup(false);
	await noUI.fire("before_agent_start", { messageType: "user" });
	assert.equal(await noUI.fire("agent_before_settle", COMPLETED_SETTLE), undefined);

	const titled = setup();
	await titled.title("Named by /name");
	await titled.fire("before_agent_start", { messageType: "user" });
	assert.equal(await titled.fire("agent_before_settle", COMPLETED_SETTLE), undefined);

	const selfTitled = setup();
	await selfTitled.fire("before_agent_start", { messageType: "user" });
	await selfTitled.title("Named during the run");
	assert.equal(await selfTitled.fire("agent_before_settle", COMPLETED_SETTLE), undefined);
});

test("an unclean settlement asks nothing yet and still asks after the next clean one", async () => {
	const { fire } = setup();
	await fire("before_agent_start", { messageType: "user" });
	for (const patch of [
		{ outcome: "aborted" },
		{ outcome: "error" },
		{ continue: true },
		{ context: { pendingMessages: [{ role: "user", content: "queued" }] } },
	]) {
		assert.equal(
			await fire("agent_before_settle", { ...COMPLETED_SETTLE, ...patch }),
			undefined,
			JSON.stringify(patch),
		);
	}
	const result = (await fire("agent_before_settle", COMPLETED_SETTLE)) as { continue: boolean };
	assert.equal(result.continue, true);
});

test("session_start claims the first slot of the status line before there is a title", async () => {
	const { ctx, fire } = setup();
	await fire("session_start");
	assert.deepEqual(ctx.ui.setStatus.mock.calls.map((call) => call.arguments), [["title", ""]]);
});

test("the status entry follows /name, and clearing the name keeps the slot empty", async () => {
	const { ctx, title, fire } = setup();
	await title("First name");
	await fire("session_info_changed", { name: "Renamed" });
	assert.deepEqual(lastStatus(ctx.ui.setStatus), ["title", "Renamed"]);
	await fire("session_info_changed", { name: undefined });
	assert.deepEqual(lastStatus(ctx.ui.setStatus), ["title", ""]);
});

test("/update-title while idle sends a hidden message that starts a turn", async () => {
	const { runCommand, sendMessage, title } = setup();
	await runCommand();
	assert.deepEqual(sendMessage.mock.calls[0].arguments, [
		{ customType: "title-request", content: UPDATE_TITLE_PROMPT, display: false },
		{ triggerTurn: true, deliverAs: "followUp" },
	]);
	assert.equal((await title("After /update-title")).terminate, true);
});

test("/update-title mid-run waits for the run to settle, then goes out as its own run", async () => {
	const { fire, title, runCommand, sendMessage } = setup(true, () => false);
	await title("Already named");
	await runCommand();
	assert.equal(sendMessage.mock.callCount(), 0, "nothing is queued into the running loop");
	assert.equal((await title("Still the user's run")).terminate, false);
	await fire("turn_end");
	const result = (await fire("agent_before_settle", COMPLETED_SETTLE)) as {
		entries: unknown[];
		continue: boolean;
	};
	assert.equal(result.continue, true);
	assert.deepEqual(result.entries, [
		{ type: "custom", customType: "earlier" },
		{ type: "custom_message", customType: "title-request", content: UPDATE_TITLE_PROMPT, display: false },
	]);
	assert.equal((await title("After the settle boundary")).terminate, true);
	assert.equal(await fire("agent_before_settle", COMPLETED_SETTLE), undefined);
});

test("an explicit retitle outranks the automatic first-title request", async () => {
	const { fire, runCommand } = setup(true, () => false);
	await fire("before_agent_start", { messageType: "user" });
	await runCommand();
	await fire("turn_end");
	const result = (await fire("agent_before_settle", COMPLETED_SETTLE)) as { entries: { content?: string }[] };
	const request = result.entries[result.entries.length - 1];
	assert.equal(request.content, UPDATE_TITLE_PROMPT);
});

test("an idle /update-title drops a retitle latched by a run that never settled", async () => {
	let idle = false;
	const { fire, title, runCommand, sendMessage } = setup(true, () => idle);
	await runCommand();
	assert.equal(sendMessage.mock.callCount(), 0);
	idle = true;
	await runCommand();
	assert.equal(sendMessage.mock.callCount(), 1);
	assert.equal((await title("From the idle run")).terminate, true);
	assert.equal(await fire("agent_before_settle", COMPLETED_SETTLE), undefined, "no second request");

	const switched = setup(true, () => false);
	await switched.runCommand();
	await switched.fire("session_start");
	assert.equal(await switched.fire("agent_before_settle", COMPLETED_SETTLE), undefined, "a latched retitle stays with its session");
});
