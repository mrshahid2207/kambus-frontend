"""Checks every API call in src/ against the routes in KAMBUS_BACKEND's main.py.

    python3 tests/check_endpoints.py ../../KAMBUS_BACKEND/main.py
"""
import pathlib
import re
import sys

routes = {(m.upper(), re.sub(r"\{\w+\}", "*", p)) for m, p in
          re.findall(r"@app\.(get|post|put|patch|delete)\(\s*[\"']([^\"']+)", pathlib.Path(sys.argv[1]).read_text(encoding="utf-8"))}
VERB = {"get": "GET", "post": "POST", "patch": "PATCH", "del": "DELETE", "upload": "POST", "download": "GET"}
calls, bad = 0, []
for f in sorted((pathlib.Path(__file__).parent.parent / "src").rglob("*.ts*")):
    text = f.read_text(encoding="utf-8")
    found = [(VERB[v], p) for v, p in re.findall(r"\bapi\.(get|post|patch|del|upload|download)(?:<(?:[^<>]|<[^<>]*>)*>)?\(\s*(?:\w+(?: === \w+)? \? )?[`']([^`']+)[`']", text)]
    found += [("GET", p) for p in re.findall(r"fetchList<\w+>\('([^']+)'", text)]
    for verb, path in found:
        if not path.startswith("/"):
            continue  # built from a local base path; covered by the integration test
        calls += 1
        pattern = re.sub(r"\$\{[^}]*\}", "*", path)
        if not any(v == verb and re.fullmatch(re.escape(pattern).replace(r"\*", "[^/]+"), r) for v, r in routes):
            bad.append(f"{f.name}: {verb} {path}")
print(f"{calls} calls checked, {len(bad)} without a backend route")
print("\n".join(bad))
sys.exit(bool(bad))
