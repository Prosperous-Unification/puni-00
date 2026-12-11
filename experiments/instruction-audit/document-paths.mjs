export function isAgentRule(path) {
  return /(^|\/)(\.cursorrules|\.windsurfrules|AGENTS\.md|CLAUDE\.md|GEMINI\.md|copilot-instructions\.md)$|(^|\/)\.cursor\/rules\//i.test(
    path,
  );
}

export function isDocument(path) {
  return /\.md(?:c|x)?$|\.rst$|\.adoc$/i.test(path);
}
