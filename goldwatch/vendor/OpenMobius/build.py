"""Extract the ICT/SMC concept subset from a local, pinned OpenMobius checkout."""
import json
from pathlib import Path
import shutil
import subprocess
import sys

REVISION = "6b060a5658c024e5b79d529c1d05bc9bf97f072e"
dest = Path(__file__).parent
source = Path(sys.argv[1])
if subprocess.check_output(["git", "-C", source, "rev-parse", "HEAD"], text=True).strip() != REVISION:
    raise SystemExit("Unexpected OpenMobius revision")
cards = []
for path in sorted((source / "knowledge_base/concepts").glob("*.json")):
    obj = json.loads(path.read_text(encoding="utf8"))
    if obj["school"] not in ("ICT", "SMC"):
        continue
    cards.append(dict(id=path.stem, name=obj["global_canonical"], school=obj["school"],
                      aliases=obj["aliases"], definition=obj["definition"],
                      rules=obj["identification_rules"], mistakes=obj["common_mistakes"],
                      sources=sorted({s["project"] for s in obj["source_cards"]})))
if len(cards) != 346:
    raise SystemExit("Incomplete corpus")
for name in ("LICENSE", "ATTRIBUTION.md"):
    shutil.copyfile(source / name, dest / name)
with (dest / "concepts.jsonl").open("w", encoding="utf8", newline="\n") as out:
    for card in cards:
        print(json.dumps(card, ensure_ascii=False, separators=(",", ":")), file=out)

