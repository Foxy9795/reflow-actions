import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

CLI = Path(__file__).with_name("anchor_ledger.py")

class LedgerTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.tmp = Path(temp.name)
        self.old, self.new = self.tmp/"old", self.tmp/"new"

    @staticmethod
    def put(root, rel, body):
        path = root/rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text("<!doctype html><meta charset=utf-8>"+body, encoding="utf8")

    def cli(self, code, *args, json_output=True):
        p = subprocess.run([sys.executable, str(CLI), str(self.old), str(self.new),
                            "--format", "json" if json_output else "text", *args],
                           capture_output=True, text=True, timeout=10)
        self.assertEqual(p.returncode, code, (p.stdout,p.stderr))
        return json.loads(p.stdout) if json_output and code!=2 else p

    def policy(self, data):
        p = self.tmp/"policy.json"
        p.write_text(json.dumps(data), encoding="utf8")
        return "--policy", str(p)

    def test_renamed_with_zero_current_broken_links(self):
        for root, fragment in [(self.old,"original"),(self.new,"renamed")]:
            self.put(root, "guide/index.html", f'<h2 id="{fragment}">Guide</h2>')
            self.put(root, "index.html", f'<a href="guide/index.html#{fragment}">Read</a>')
        report = self.cli(1)
        self.assertEqual(report["candidate_internal_broken_fragments"], [])
        self.assertEqual(report["regressions"][0]["url"], "/guide/#original")

    def test_named_alias_restores_link(self):
        self.put(self.old,"index.html",'<h2 id="original">Title</h2>')
        self.put(self.new,"index.html",'<a name="original"></a><h2 id="renamed">Title</h2>')
        self.assertEqual(self.cli(0)["regressions"], [])

    def test_removed_page(self):
        self.put(self.old,"other.html",'<section id="example"><h2>Example</h2></section>')
        self.put(self.new,"index.html",'<h1 id="home">Home</h1>')
        self.assertEqual(self.cli(1)["regressions"][0]["reason"], "missing-page")

    def test_approval_and_stale(self):
        self.put(self.old,"index.html",'<h1 id="old">Before</h1><h2 id="kept">Present</h2>')
        self.put(self.new,"index.html",'<h2 id="kept">Present</h2>')
        report=self.cli(0,*self.policy({"accept":{"/#old":"Expired version", "/#kept":"Obsolete waiver"}}))
        self.assertEqual(report["accepted"][0]["justification"],"Expired version")
        self.assertEqual(report["stale_acceptances"],["/#kept"])

    def test_explicit_mapping_is_an_assumption(self):
        self.put(self.old,"before.html",'<h1 id="kept">Before</h1>')
        self.put(self.new,"after.html",'<h1 id="kept">After</h1>')
        policy={"assume_moves":{"/before.html":"/after.html"}}
        self.assertEqual(self.cli(0,*self.policy(policy))["assumed_mappings"],policy["assume_moves"])
        self.assertIn("not verified redirects",self.cli(0,*self.policy(policy),json_output=False).stdout)

    def test_encoded_unicode_path_fragment_and_literal_plus(self):
        self.put(self.old,"café/index.html",'<div id="π+tips"></div>')
        self.put(self.old,"index.html",'<a href="caf%C3%A9/#%CF%80+tips">Read</a>')
        self.put(self.new,"café/index.html",'<div id="different"></div>')
        self.assertEqual(self.cli(1)["regressions"][0]["url"],"/caf%C3%A9/#%CF%80%2Btips")

    def test_capture_and_compare_json_survive_legacy_stdout_encoding(self):
        old_id, new_id, label = "समस्या", "समाधान", "मार्गदर्शक 🧭"
        self.put(self.old, "index.html", f'<h2 id="{old_id}">{label}</h2>')
        self.put(self.new, "index.html", f'<h2 id="{new_id}">{label}</h2>')

        def run(*args):
            return subprocess.run(
                [sys.executable, str(CLI), *map(str, args)],
                env={**os.environ, "PYTHONIOENCODING": "cp1252:strict"},
                capture_output=True, timeout=10,
            )

        capture = run("capture", self.old)
        self.assertEqual(capture.returncode, 0, capture.stderr)
        self.assertEqual(capture.stderr, b"")
        self.assertIn(old_id, str(json.loads(capture.stdout.decode("ascii"))))
        self.assertIn(label, str(json.loads(capture.stdout.decode("ascii"))))
        baseline = self.tmp / "baseline.json"
        baseline.write_bytes(capture.stdout)

        for prior in (self.old, baseline):
            result = run(prior, self.new, "--format", "json")
            self.assertEqual(result.returncode, 1, result.stderr)
            self.assertEqual(result.stderr, b"")
            alias = json.loads(result.stdout.decode("ascii"))["regressions"][0]["suggested_alias"]
            self.assertEqual(alias["legacy_id"], old_id)
            self.assertEqual(alias["at_heading"], new_id)
            self.assertIn(old_id, alias["html"])

        self.put(self.new, "index.html", f'<h2 id="{old_id}">{label}</h2>')
        result = run(baseline, self.new, "--format", "json")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(json.loads(result.stdout.decode("ascii"))["regressions"], [])

    def test_base_and_external_links(self):
        self.put(self.old,"docs/page.html",'<div id="target"></div>')
        self.put(self.old,"index.html",'<base href="/docs/"><a href="page.html#target">Read</a>')
        self.put(self.new,"docs/page.html",'<div id="new"></div>')
        self.put(self.new,"index.html",'<base href="https://elsewhere.example/"><a href="page.html#target">Read</a>')
        report=self.cli(1)
        self.assertEqual(report["regressions"][0]["url"],"/docs/page.html#target")
        self.assertEqual(report["candidate_internal_broken_fragments"],[])

    def test_template_not_a_target_and_top_is_not_an_error(self):
        self.put(self.old,"index.html",'<h2 id="active">Title</h2>')
        self.put(self.new,"index.html",'<template><h2 id="active">Hidden</h2></template><a href="#TOP">Top</a>')
        self.assertEqual(len(self.cli(1)["regressions"]),1)
        self.assertEqual(self.cli(1)["candidate_internal_broken_fragments"],[])

    def test_non_content_id_requires_opt_in_or_inbound_link(self):
        self.put(self.old,"index.html",'<div id="sidebar"></div>')
        self.put(self.new,"index.html",'<div id="menu"></div>')
        self.assertEqual(self.cli(0)["baseline_fragments"],0)
        self.assertEqual(self.cli(1,"--all-ids")["regressions"][0]["url"],"/#sidebar")

    def test_empty_inputs_do_not_pass(self):
        self.old.mkdir(); self.new.mkdir()
        self.assertIn("no readable", self.cli(2).stderr)

    def test_no_follow_symlink_page(self):
        self.put(self.old,"index.html",'<h2 id="ok">A</h2>')
        self.put(self.new,"index.html",'<h2 id="ok">A</h2>')
        (self.old/"alternate.html").symlink_to(self.new/"index.html")
        self.assertEqual(self.cli(0)["old_pages"],1)

    def test_policy_does_not_accept_empty_reasons(self):
        self.put(self.old,"index.html",'<h2 id="ok">A</h2>')
        self.put(self.new,"index.html",'<h2 id="ok">A</h2>')
        self.assertIn("nonempty reasons",self.cli(2,*self.policy({"accept":{"/#ok":"  "}})).stderr)

if __name__=="__main__":
    unittest.main()
