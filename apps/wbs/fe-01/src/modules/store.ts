/** A stateful service's read-only external store (F2). Both functions can be passed unbound. */
export interface Store<T> {
  /** Registers a listener for state changes and returns its unsubscribe function. */
  readonly subscribe: (onChange: () => void) => () => void;
  /** The current value, with stable identity between state changes. */
  readonly snapshot: () => T;
}
