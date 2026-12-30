# DeepSeek Harness macOS building blocks

These files are MIT-licensed derivatives of [DeepSeek Harness Computer Use](https://github.com/deepseek-ai/deepseek-harness/tree/master/packages/computer-use/cua-macos/native/Sources/CuaNative), copyright 2026 DeepSeek. Keep [the upstream notice](LICENSE) with copies. The pinned source is the published npm archive `@deepseek-ai/dsh-cua-macos@0.4.0-rc.2`, under `native/Sources/CuaNative/`. Its npm integrity is

```
sha512-EJdV3YgZmvKeTalOs6KoW7VRVQGmSORkdu5rEE2mna3o5ViLHQEP8KGi8s88NF8JhLXehH5xnM1AqSbvlYbj4w==
```

| File | Original SHA-256 | Local changes |
| --- | --- | --- |
| SystemPointerInput.swift | `3c045d51e5bc42f786b206f0d603e67505c6a5ca0d265273e6501bf789da2b78` | Extract the event factory. Use the supplied Quartz source and a local error. The host verifies foreground and hit window before posting. |
| TextSelection.swift | `80c048840ffc363160afe9882caa0ce378ade6f70631643096173b81beb94759` | Map RPC errors to a local error enum. Retain UTF-16 literal matching and adjacent context. |
| AXObservedChildren.swift | `479be45f2b7c65b47da7811e866e0a4f600c23869a2c3a4c1f125c1471ef179b` | Keep range subdivision and positional holes. Drop the RPC error adapter and its separate budget type. |
| DesktopInputActivity.swift | `dc4254378427254912a8f52f5d9fa39a4839a27e1831497db91bdc4d10570d35` | Extract the read-only HID timer from SystemInputEvents. Omit event posting, connection tracking, simulated-input accounting and RPC scheduling. |

The AX helper compiles these sources directly. The build does not fetch packages or launch the DSH application. FlagDive owns window grants, child read budgets, the quiet interval, action dispatch and independent verification. No DSH model session, configuration or credentials are used.

For an update, unpack the pinned package with `npm pack --ignore-scripts` in a temporary directory, verify archive integrity and the file hashes, review changes against the adaptations, then run the macOS checks from the repository root.

```sh
mkdir -p .build
swiftc -parse-as-library third_party/deepseek-harness/cua-macos/*.swift tests/ComputerPrimitives.swift -o .build/test-computer
.build/test-computer
```
