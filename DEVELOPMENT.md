# ZHDL developer guide

[User README](README.md) | [中文用户说明](README_zh-CN.md)

This document contains development setup, language-service architecture, live parsing flows, validation, packaging details and the project TODO list. User-facing installation and usage belong in the root README files.

## Development setup

Requirements:

- Node.js 22
- npm
- Python 3
- Git

Install and compile from the repository root:

```bash
npm install
npm run compile
```

In VS Code, select **Run ZHDL** in **Run and Debug**, then press **F5**. The launch configuration starts a compilation watcher. After a source change compiles, run **Developer: Reload Window** in the extension development host.

Useful checks:

```bash
npx tsc -p ./ --noEmit
npm test
npm run lint
```

The live parser tests execute the compiled Worker under `out`, so compile before running them:

```bash
npm run compile
node --trace-warnings --experimental-vm-modules node_modules/.bin/jest \
  --forceExit --runInBand --config ./jest.config.json tests/teroshdl
```

Run the bundled ctags compatibility check separately:

```bash
node --trace-warnings --experimental-vm-modules node_modules/.bin/jest \
  --forceExit --runInBand --config ./jest.config.json \
  tests/teroshdl/ctags_binary.spec.ts
```

## Language-service components

| Component | Responsibility |
|---|---|
| `FileSymbolCache` | Saved-file snapshots, module-only disk snapshots, live buffer snapshots, invalidation and bounded disk parsing |
| `BufferLanguageService` | Main-thread document lifecycle, edit coalescing, Worker requests, version recovery and symbol-delta merging |
| `bufferWorker` | Retained Tree-sitter trees, incremental parsing, local extraction, syntax-error recovery and live symbols |
| `VerilogProjectParser` | Module interface models: module name, ports, parameters, declaration positions and procedural ranges |
| `ProjectSymbolIndex` | Per-project module models and cache invalidation |
| `ProjectLanguageService` | Project discovery plus unsaved open-file overlays |
| Completion provider | Keywords, visible symbols, module instantiation snippets, named parameters/ports and hierarchical ports |
| Hover provider | Visible declaration lookup from the live snapshot, with saved ctags fallback after live parse failure |
| Number hover provider | Integer literal conversion from the current editor line, independent of the symbol index and live parsing setting |
| Definition provider | Generic saved symbols from ctags and cross-file module locations from Tree-sitter module models |
| Document symbol provider | Saved ctags Outline for clean files and live symbols for dirty or virtual buffers |

Tree-sitter and ctags remain separate because they currently serve different data models. Tree-sitter supplies structured module interfaces and the editable-buffer syntax model. Ctags remains available for the disabled-live path, generic saved-file symbols, saved Definition/Outline behavior, other languages and failure fallback.

## Parsing flow with `live_parsing` disabled

This mode preserves the original saved-file architecture.

```mermaid
flowchart TD
    A[Completion, Hover, Definition or Outline request] --> B[FileSymbolCache.get saved file]
    B --> C[Read file from disk]
    C --> D[Universal Ctags]
    C --> E[VerilogProjectParser / Tree-sitter]
    D --> F[Generic saved symbols]
    E --> G[Module, port and parameter models]
    F --> H[Cached full FileSnapshot]
    G --> H
    H --> I[Language provider result]
```

The detailed behavior is:

1. Providers request `FileSymbolCache.get(filePath)`.
2. The cache fingerprints the file and reuses a matching snapshot or a shared in-flight request.
3. A cold request reads the saved source.
4. Universal Ctags extracts generic symbols such as modules, ports, variables, functions, tasks, classes and typedefs.
5. `VerilogProjectParser` parses the saved source with Tree-sitter and creates structured module interfaces used by module instantiation and port/parameter completion.
6. The combined snapshot is cached until a save, watcher event or explicit invalidation changes its epoch or fingerprint.
7. Unsaved editor text is not the source of truth in this mode. Saving causes the saved-file path to refresh.

Project indexing also requests full snapshots in this mode, so ctags can run for project members as their caches are populated. Parser and ctags code stays installed even when live parsing is enabled because this path and several other consumers still need it.

## Parsing flow with `live_parsing` enabled

Live mode separates open-buffer symbols from closed project-file interfaces.

```mermaid
flowchart TD
    O[Open Verilog/SystemVerilog document] --> W[Buffer Worker]
    W --> T[Initial full Tree-sitter CST]
    T --> S[Live modules, symbols, scopes and retained tree]
    X[Document edit event] --> Q[30-100 ms adaptive coalescing, max 150 ms]
    Q --> W
    W --> P[Incremental Tree-sitter parse with previous tree]
    P --> L[Expression, item, header, module or full extraction]
    L --> S
    S --> C[Completion and Hover]
    S --> O2[Dirty-buffer or virtual Outline]
    D[Closed project file] --> M[Module-only Tree-sitter parse]
    M --> N[Retain module, port and parameter models only]
    N --> C
    U[Open unsaved project member] --> S
```

