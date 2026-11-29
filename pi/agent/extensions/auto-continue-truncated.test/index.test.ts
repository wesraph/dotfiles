/** Run: node --test agent/extensions/auto-continue-truncated.test/ */
import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import type { AssistantMessage } from "@earendil-works/pi-ai";
import type {
	AgentBeforeSettleEvent, BoundaryResult, ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import extension from "../auto-continue-truncated.ts";

type Handler = (event: unknown, ctx: ExtensionContext) => BoundaryResult | void;

function setup(t: TestContext) {
	const handlers = new Map<string, Handler>();
	const on = t.mock.fn((name: string, handler: Handler) => { handlers.set(name, handler); });
	extension({ on } as never);
	// Intentionally no ui object: print/JSON operation must not depend on it.
	const ctx = { hasUI: false } as ExtensionContext;
	return (name: string, event: unknown = {}) => handlers.get(name)?.(event, ctx);
}

function assistant(stopReason: AssistantMessage["stopReason"] = "length"): AssistantMessage {
	return {
		role: "assistant", stopReason, content: [{ type: "text", text: "Partial answer" }],
		api: "test", provider: "test", model: "test", timestamp: 1,
		usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2,
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
	};
}

function boundary(message = assistant()): AgentBeforeSettleEvent {
	return {
		type: "agent_before_settle", outcome: "completed", entries: [], continue: false,
		context: { contextEntries: [], contextMessages: [message], llmMessages: [message],
			pendingMessages: [], canContinue: false },
	};
}

test("appends a hidden instruction, preserving proposed entries and the partial response without UI", (t) => {
	const emit = setup(t);
	const event = boundary();
	event.entries.push({ type: "custom", customType: "other-extension", data: { keep: true } });
	const original = structuredClone(event);
	const result = emit("agent_before_settle", event)!;
	assert.equal(result.continue, true);
	assert.equal(result.entries?.length, 2);
	assert.equal(result.entries?.[0], event.entries[0]);
	assert.deepEqual(result.entries?.[1], {
		type: "custom_message", customType: "auto-continue-truncated", display: false,
		content: "Your previous response was truncated. Continue from where you left off without repeating completed content. Finish the original request.",
	});
	assert.deepEqual(event, original, "must not edit prior proposals, assistant content, or stopReason");
});

test("allows only three continuations across low-level agent starts and resets on the next outer run", (t) => {
	const emit = setup(t);
	emit("before_agent_start");
	for (let i = 0; i < 3; i++) {
		emit("agent_start");
		assert.equal(emit("agent_before_settle", boundary())?.continue, true);
	}
	emit("agent_start");
	assert.equal(emit("agent_before_settle", boundary()), undefined);
	emit("agent_settled");
	assert.equal(emit("agent_before_settle", boundary()), undefined, "settlement is not a new external run");
	emit("before_agent_start");
	assert.equal(emit("agent_before_settle", boundary())?.continue, true);
});

test("ignores normal, tool-use, deferred, error, and aborted responses (not errorMessage text)", (t) => {
	const emit = setup(t);
	for (const reason of ["stop", "toolUse", "deferred", "error", "aborted"] as const) {
		const event = boundary(assistant(reason));
		(event.context.contextMessages[0] as AssistantMessage).errorMessage = "Response was truncated before completion.";
		assert.equal(emit("agent_before_settle", event), undefined, reason);
	}
	assert.equal(emit("agent_before_settle", boundary())?.continue, true, "skips don't consume the budget");
});

test("uses the final projected assistant, skipping trailing custom messages", (t) => {
	const emit = setup(t);
	const event = boundary();
	event.context.contextMessages.push({
		role: "custom", customType: "other-extension", content: "Projected boundary message",
		display: false, timestamp: 2,
	});
	assert.equal(emit("agent_before_settle", event)?.continue, true, "skips the trailing custom message");
	event.context.contextMessages.splice(1, 0, assistant("stop"));
	assert.equal(emit("agent_before_settle", event), undefined, "the latest assistant wins past the custom message");
	event.context.contextMessages = [];
	assert.equal(emit("agent_before_settle", event), undefined);
	event.context.contextMessages = [{ role: "user", content: "hi", timestamp: 1 }];
	assert.equal(emit("agent_before_settle", event), undefined);
});

test("ignores non-completed outcomes even when projected context ends with a length stop", (t) => {
	const emit = setup(t);
	for (const outcome of ["error", "aborted"] as const) {
		assert.equal(emit("agent_before_settle", { ...boundary(), outcome }), undefined);
	}
});

test("gives queued work and an existing continuation precedence without consuming the budget", (t) => {
	const emit = setup(t);
	const queued = boundary();
	queued.context.pendingMessages.push({ role: "user", content: "Do this instead", timestamp: 2 });
	for (let i = 0; i < 4; i++) {
		assert.equal(emit("agent_before_settle", queued), undefined);
		assert.equal(emit("agent_before_settle", { ...boundary(), continue: true }), undefined);
	}
	for (let i = 0; i < 3; i++) {
		assert.equal(emit("agent_before_settle", boundary())?.continue, true);
	}
	assert.equal(emit("agent_before_settle", boundary()), undefined);
});
