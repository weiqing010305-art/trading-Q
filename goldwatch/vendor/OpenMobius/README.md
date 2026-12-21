# OpenMobius concept subset for Goldwatch

Source [MobiusQuant/OpenMobius-skill](https://github.com/MobiusQuant/OpenMobius-skill/tree/6b060a5658c024e5b79d529c1d05bc9bf97f072e/knowledge_base/concepts), revision `6b060a5658c024e5b79d529c1d05bc9bf97f072e`. See [LICENSE](LICENSE) and [upstream attribution](ATTRIBUTION.md).

Goldwatch modified the distribution by selecting 346 canonical concept cards labelled ICT or SMC and converting selected fields to UTF-8 JSON Lines. The source file stem is the card ID. Names, aliases, definitions, identification rules, mistakes and collection names are retained. Some canonical cards combine material from several schools. The subset omits embeddings, case studies and executable upstream components.

To regenerate, run `python build.py <path-to-pinned-checkout>` from this directory. No download or index build occurs at application startup. Goldwatch-specific chart conventions live separately in `ict_knowledge.py`.
