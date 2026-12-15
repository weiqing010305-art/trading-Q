# PA_Agent

Source [rosemarycox5334-debug/PA_Agent](https://github.com/rosemarycox5334-debug/PA_Agent/tree/51e9036b4fa61e518547ccbb8113d4e482942ab7), revision `51e9036b4fa61e518547ccbb8113d4e482942ab7`. The upstream license is [GNU AGPL v3](LICENSE).

This is a source subset for local XAUUSD analysis. [manifest.json](manifest.json) lists the unmodified upstream files and their SHA-256 checksums. The manifest, attributes and this notice are local metadata. GUI initialization, including the optional Qt imports in util/__init__.py, is omitted. The utility directory is imported as a Python namespace package. Unused upstream entry points may refer to dependencies outside this subset.

Goldwatch adapts OHLC bars in [pa_bridge.py](../../pa_bridge.py). Upstream modules perform indicator calculation, bar geometry, market structure, directional voting, momentum, background direction and current cycle classification. The dashboard does not invoke the upstream model gateways or order decision flow.

The optional two-stage view uses the upstream schemas, pattern tags, strategy router and Chinese reference files under prompt_engineering. [pa_llm.py](../../pa_llm.py) builds a read-only subset of the prompts and validates the response. [model_api.py](../../model_api.py) provides a separate multi-provider Chat Completions transport.
