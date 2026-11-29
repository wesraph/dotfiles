/** Installed Pi integration, no network/credentials. Uses the local extension node_modules symlink convention. */
import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";
import {
	createAgentSession, CustomEditor, DefaultResourceLoader, ModelRuntime, SessionManager, SettingsManager,
} from "@earendil-works/pi-coding-agent";
import { fauxAssistantMessage, fauxProvider, InMemoryCredentialStore, type AssistantMessage } from "@earendil-works/pi-ai";
import extension from "../auto-continue-truncated.ts";

const coreUrl = new URL("./", import.meta.resolve("@earendil-works/pi-coding-agent"));
const { InteractiveMode } = await import(new URL("modes/interactive/interactive-mode.js", coreUrl).href);
const { KeybindingsManager } = await import(new URL("core/keybindings.js", coreUrl).href);

async function setup(t: TestContext, extraFactories: ExtensionFactory[] = []) {
	// Fail closed if any real provider or catalog unexpectedly tries the network.
	t.mock.method(globalThis, "fetch", () => { throw new Error("Network forbidden in continuation tests"); });
	const cwd = import.meta.dirname;
	const settingsManager = SettingsManager.inMemory({
		compaction: { enabled: false }, retry: { enabled: false }, cacheWarming: "off",
	});
	const modelRuntime = await ModelRuntime.create({
		credentials: new InMemoryCredentialStore(), modelsPath: null, refreshOnCreate: false,
	});
	const faux = fauxProvider();
	modelRuntime.registerNativeProvider(faux.provider);
	const resourceLoader = new DefaultResourceLoader({
		cwd, agentDir: cwd, settingsManager,
		noExtensions: true, noSkills: true, noPromptTemplates: true, noThemes: true, noContextFiles: true,
		extensionFactories: [extension, ...extraFactories], systemPrompt: "Test assistant.",
	});
	await resourceLoader.reload();
	assert.deepEqual(resourceLoader.getExtensions().errors, []);
	const { session } = await createAgentSession({
		cwd, agentDir: cwd, modelRuntime, model: faux.getModel(), thinkingLevel: "off", noTools: "all",
		resourceLoader, settingsManager, sessionManager: SessionManager.inMemory(cwd),
	});
	const errors = t.mock.fn();
	await session.bindExtensions({ mode: "print", onError: errors });
	t.after(() => {
		session.dispose();
		assert.equal(errors.mock.callCount(), 0, "no extension or invalid boundary errors");
	});
	const events: string[] = [];
	session.subscribe((event) => events.push(event.type));
	return { session, faux, events };
}

function autoEntries(session: Awaited<ReturnType<typeof setup>>["session"]) {
	return session.sessionManager.getEntries().filter((entry) =>
		entry.type === "custom_message" && entry.customType === "auto-continue-truncated");
}

test("installed core continues a length response to stop, keeping partial context and using a user-role instruction", { timeout: 10000 }, async (t) => {
	const { session, faux, events } = await setup(t);
	const continued = t.mock.fn((context) => {
		const partial = context.messages.findLast((message: AssistantMessage) => message.role === "assistant");
		assert.equal(partial.stopReason, "length");
		assert.deepEqual(partial.content, [{ type: "text", text: "Partial answer" }]);
		const instruction = context.messages.at(-1);
		assert.equal(instruction.role, "user");
		assert.match(instruction.content[0].text, /previous response was truncated/);
		return fauxAssistantMessage("Finished answer");
	});
	faux.setResponses([fauxAssistantMessage("Partial answer", { stopReason: "length" }), continued]);
	await session.prompt("Finish this task");
	assert.equal(continued.mock.callCount(), 1);
	assert.equal(faux.state.callCount, 2);
	assert.equal(autoEntries(session).length, 1);
	assert.equal(session.getLastAssistantText(), "Finished answer");
	assert.equal(events.filter((type) => type === "agent_start").length, 2);
	assert.equal(events.filter((type) => type === "agent_settled").length, 1);
});

