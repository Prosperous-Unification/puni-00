export const NOTICE_REASONS = ['opened', 'aged', 'digest'] as const;
export type NoticeReason = (typeof NOTICE_REASONS)[number];
export const NOTICE_STATES = ['queued', 'leased', 'delivered', 'failed', 'undeliverable'] as const;
export type NoticeState = (typeof NOTICE_STATES)[number];
export const NOTICE_CHANNELS = ['openclaw'] as const;
export type NoticeChannel = (typeof NOTICE_CHANNELS)[number];
export const UNDELIVERABLE_REASONS = ['no_address', 'no_access'] as const;
export type UndeliverableReason = (typeof UNDELIVERABLE_REASONS)[number];
export const REPORT_OUTCOMES = ['ok', 'error', 'lost'] as const;
export type ReportOutcome = (typeof REPORT_OUTCOMES)[number];
/** The notice retry cap (design D8): the fifth failure or expiry ends retries. */
export const NOTICE_ATTEMPT_CAP = 5;

const isWord =
  <T extends string>(words: readonly T[]) =>
  (value: unknown): value is T =>
    typeof value === 'string' && (words as readonly string[]).includes(value);
export const isNoticeReason = isWord(NOTICE_REASONS);
export const isNoticeState = isWord(NOTICE_STATES);
export const isNoticeChannel = isWord(NOTICE_CHANNELS);
export const isUndeliverableReason = isWord(UNDELIVERABLE_REASONS);
const isReportOutcome = isWord(REPORT_OUTCOMES);

function asRecord(value: unknown, where: string, what: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`${where}: ${what} is not an object`);
  }
  return value as Record<string, unknown>;
}

function asInteger(value: unknown, where: string, what: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new Error(`${where}: ${what} is not an integer`);
  }
  return value;
}

/** What a digest notice says: how many, how old the oldest is, the top three by priority. */
export interface NoticePayload {
  readonly count: number;
  readonly oldestAgeMinutes: number;
  readonly top: readonly { readonly questionId: string; readonly number: string }[];
}

/**
 * Reads the `payload` column of a digest notice (design D11).
 *
 * @throws naming `where` on any shape but a payload with at most three top entries.
 */
export function parseNoticePayload(raw: unknown, where: string): NoticePayload {
  const payload = asRecord(raw, where, 'payload');
  const top = payload['top'];
  if (!Array.isArray(top) || top.length > 3) {
    throw new Error(`${where}: payload.top is not a list of at most three`);
  }
  return {
    count: asInteger(payload['count'], where, 'payload.count'),
    oldestAgeMinutes: asInteger(payload['oldestAgeMinutes'], where, 'payload.oldestAgeMinutes'),
    top: top.map((entry) => {
      const { questionId, number } = asRecord(entry, where, 'a top entry');
      if (typeof questionId !== 'string' || typeof number !== 'string') {
        throw new Error(`${where}: a top entry lacks questionId or number`);
      }
      return { questionId, number };
    }),
  };
}

/** One delivery attempt's record (design D8): the token proves which lease reported it. */
export interface NoticeReport {
  readonly number: number;
  readonly token: string;
  readonly at: number;
  readonly outcome: ReportOutcome;
  readonly error?: string;
}

/**
 * Reads the `reports` column (design D11).
 *
 * @throws naming `where` on any entry outside the record shape, and on an
 * attempt number recorded twice: each number is consumed exactly once (D8).
 */
export function parseNoticeReports(raw: unknown, where: string): readonly NoticeReport[] {
  if (!Array.isArray(raw)) throw new Error(`${where}: reports is not a list`);
  const numbers = new Set<number>();
  return raw.map((entry) => {
    const report = asRecord(entry, where, 'a report');
    const number = asInteger(report['number'], where, 'report.number');
    if (numbers.has(number)) throw new Error(`${where}: attempt ${String(number)} recorded twice`);
    numbers.add(number);
    const { token, outcome, error } = report;
    if (typeof token !== 'string') throw new Error(`${where}: report.token is not a string`);
    if (!isReportOutcome(outcome)) throw new Error(`${where}: report.outcome ${String(outcome)}`);
    if (error !== undefined && typeof error !== 'string') {
      throw new Error(`${where}: report.error is not a string`);
    }
    const at = asInteger(report['at'], where, 'report.at');
    return error === undefined
      ? { number, token, at, outcome }
      : { number, token, at, outcome, error };
  });
}

/** One queued message to one reviewer about one question or one day's digest (design D1, D8). */
export interface Notice {
  readonly id: string;
  readonly projectId: string;
  readonly userId: string;
  readonly reason: NoticeReason;
  readonly questionId: string | null;
  readonly digestDay: string | null;
  readonly payload: NoticePayload | null;
  readonly channel: NoticeChannel;
  readonly address: string | null;
  readonly state: NoticeState;
  readonly undeliverableReason: UndeliverableReason | null;
  readonly attemptCount: number;
  readonly dueAt: number;
  readonly leaseUntil: number | null;
  readonly leaseToken: string | null;
  readonly reports: readonly NoticeReport[];
  readonly createdAt: number;
}

/** An account a project lists to receive its notices, with where to send them (design D6). */
export interface ProjectReviewer {
  readonly projectId: string;
  readonly userId: string;
  readonly channel: NoticeChannel;
  readonly address: string | null;
}
