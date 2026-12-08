/**
 * Session title written by the model through the update_title tool, shown first on the
 * status line (the footer lists statuses in first-set order and this extension loads before
 * the others that set one) and in the terminal title (pi derives it from the session name).
 * A user prompt in a session without a title carries a request to call the tool before any
 * other work; a run that ignores it is asked again when it settles. /update-title asks again.
 */
import type {
	ExtensionAPI,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";

const STATUS_KEY: string = "title";
const TOOL_NAME: string = "update_title";
const COMMAND_NAME: string = "update-title";
const CUSTOM_TYPE: string = "title-request";
const MAX_TITLE_LENGTH: number = 40;
const ELLIPSIS: string = "…";
const COMPLETED_OUTCOME: string = "completed";
const START_TITLE_PROMPT: string = `Before any other tool call or reply, call ${TOOL_NAME} with a title of at most five words naming the main subject of the user's request. Then carry on with the user's request.`;
const FIRST_TITLE_PROMPT: string = `Call ${TOOL_NAME} with a title of at most five words naming what the user is asking for in this session. Make no other tool call and write nothing else.`;
const UPDATE_TITLE_PROMPT: string = `Call ${TOOL_NAME} with a title of at most five words naming the task the user has been working on in this session so far, judged from the whole conversation and not from this message. Make no other tool call and write nothing else.`;

/** The up-front title request a user prompt in an untitled, UI session carries. */
function upfrontTitleRequest(
	hasUI: boolean,
	sessionName: string | undefined,
): { customType: string; content: string; display: boolean } | undefined {
	return hasUI && sessionName === undefined
		? { customType: CUSTOM_TYPE, content: START_TITLE_PROMPT, display: false }
		: undefined;
}

export default function sessionTitle(pi: ExtensionAPI) {
	let wantsTitle = false;
	let titling = false;
	let retitle = false;

	// An empty value keeps the slot (undefined would drop it), so the title leads the line once set.
	function show(ctx: ExtensionContext, name: string | undefined): void {
		ctx.ui.setStatus(STATUS_KEY, name ?? "");
	}

	pi.registerTool({
		name: TOOL_NAME,
		label: "Update title",
		description:
			"Set the session title: a few words naming the task, shown in the status bar and the terminal title. Call it alone, never next to another tool call.",
		parameters: Type.Object({
			title: Type.String({ description: "The new title, at most five words" }),
		}),
		async execute(_toolCallId, params) {
			const title = params.title.trim();
			if (!title) throw new Error("The title must not be empty.");
			const shown =
				title.length > MAX_TITLE_LENGTH
					? title.slice(0, MAX_TITLE_LENGTH - 1) + ELLIPSIS
					: title;
			// The call that ends a titling run disarms it, so a steer answered later in the same
			// outer run cannot end on a title; a model calling the tool on its own never cuts a run short.
			const end = titling;
			titling = false;
			pi.setSessionName(shown);
			return {
				content: [{ type: "text", text: `Session title: ${shown}` }],
				details: { title: shown },
				terminate: end,
			};
		},
	});

	pi.registerCommand(COMMAND_NAME, {
		description: "Have the agent re-title the session from the conversation so far",
		handler: async (_args, ctx) => {
			if (!ctx.isIdle()) {
				// Sent now, the message would be drained inside the running loop and the title call
				// would end that run, hiding the reply from the stop notification; it goes out as
				// its own run once this one settles.
				retitle = true;
				return;
			}
			retitle = false;
			titling = true;
			pi.sendMessage(
				{ customType: CUSTOM_TYPE, content: UPDATE_TITLE_PROMPT, display: false },
				{ triggerTurn: true, deliverAs: "followUp" },
			);
		},
	});

	// A user prompt arms the request and ends any titling; the runs titling starts are not user prompts.
	pi.on("before_agent_start", (event, ctx) => {
		if (event.messageType !== "user") return;
		wantsTitle = true;
		titling = false;
		// Pi appends the returned message after the prompt, so the request lands as the run's most
		// recent instruction: the model titles before any other work, then carries on in the same run.
		// titling stays false so the tool call cannot terminate the run; the settle fallback below
		// still covers a run that ignores this.
		const request = upfrontTitleRequest(ctx.hasUI, pi.getSessionName());
		if (request !== undefined) return { message: request };
	});

	// Loaded after auto-continue-truncated (alphabetical), so a truncated reply's own continuation
	// is requested first; running before it would replace that continuation with the title request.
	pi.on("agent_before_settle", (event, ctx) => {
		if (
			event.outcome !== COMPLETED_OUTCOME ||
			event.continue ||
			event.context.pendingMessages.length > 0
		)
			return;
		let request: string | undefined;
		if (retitle) request = UPDATE_TITLE_PROMPT;
		else if (wantsTitle && ctx.hasUI && pi.getSessionName() === undefined)
			request = FIRST_TITLE_PROMPT;
		if (request === undefined) return;
		retitle = false;
		wantsTitle = false;
		titling = true;
		return {
			entries: [
				...event.entries,
				{ type: "custom_message", customType: CUSTOM_TYPE, content: request, display: false },
			],
			continue: true,
		};
	});

	// A run that never called the tool disarms when it settles.
	pi.on("agent_settled", () => {
		titling = false;
	});

	// Requests belong to the session they were made in.
	pi.on("session_start", (_event, ctx) => {
		wantsTitle = false;
		retitle = false;
		show(ctx, pi.getSessionName());
	});
	pi.on("session_info_changed", (event, ctx) => show(ctx, event.name));
}
