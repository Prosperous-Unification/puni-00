length == 1 and
(.[0] | type == "object") and
(.[0].summary.totals.failed | type == "number" and floor == . and . == 0) and
(.[0].summary.totals.passed | type == "number" and floor == . and . > 0)
