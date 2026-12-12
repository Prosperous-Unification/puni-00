import { sql, type SQLWrapper } from 'drizzle-orm';

/** The persisted spelling used by the schema check and the discovery integrity read. */
export function workPackageAbbreviationGrammar(value: SQLWrapper) {
  return sql`length(${value}) BETWEEN 1 AND 20 AND ${value} GLOB '[A-Z]*' AND ${value} NOT GLOB '*[^A-Z0-9_-]*' AND instr(${value}, char(0)) = 0`;
}
