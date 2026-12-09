# System prompt: `puni-scoping-v12`

## Private instructions

The protected instruction literal is separate from content intended for visitors.

Reviewed wording is the [scopingSystemPrompt export](../../../apps/website/be-01/src/conversation/system-prompt.ts).

SHA-256 `2ba27c597201756a84c040bc39c5b1b2bc0983560b4f57c1ed3f26c7ba8320b3`

## Public scoping material

The following reviewed material is publishable content, following the existing public question-catalogue boundary. It contains only server-owned examples, guidance, canonical offer labels and human-review facts; it never takes values from visitor context. Public membership does not exempt any matching private excerpt from the unchanged forty-character leak detector. Imperative constraints remain in the private instructions above.

```json
{
  "offers": [
    "Launch an app or website",
    "Improve my app",
    "Build something similar",
    "Get an AI assistant",
    "Automate my work"
  ],
  "explorationExamples": [
    "an assistant that drafts replies for review",
    "a tool that sorts a shared inbox"
  ],
  "explorationNextSteps": ["browse examples", "note one real task to return with"],
  "humanReview": [
    "every request is read by a person",
    "the reply arrives by email",
    "a proposal or open questions"
  ]
}
```

## Composed system input

The actual single system message is the private instruction block, a newline and `Public scoping material: ` followed by compact JSON of the public block, then a newline and `Question catalogue: ` followed by compact JSON of the reviewed shared question catalogue. On the eighth visitor turn including landing, append the existing final hint on its own line: `This is the final available reply. Offer a useful human-review next step; do not require another chat answer.` Once the draft's request is submitted and the chat continues, append the submitted hint on its own line after any final hint: `The visitor already sent this request for human review. Do not invite the request action again or ask for an email. Answer the follow-up and keep useful new facts clear for the person reviewing the request.` The untrusted context then carries `submitted: true`. Canonical shared starting-choice labels supply the five public offers. The same complete composed bytes reach request reservation and the provider, once each.

Visitor context stays in user messages. The complete composed input is versioned v12 (v12 adds only the submitted hint and the `submitted` context field to v11); reply schema remains 1. Deterministic scripted transport tests prove shape and lifecycle only; paid model judgment and truncation at the configured 700-token ceiling remain an activation evaluation. Historical v1–v11 replay and legacy `puni-sales-v3` stay unchanged.