### Opening a file

The open-document synchronization initializes the Buffer Worker. The first request for that document performs a full Tree-sitter parse and retains the CST for later incremental updates. Completion or Hover normally reuses this initial snapshot; if synchronization and the first consumer race, they share or await the same initialization work.

Each live snapshot contains:

- module interface models;
- symbols and exact identifier positions;
- parent scope names and lexical parent-container ranges;
- completion scopes;
- the document version used to produce the result.

Supported live kinds include modules, ports, registers, nets, instances, constants, macros, functions, tasks, prototypes, classes, typedefs, enum constants, struct members, interfaces, packages, programs, checkers, modports, properties, sequences, covergroups, events, named blocks and labeled assertions.

Function/task arguments, local variables, class members and named-block members retain their lexical parent range. Completion and Hover reject those symbols when the cursor is outside that parent container. This prevents two functions with the same argument or local name from selecting each other's declaration.

### Editing a file

Document changes send ranges and inserted text rather than the whole document. `BufferText` applies them to a piece table. The Worker calls Tree-sitter with the retained previous tree and then selects the narrowest safe extraction path:

| Edit class | Typical extraction |
|---|---|
| Assignment expression with unchanged declaration structure | Expression only; symbol array can be reused |
| Declaration, instance, generate item or procedural item | Affected top-level module items |
| ANSI port or unchanged-name header parameter | Small self-contained module header |
| Parameter identity, non-ANSI port coordination or structural container change | Affected module |
| Design-unit boundary change or unsafe syntax-error recovery | Full file model extraction |

A full extraction means the complete current syntax model is inspected. It does not necessarily mean the editor retransmitted the complete text; the Worker may already hold it in its piece table.

Only one request per document is in flight. Changes that arrive during parsing accumulate and are processed after the running request, so consumers eventually receive the latest version. Completion, Hover, Outline and project-interface queries flush pending debounce work when they need a result.

Closing a document removes its retained tree and text state. Closing every tracked document terminates the Worker. WASM parsing already executing inside a Worker cannot be individually interrupted.

### Project files and overlays

Closed project files use `FileSymbolCache.getModules()`. A cold request still lets Tree-sitter build a CST for the complete file because Tree-sitter is a syntax parser, but the tree is deleted immediately after extraction. The cache retains only module, port and parameter models; it does not run ctags and does not retain the source or CST.

Open project members use their live Buffer snapshots as overlays. Their saved copies are excluded from that project load, avoiding duplicate disk and buffer parsing. Closing an overlay restores the saved module-only model. Unrelated open files are not injected into a configured project.

The module-only designation describes the retained output, rather than a partial Tree-sitter grammar parse. Tree-sitter still scans the source to construct its concrete syntax tree. Unchanged disk files reuse their fingerprinted model cache.

### Provider behavior in live mode

| Provider | Live-mode source |
|---|---|
| Completion | Current Buffer snapshot plus project module-only models and open-file overlays |
| Hover | Current Buffer snapshot; saved full snapshot only after a live parse failure |
| Dirty/virtual Outline | Current Buffer snapshot |
| Clean saved Outline | Existing saved ctags snapshot |
| Definition | Existing generic ctags symbols; module definition selection can use Tree-sitter module models |

This division avoids starting ctags for ordinary live Completion and Hover while preserving consumers that have not yet migrated to a structured live definition model.

## Error recovery and consistency

Tree-sitter can wrap a complete declaration in an `ERROR` node when later text is incomplete. Live extraction descends into error nodes and validates concrete declaration shapes instead of dropping the entire subtree. Token recovery reconstructs module headers when the grammar no longer exposes a `module_declaration` node.

Recovered records are partitioned by module using sorted ranges and binary search. Compilation-unit extraction excludes offsets owned by recovered modules, preventing duplicate instances and variables. Completed instances survive an incomplete later sibling, and package-qualified instance types retain their full `pkg::module` name.

Every result carries a document version. Consumers discard stale versions; a missing Worker state, missed edit or oversized edit batch requests a full resynchronization. Incremental regression tests compare results with a fresh parse to detect stale names, ranges, widths and ownership.

## Performance notes

The current synthetic benchmark uses a module with 10,000 declarations, about 229,050 UTF-16 characters. A recent local run measured:

| Scenario | Worker median | Request round-trip median |
|---|---:|---:|
| Same text/version update | ~0.003 ms | ~0.29 ms |
| Declaration width edit | ~8.67 ms | ~11.27 ms |
| Procedural expression | ~7.42 ms | ~7.75 ms |
| ANSI port direction | ~8.67 ms | ~10.18 ms |
| Header parameter default | ~8.78 ms | ~13.39 ms |
| Generate condition | ~8.23 ms | ~9.81 ms |

Initial analysis, including Worker startup, was about 717 ms round trip in that run. A 100-module, 100-declaration-per-module sample took about 8.75 ms round trip for a body-parameter edit. These numbers are local synthetic measurements, exclude the scheduling delay and VS Code rendering, and are not release guarantees.