test("installed core caps at three auto continuations despite repeated agent_start and resets next prompt", { timeout: 10000 }, async (t) => {
	const beforeStart = t.mock.fn();
	const { session, faux, events } = await setup(t, [(pi) => { pi.on("before_agent_start", beforeStart); }]);
	faux.setResponses(Array.from({ length: 8 }, () => fauxAssistantMessage("Still partial", { stopReason: "length" })));
	await session.prompt("First task");
	assert.equal(faux.state.callCount, 4);
	assert.equal(autoEntries(session).length, 3);
	assert.equal(beforeStart.mock.callCount(), 1);
	assert.equal(events.filter((type) => type === "agent_start").length, 4);
	await session.prompt("Second task");
	assert.equal(faux.state.callCount, 8);
	assert.equal(autoEntries(session).length, 6);
	assert.equal(beforeStart.mock.callCount(), 2);
});

test("installed core drains queued follow-up work before auto continuation", { timeout: 10000 }, async (t) => {
	const { session, faux } = await setup(t);
	const followUpResponse = t.mock.fn((context) => {
		assert.equal(context.messages.at(-1).role, "user");
		assert.equal(context.messages.at(-1).content[0].text, "Do this instead");
		assert.equal(autoEntries(session).length, 0);
		return fauxAssistantMessage("Follow-up done");
	});
	faux.setResponses([
		async () => {
			await session.prompt("Do this instead", { streamingBehavior: "followUp" });
			return fauxAssistantMessage("Partial", { stopReason: "length" });
		},
		followUpResponse,
	]);
	await session.prompt("First task");
	assert.equal(followUpResponse.mock.callCount(), 1);
	assert.equal(faux.state.callCount, 2);
	assert.equal(autoEntries(session).length, 0);
});

/** Real editor key dispatch + InteractiveMode's native Escape handler, without starting a terminal. */
function escapeEditor(t: TestContext, session: Awaited<ReturnType<typeof setup>>["session"]) {
	const ui = { requestRender: t.mock.fn() };
	const editor = new CustomEditor(ui as never, { borderColor: (text: string) => text } as never, new KeybindingsManager());
	const mode = Object.assign(Object.create(InteractiveMode.prototype), {
		runtimeHost: { session }, defaultEditor: editor, editor, ui,
		compactionQueuedMessages: [], pendingBashComponents: [],
		pendingMessagesContainer: { clear: t.mock.fn(), addChild: t.mock.fn() },
	});
	mode.setupKeyHandlers();
	return editor;
}

test("native Esc cancels an in-flight automatic continuation and does not restart it", { timeout: 10000 }, async (t) => {
	const { session, faux, events } = await setup(t);
	const editor = escapeEditor(t, session);
	const continuation = t.mock.fn((_context, options) => {
		assert.equal(session.isStreaming, true);
		assert.equal(options.signal.aborted, false);
		editor.handleInput("\x1b");
		assert.equal(options.signal.aborted, true, "real Escape handler reaches native session abort");
		return fauxAssistantMessage("Cancelled partial", { stopReason: "length" });
	});
	faux.setResponses([fauxAssistantMessage("Partial", { stopReason: "length" }), continuation]);
	await session.prompt("First task");
	assert.equal(continuation.mock.callCount(), 1);
	assert.equal(faux.state.callCount, 2);
	assert.equal(autoEntries(session).length, 1);
	assert.equal((session.messages[session.messages.length - 1] as AssistantMessage).stopReason, "aborted");
	assert.equal(events.filter((type) => type === "agent_settled").length, 1);
	assert.equal(session.isStreaming, false);
});

// Escape while another boundary handler is awaited must suppress even an already-proposed continuation.
test("native Esc during the settlement boundary suppresses the proposed continuation", { timeout: 10000 }, async (t) => {
	let editor: CustomEditor;
	const cancel = t.mock.fn(() => { editor.handleInput("\x1b"); });
	const { session, faux } = await setup(t, [(pi: ExtensionAPI) => { pi.on("agent_before_settle", cancel); }]);
	editor = escapeEditor(t, session);
	faux.setResponses([fauxAssistantMessage("Partial", { stopReason: "length" })]);
	await session.prompt("First task");
	assert.equal(cancel.mock.callCount(), 1);
	assert.equal(faux.state.callCount, 1);
	assert.equal(session.isStreaming, false);
	assert.equal(autoEntries(session).length, 1, "native core commits valid proposals on cancellation, but does not run them");
});
