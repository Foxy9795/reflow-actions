"""Contract-based audit and review-only alias suggestions."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

HERE = Path(__file__).parent.resolve()
CLI = HERE / "anchor_ledger.py"

def cli(*args):
    return subprocess.run([sys.executable, str(CLI), *map(str,args)], capture_output=True, text=True, timeout=10)

class CaptureTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)

    def test_saved_manifest_matches_original_build_comparison(self):
        old = HERE/"example/external-old"
        new = HERE/"example/external-new"
        r = cli("capture", old)
        self.assertEqual(r.returncode, 0, r.stderr)
        baseline = self.root/"contract.json"
        baseline.write_text(r.stdout,encoding="utf-8")
        a,b = cli(old,new,"--format","json"),cli(baseline,new,"--format","json")
        self.assertEqual(a.returncode, 1, a.stderr)
        self.assertEqual(b.returncode, 1, b.stderr)
        self.assertEqual(json.loads(a.stdout),json.loads(b.stdout))
        self.assertEqual(cli(baseline, HERE/"example/external-fixed").returncode, 0)

    def test_explicit_id_only_suggests_a_reviewable_alias(self):
        r = cli(HERE/"example/external-old", HERE/"example/external-new", "--format", "json")
        self.assertEqual(r.returncode, 1, r.stderr)
        obj = json.loads(r.stdout)
        self.assertEqual(obj["candidate_internal_broken_fragments"], [])
        self.assertEqual(len(obj["regressions"]), 1)
        self.assertEqual(obj["regressions"][0]["suggested_alias"],
                         {"at_heading":"configuration-options","legacy_id":"configuration",
                          "html":'<span id="configuration"></span>'})

    def test_no_advice_for_ambiguous_title(self):
        for d in ("old","new"): (self.root/d).mkdir()
        (self.root/"old/index.html").write_text('<h2 id="old">Same <em>title</em></h2>',encoding="utf-8")
        (self.root/"new/index.html").write_text('<h2 id="a">Same title</h2><h3 id="b">Same Title</h3>',encoding="utf-8")
        r = cli(self.root/"old",self.root/"new","--format","json")
        self.assertEqual(r.returncode, 1, r.stderr)
        self.assertNotIn("suggested_alias",json.loads(r.stdout)["regressions"][0])

    def test_malformed_contract_exits_two(self):
        f = self.root/"bad.json"
        for data in ({}, {"schema_version":1,"pages":{"//other.invalid/":{"anchors":[],"headings":{}}}},
                     {"schema_version":1,"pages":{"/":{"anchors":["a","a"],"headings":{}}}}):
            f.write_text(json.dumps(data),encoding="utf-8")
            self.assertEqual(cli(f,HERE/"example/external-new").returncode,2)

if __name__ == "__main__":
    unittest.main()