Run the benchmark after compiling:

```bash
node tests/teroshdl/live_parsing.bench.js
```

Detailed architectural measurements and limitations are recorded in [docs/live_parsing_review.md](docs/live_parsing_review.md).

## Known technical limits

- Tree-sitter produces syntax, not preprocessed or elaborated HDL semantics.
- Macro-generated declarations and transitive include changes can remain incomplete or stale.
- Package imports, inheritance, overload resolution and qualified member lookup need a richer semantic graph.
- Project module-only models retain width expressions, not necessarily their final elaborated numeric widths.
- Generic Definition and clean saved Outline still depend on ctags.
- Virtual and remote documents have a local live snapshot but project discovery and saved-file reads remain file-system oriented.
- Large multi-project memory budgets, cache eviction and task priorities are not implemented.
- Missing or incompatible parser WASM resources can only fall back where a saved-file path exists.

## Number hover, formatting and diagnostics

- The Verilog number hover reads the literal under the cursor and computes its fixed-width bit pattern with `BigInt`. The presentation layer groups binary digits by four, displays both decimal interpretations when they differ, and shortens long display values with an ellipsis. X/Z digits and context-sized fill literals have their own messages.
- `Formatter_manager` registers whole-document and range formatting under ZHDL. Both read the configured backend at request time. The Verible language client skips formatting registration, which keeps the picker to one ZHDL entry.
- The Linter manager uses the same document path for opening, editing, saving and refreshing. A disabled check clears its diagnostic collection entry before probing any tool. The configuration generation and document version protect against stale results. The language clients also filter and clear syntax diagnostics based on the active lint setting. The VHDL setting stored as `none` selects VHDL-LS.

The regression suites exercise literal conversion, the generated Hover table, formatter backend selection and disabling a check while a lint job is in progress.

## Packaging and offline validation

Install VSCE and build a package with:

```bash
npm install -g @vscode/vsce
npm run package
```

The package keeps runtime parsers, Yosys, Pyodide, SQL.js, Python wheels, Worker entry points, Webview assets and bundled helper binaries. Development-only dependencies, unused SQL.js variants, duplicate renderer resources and obsolete documentation assets are excluded.

Packaging refreshes existing examples and can require Git/network access during the build. This is separate from running the installed extension offline.

Extract the VSIX and validate its resources:

```bash
node tests/packaging/offline_smoke.cjs /absolute/path/to/extracted/extension
```

The smoke check blocks Node network APIs and exercises SQLite, YAML, parsing, Graphviz, basic Python/stdlib, Yosys and Webview bindings. It is not a complete VS Code UI test or operating-system network-isolation test. See [docs/package_cleanup.md](docs/package_cleanup.md) for the cleanup record.

Bundled binary versions, sources and SHA-256 checksums live in `server/binaries.json`. Run `python3 server/update_binaries.py` when intentionally reinstalling pinned versions, then update and verify the manifest.

## TODO

- [ ] Cache declaration contributions within modules and reduce remaining module/full extraction after parameter identity changes, non-ANSI interface edits and syntax errors.
- [ ] Extend the lexical scope model to imports, inheritance, qualified names and complete SystemVerilog lookup rules.
- [ ] Extract disjoint edit intervals separately and evaluate lazy position updates to reduce remaining linear symbol and line-index work.
- [ ] Unify saved-file, editor-buffer and project caches further, and move expensive cold project analysis away from the extension main thread.
- [ ] Migrate generic Definition and clean saved Outline to structured Tree-sitter-backed models where behavior and ranges are complete.
- [ ] Add preprocessing plus transitive macro/include dependency tracking and invalidation.
- [ ] Add project/WASM memory budgets, cache eviction and task priorities; test prolonged editing, repeated open/close cycles and multiple large projects.
- [ ] Evaluate platform-specific offline packages and extension bundling while preserving dynamic loads and Worker resources.
- [ ] Rebuild and validate compatible HDL WASM grammars before upgrading `web-tree-sitter`; the current WASM files are not directly compatible with the newer version previously tested.
- [ ] Bound per-file lint concurrency, discard stale diagnostics and improve cancellation, timeouts, exception handling and temporary-file cleanup.
- [ ] Verify Axios `navigator` compatibility in the extension host and evaluate lazy loading for optional tools such as Sandpiper.
- [ ] Continue investigating development-window exits with client logs, telemetry call stacks, isolated startup and long-term resource monitoring.
- [ ] Add a migration wizard for old settings and project lists, including confirmation, backups and error reporting.
- [ ] Improve test isolation and resource cleanup; some configuration tests retain open handles even after their assertions complete.

## Further references

- [Live parsing architecture review](docs/live_parsing_review.md)
- [Package cleanup record](docs/package_cleanup.md)
- [Repository documentation](docs/)
- [Upstream TerosHDL documentation](https://terostechnology.github.io/terosHDLdoc/)
