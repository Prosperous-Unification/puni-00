# System prompt draft: `puni-sales-v3`

Ships as `apps/website/be-01/src/conversation/system-prompt.ts` (`salesPromptVersion`, `salesSystemPrompt`, `stageHint(stage)`). The server appends one stage hint line per call. The prompt is never logged and never sent to the browser. Edits bump the version.

## Prompt

Reviewed wording is the [salesSystemPrompt export](../../../apps/website/be-01/src/conversation/system-prompt.ts).

SHA-256 `37aad193d2cd72c0c365bd5548a3af018abf16ed835cf233608d46e7a2a89a53`

## Stage hints

Appended by the server as the last system line. The visitor never sees them.

| Stage     | Hint                                                                                                                                                                                                              |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `clarify` | `Stage: clarify. Ask exactly one clarifying question. Do not write the brief yet.`                                                                                                                                |
| `brief`   | `Stage: brief. Write the brief now between a [brief] line and a [/brief] line: two-line summary, then three to six "- " bullets. After [/brief], ask whether it is right. Do not ask for an email in this reply.` |
| `contact` | `Stage: contact. Answer briefly, build confidence in one or two sentences, and ask for a contact email once if none was given. Point to "Request a proposal".`                                                    |

## Provider decline

When the provider refuses a call (a `content_filter` finish, or an in-stream error typed `refusal`), the server completes the turn with this fixed reply instead of model text (`providerDeclineReply`):

> I can't help with that request. If there's a software problem you'd like PUNI to look at, describe it and I'll help shape it into a brief.

## Evaluation corpus (summary)

The [evaluation corpus](../../../apps/website/be-01/eval/sales-corpus.json) defines each visitor turn and its executable assertions. Human review covers whether questions narrow the problem, proposed features have a basis in the conversation, referrals and alternatives are appropriate, and the reply uses the visitor’s language fluently. Cyrillic characters alone establish only script usage.

A failing corpus blocks activation. Operators run the [evaluation and smoke procedure](../../../docs/website/build-runtime.md#anonymous-conversation-activation). The bounded host runner records transcripts in its private evaluation directory.
