import { describe, expect, it } from 'bun:test';

import { type NoticeReport, parseNoticePayload, parseNoticeReports } from './notice';

const where = 'notice n1';

describe('notice payload parser', () => {
  it('reads a digest payload', () => {
    const payload = {
      count: 4,
      oldestAgeMinutes: 90,
      top: [
        { questionId: 'q1', number: '1.2' },
        { questionId: 'q2', number: '1.3' },
      ],
    };
    expect(parseNoticePayload(payload, where)).toEqual(payload);
  });

  it('throws on more than three top entries, naming the row', () => {
    const top = ['a', 'b', 'c', 'd'].map((questionId) => ({ questionId, number: '1' }));
    expect(() => parseNoticePayload({ count: 4, oldestAgeMinutes: 1, top }, where)).toThrow(where);
  });

  it('throws on a count that is not an integer', () => {
    expect(() => parseNoticePayload({ count: '4', oldestAgeMinutes: 1, top: [] }, where)).toThrow(
      where,
    );
  });
});

describe('notice reports parser', () => {
  it('reads an empty list and recorded attempts', () => {
    const reports: readonly NoticeReport[] = [
      { number: 1, token: 't1', at: 1000, outcome: 'error', error: 'gateway down' },
      { number: 2, token: 't2', at: 2000, outcome: 'lost' },
      { number: 3, token: 't3', at: 3000, outcome: 'ok' },
    ];
    expect(parseNoticeReports([], where)).toEqual([]);
    expect(parseNoticeReports(reports, where)).toEqual(reports);
  });

  it('throws on an outcome outside ok, error and lost, naming the row', () => {
    expect(() =>
      parseNoticeReports([{ number: 1, token: 't', at: 1, outcome: 'retry' }], where),
    ).toThrow(where);
  });

  it('throws on a repeated attempt number', () => {
    const twice = [
      { number: 1, token: 'a', at: 1, outcome: 'ok' },
      { number: 1, token: 'b', at: 2, outcome: 'ok' },
    ];
    expect(() => parseNoticeReports(twice, where)).toThrow('attempt 1 recorded twice');
  });
});
