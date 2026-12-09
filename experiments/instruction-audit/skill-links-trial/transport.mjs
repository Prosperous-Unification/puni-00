import { Buffer } from 'node:buffer';

function objectEnd(text, start) {
  let depth = 0,
    quoted = false;
  for (let i = start; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '\\') i++;
      else if (char === '"') quoted = false;
    } else if (char === '"') quoted = true;
    else if (char === '{' || char === '[') depth++;
    // Proof: without this check JSON.parse accepted duplicate edits keys and discarded the first list.
    else if (char === ',' && depth === 1) return null;
    else if ((char === '}' || char === ']') && --depth === 0) return i + 1;
  }
  return null;
}

/** Return every complete edit object, preserving original UTF-8 bytes and half-open offsets. */
export function findEditEnvelopes(text) {
  const found = [];
  const firstKey = /\{\s*("(?:[^"\\]|\\.)*")\s*:/g;
  for (const match of text.matchAll(firstKey)) {
    let key;
    try {
      key = JSON.parse(match[1]);
    } catch {
      continue;
    }
    if (key !== 'edits') continue;
    const end = objectEnd(text, match.index);
    if (end === null) continue;
    const json = text.slice(match.index, end);
    let parsed;
    try {
      parsed = JSON.parse(json);
    } catch {
      continue;
    }
    if (Object.keys(parsed).length !== 1 || !Array.isArray(parsed.edits) || !parsed.edits.length)
      continue;
    const from = Buffer.byteLength(text.slice(0, match.index));
    found.push({ from, to: from + Buffer.byteLength(json), json });
  }
  return found;
}
