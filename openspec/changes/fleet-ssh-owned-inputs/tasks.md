## 1. Descriptor-bound loading

- [x] 1.1 Add failing local tests for symlinks, foreign-owner metadata and path replacement for both input files.
- [x] 1.2 Validate one opened descriptor before reading; retain typed refusals and close it in finally.
- [x] 1.3 Cover non-regular inputs, descriptor read failures and descriptor closure; remove each guard to observe assertion failures.

## 2. Jump configuration isolation

- [x] 2.1 Require -F none in all three existing renderer expectations and observe the failures.
- [x] 2.2 Add -F none to the shared jump renderer and prove its omission fails those expectations.

## 3. Verification

- [x] 3.1 Run the existing p10 selector on the proposed changed paths without altering its target set.
- [x] 3.2 Record final focused tests, formatting, lint, typecheck and OpenSpec validation with their limitations.
