# Architecture vocabulary

## Terms

A **module** provides an **interface**, everything a caller must know to use it, and an **implementation** that supplies the behavior. **Depth** describes how much behavior a caller gets for the complexity of that interface. A shallow module leaves most of the complexity with its callers.

A **seam** is a place where behavior can vary without changing the caller. An **adapter** supplies a concrete implementation at that seam. **Leverage** is what callers gain from one implementation. **Locality** is what maintainers gain when a change and its tests stay together.

## Principles

To test a module's depth, imagine deleting it. Trace which behavior disappears and which decisions each caller would have to reconstruct. Line counts cannot answer that question.
