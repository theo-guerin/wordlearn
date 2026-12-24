# Wordlearn agent guidance

- Preserve the application as a lightweight, local-network Mandarin vocabulary study tool with a French-language, responsive interface. Keep the dictionary and user data local.
- Write straightforward, idiomatic Rust. Follow the lint configuration in `Cargo.toml` and run formatting, Clippy and tests for code changes. Use scoped, justified lint exceptions if needed.
- Keep linguistic suggestions traceable to their sources. Distinguish the contextual reading of a word from dictionary senses of its individual characters. Provide editable fields when the linguistic data is incomplete or ambiguous.
- Test with disposable local databases. The user manages deployment and testing on their actual Raspberry Pi. Ask before changing installed packages, toolchains, system configuration, Docker state or files outside the project. Diagnose errors with targeted and reversible steps.
- Keep `README.md` and the linguistic data attribution accurate when changing deployment, behavior or sources.
