import type { AssistantMessage } from "@earendil-works/pi-ai";
import type { AgentBeforeSettleEvent, ExtensionAPI } from "@earendil-works/pi-coding-agent";

const MAX_AUTO_CONTINUATIONS: number = 3;
const TRUNCATED_STOP_REASON: AssistantMessage["stopReason"] = "length";
const COMPLETED_OUTCOME: AgentBeforeSettleEvent["outcome"] = "completed";
const CUSTOM_TYPE: string = "auto-continue-truncated";
const CONTINUATION_PROMPT: string =
	"Your previous response was truncated. Continue from where you left off without repeating completed content. Finish the original request.";

export default function autoContinueTruncated(pi: ExtensionAPI) {
	let continuations = 0;

	// This fires once per outer run; agent_start also fires for each continuation.
	pi.on("before_agent_start", () => {
		continuations = 0;
	});

	// Let native retries, compaction, and queued user work finish first.
	pi.on("agent_before_settle", (event) => {
		if (
			event.outcome !== COMPLETED_OUTCOME ||
			event.continue ||
			event.context.pendingMessages.length > 0
		) return;
		if (continuations >= MAX_AUTO_CONTINUATIONS) return;

		let lastAssistant: AssistantMessage | undefined;
		for (let i = event.context.contextMessages.length - 1; i >= 0; i--) {
			const message = event.context.contextMessages[i];
			if (message.role === "assistant") {
				lastAssistant = message;
				break;
			}
		}
		if (lastAssistant?.stopReason !== TRUNCATED_STOP_REASON) return;

		continuations += 1;
		return {
			entries: [...event.entries, {
				type: "custom_message",
				customType: CUSTOM_TYPE,
				content: CONTINUATION_PROMPT,
				display: false,
			}],
			continue: true,
		};
	});
}
