import { describe, expect, it } from 'bun:test';

import capture from '../../fixtures/dev-rollout-2026-10-25.json';

/** Historical query replies captured during the October 25 development rollout. */
describe('dev rollout evidence, 2026-10-25', () => {
  it('assesses distinct preceding observations before and after rollback', () => {
    const batches = [capture.autonomousBeforeRollback, capture.autonomousAfterRestore];
    const samples = batches.flat();
    expect(new Set(samples.map((sample) => sample.observationId)).size).toBe(8);
    expect(new Set(samples.map((sample) => sample.assessedObservationId)).size).toBe(8);
    expect(batches.map((batch) => [...new Set(batch.map((sample) => sample.revision))])).toEqual([
      ['a116092e522f43c649e3c566fbe63fecc0da230f'],
      ['2cc76418d848c8833c81f524ef269928015318f2'],
    ]);
    for (const batch of batches) {
      expect(batch).toHaveLength(4);
      for (const [index, sample] of batch.entries()) {
        expect(sample.health).toEqual({
          state: 'complete',
          signals: { log: [], metric: [], trace: [] },
        });
        expect(sample.source.containerValidated).toBe(true);
        expect(sample.application).toBe('complete');
        expect(sample.storage).toBe('complete');
        expect(sample.assessedObservationId).not.toBe(sample.observationId);
        if (index > 0) {
          const previous = batch[index - 1];
          expect(sample.assessedObservationId).toBe(previous.observationId);
          expect(sample.sampledAt).toBeGreaterThan(previous.sampledAt);
        }
      }
    }
  });

  it('reconciles acknowledged observations with stored documents and failed-send counters', () => {
    const { observations, storedHits } = capture.lossAccounting;
    expect(observations).toHaveLength(11);
    expect(new Set(observations.map((row) => row.observationId)).size).toBe(11);
    const missing: string[] = [];
    let logs = 0;
    let spans = 0;
    for (const row of observations) {
      expect(row.publication.state).toBe('acknowledged');
      if (row.stored.logs === 0 && row.stored.traces === 0) missing.push(row.observationId);
      else expect(row.stored).toEqual({ logs: 1, traces: 2 });
      logs += row.stored.logs;
      spans += row.stored.traces;
    }
    expect(missing.sort()).toEqual([
      '171a8950-7b8e-465f-9eeb-8b8490081740',
      '2be91848-2e07-421c-9430-d259416f09ea',
      'c68c15a3-c484-4f63-b3ff-53a455e3e6e0',
    ]);
    expect(storedHits).toBe(logs + spans);
    expect(capture.finalFailedSendCounters.status).toBe('success');
    const counters = capture.finalFailedSendCounters.data.result;
    expect(counters).toHaveLength(2);
    expect(
      Object.fromEntries(counters.map((series) => [series.metric.__name__, series.value[1]])),
    ).toEqual({
      otelcol_exporter_send_failed_log_records: String(observations.length - logs),
      otelcol_exporter_send_failed_spans: String(2 * observations.length - spans),
    });
  });

  it('measures sampled recovery and alert clearance from the restored snapshot', () => {
    const restored = capture.outage.find((sample) => sample.phase === 'restored');
    const complete = capture.recovery.find((sample) => sample.complete);
    const clear = capture.recovery.find((sample) => sample.activeAlerts.length === 0);
    if (!restored || !complete || !clear) throw new Error('Missing recovery evidence');
    const times = [restored.observedAt, ...capture.recovery.map((sample) => sample.observedAt)];
    expect(times.slice(1).every((time, index) => time > times[index])).toBe(true);
    expect(complete.observedAt - restored.observedAt).toBe(49_922);
    expect(clear.observedAt - restored.observedAt).toBe(154_956);
    expect(clear.complete).toBe(true);
  });

  it('preserves the recorded Elastic count and Prometheus query result across restoration', () => {
    const before = capture.historyBefore;
    expect(before.elastic).toMatchObject({ count: 3, _shards: { failed: 0 } });
    expect(before.prometheus.status).toBe('success');
    expect(before.prometheus.data.result.map((series) => series.value)).toEqual([
      [1792937800, '1792937768.527'],
    ]);
    expect(capture.historyAfter).toEqual(before);
  });
});
