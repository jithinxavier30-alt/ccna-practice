"""Check content.json before publishing. Run: python3 tools/check_content.py"""
import json, sys, os
p = os.path.join(os.path.dirname(__file__), "..", "content.json")
c = json.load(open(p, encoding="utf-8"))
err, ids, n = [], set(), 0
def chk_blocks(bl, where, tips_ok):
    for b in bl:
        if isinstance(b, str): continue
        if not isinstance(b, dict) or len(b) != 1: err.append(f"{where}: bad block {str(b)[:60]}"); continue
        k = next(iter(b))
        if k not in ("list", "table", "code", "tip", "diagram"): err.append(f"{where}: unknown block '{k}'")
        if k == "tip" and not tips_ok: err.append(f"{where}: tips are only for friend explanations")
for s in c["sections"]:
    for pk in s["packets"]:
        pid = pk["id"]
        if pid in ids: err.append("duplicate packet id " + pid)
        ids.add(pid)
        for key in ("title", "note", "friend", "quiz"):
            if key not in pk: err.append(f"{pid}: missing {key}")
        chk_blocks(pk.get("note", []), pid + " note", False)
        chk_blocks(pk.get("friend", []), pid + " friend", True)
        if len(pk.get("quiz", [])) < 5: err.append(f"{pid}: needs at least 5 questions")
        for i, q in enumerate(pk.get("quiz", [])):
            n += 1
            if len(q.get("o", [])) != 4 or len(set(q["o"])) != 4: err.append(f"{pid} q{i}: needs 4 different options")
            if q.get("a") not in (0, 1, 2, 3): err.append(f"{pid} q{i}: 'a' must be 0-3")
            for k in ("q", "e", "s"):
                if not q.get(k): err.append(f"{pid} q{i}: missing '{k}'")
for t in c["commands"]["type"]:
    if t.get("from") not in ids: err.append("command task points to unknown packet: " + str(t.get("from")))
    if not t.get("answers"): err.append("command task without answers: " + t.get("task", ""))
for m in c["commands"]["mode"]:
    if m["prompt"] not in c["commands"]["prompts"]: err.append("unknown prompt " + m["prompt"])
if err: print("PROBLEMS:\n" + "\n".join(err)); sys.exit(1)
print(f"OK – version {c['version']}, {len(c['sections'])} sections, {len(ids)} packets, {n} questions")
