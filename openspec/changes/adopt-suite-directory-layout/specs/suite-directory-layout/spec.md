## ADDED Requirements

### Requirement: A declared suite holds its products one directory deeper

Applications SHALL use `apps/<product>/<project>`, with one extra level for a declared suite.
The product directory supplies the product tag and the `<product>-<project>` name. Name exceptions
apply only to their exact roots. [Layout gate](/tools/tool-devsync/workspace-projects.mjs) · [Executable cases](/tools/tool-devsync/src/namespace-layout.test.ts)

#### Scenario: A suite product is accepted

- **WHEN** a suite project has the expected depth, name and product tag
- **THEN** the gate accepts it

#### Scenario: A suite project claims the suite as its product

- **WHEN** its tag and project name use the suite as the product
- **THEN** the diagnostic gives the expected product and project name

#### Scenario: A suite project sits at the wrong depth

- **WHEN** a suite project is one level too shallow or deep
- **THEN** the diagnostic gives the suite and required root shape

#### Scenario: An undeclared directory is not a suite

- **WHEN** an unlisted directory uses suite depth
- **THEN** the gate reports the required product/project shape

### Requirement: A suite product keeps its lint policy beside it

Lint SHALL load each suite product’s `eslint.product.mjs` and include it in the Nx cache inputs.
[Policy discovery cases](/tools/tool-devsync/src/eslint-boundaries.test.ts) · [Cache inputs](/tools/tool-devsync/src/lint-policy-cache.test.ts)

#### Scenario: A suite product's policy applies

- **WHEN** a suite product imports something its policy forbids
- **THEN** its Nx lint fails on that import

#### Scenario: A policy sits in the suite directory itself

- **WHEN** a suite directory owns a policy directly
- **THEN** lint fails and names the file

### Requirement: Twilight Burokrat lives in the Twilight Structure suite

Twilight Burokrat's command-line project, consumer template and product lint policy SHALL live
under `apps/twilight-structure/twilight-burokrat`, keeping the Nx name `twilight-burokrat`, the
tag `product:twilight-burokrat`, the npm name, the bin names and the packed file list unchanged.
A name exception SHALL name exactly its root and SHALL be reported once no project occupies it.

#### Scenario: The workspace passes the layout gate after the move

- **WHEN** the layout gate reads the real workspace
- **THEN** it reports no violation and no stale exception

#### Scenario: The packed package is the same package

- **WHEN** the package suite packs the releases immediately before and after the move
- **THEN** both archives are named `twilight-burokrat-0.1.0.tgz` and contain the same paths

### Requirement: The retired root survives only in historical records

Every file the repository tracks or would track SHALL be free of the root Twilight Burokrat left
in this change, in either of its two spellings, except the listed historical records and the
listed dated proofs; no file SHALL remain under that root; and every listed excuse SHALL still
excuse exactly what it names, before and after its OpenSpec change is archived.

#### Scenario: A current file names the retired root

- **WHEN** a current document or source file names the retired root, as a path or as quoted
  segments
- **THEN** the check fails naming that file and line

#### Scenario: A file is left under the retired root

- **WHEN** any file exists under the retired root, whatever it contains
- **THEN** the check fails naming that path

#### Scenario: An excuse no longer matches

- **WHEN** a listed file holds more or fewer occurrences than its excuse counts, or a listed
  historical tree holds none
- **THEN** the check fails naming that excuse

#### Scenario: A listed change is archived

- **WHEN** a change whose file carries a dated excuse moves to `openspec/changes/archive/`
- **THEN** its excuse still matches and the check stays green
