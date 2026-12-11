## 1. Isolate table rows

- [x] 1.1 Exercise pointing between two rows with an unrelated row mounted.
- [x] 1.2 Implement pointer and focus resolution in the per-table store.
- [x] 1.3 Subscribe each row to its own light.
- [x] 1.4 Break row isolation and observe the mounted regression fail.

## 2. Isolate chart marks

- [x] 2.1 Memoize chart projections independently of the pointed row.
- [x] 2.2 Measure renders of bar marks and words.
- [x] 2.3 Separate the pointed band and labels from chart marks.
- [x] 2.4 Break the memo boundary and observe the render probe fail.

## 3. Cross the table and chart

- [x] 3.1 Verify all three lights when the pointer crosses panes in Chromium.
- [x] 3.2 Record the 28-row before and after measurements.

## 4. Verify

- [x] 4.1 Record the project and repository checks in [verification](verify.md).
