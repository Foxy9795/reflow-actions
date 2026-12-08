"""Audit published static HTML fragment links against a candidate build."""
from __future__ import annotations

import argparse
from dataclasses import dataclass, field
from html import escape
from html.parser import HTMLParser
import json
from pathlib import Path
import sys
from urllib.parse import quote, unquote, urljoin, urlsplit

ORIGIN = "https://snapshot.invalid"
HEADINGS = {"h1", "h2", "h3", "h4", "h5", "h6"}


@dataclass
class Page:
    ids: set[str] = field(default_factory=set)
    anchors: set[str] = field(default_factory=set)
    links: list[str] = field(default_factory=list)
    base: str = ""
    headings: dict[str, str] = field(default_factory=dict)


class ReadPage(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.page = Page()
        self.in_template = 0
        self.active_heading = None
        self.heading_parts = []

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        self.handle_endtag(tag)

    def handle_data(self, data):
        if self.active_heading and not self.in_template:
            self.heading_parts.append(data)

    def handle_endtag(self, tag):
        if self.active_heading and not self.in_template and tag == self.active_heading[0]:
            _, anchor = self.active_heading
            label = " ".join("".join(self.heading_parts).split())
            if label:
                self.page.headings[anchor] = label
            self.active_heading, self.heading_parts = None, []
        if tag == "template" and self.in_template:
            self.in_template -= 1

    def handle_starttag(self, tag, attrs):
        if tag == "template":
            self.in_template += 1
        if self.in_template:
            return
        attrs = dict(attrs)
        if value := attrs.get("id"):
            self.page.ids.add(value)
            if tag in HEADINGS or tag in {"section", "article"}:
                self.page.anchors.add(value)
        if tag in HEADINGS and attrs.get("id"):
            self.active_heading = (tag, attrs["id"])
            self.heading_parts = []
        if tag == "a":
            if name := attrs.get("name"):
                self.page.ids.add(name)
                self.page.anchors.add(name)
            if link := attrs.get("href"):
                self.page.links.append(link)
        if tag == "base" and not self.page.base:
            self.page.base = attrs.get("href") or ""


def route(name: str):
    # Physical path identity, exposed as the conventional URL for index.html.
    if name == "index.html":
        return "/"
    if name.endswith("/index.html"):
        return "/" + name[:-len("index.html")]
    return "/" + name


def target(source, base, href):
    try:
        u = urlsplit(urljoin(urljoin(ORIGIN + quote(source, safe="/"), base), href))
        if u.netloc != "snapshot.invalid" or u.scheme != "https" or not u.fragment:
            return None
        p = unquote(u.path, errors="strict")
        if p.endswith("/index.html") or p == "/index.html":
            p = p.removesuffix("index.html")
        fragment = unquote(u.fragment.split(":~:", 1)[0], errors="strict")
        return (p, fragment) if fragment else None
    except (UnicodeError, ValueError):
        return None


def encoded_ref(p, anchor):
    return quote(p, safe="/") + "#" + quote(anchor, safe="")


def inventory(root):
    if not root.is_dir() or root.is_symlink():
        raise ValueError("build root must be a real directory")
    pages = {}
    for path in sorted(root.rglob("*.html")):
        if path.is_symlink() or not path.is_file():
            continue
        key = route(path.relative_to(root).as_posix())
        reader = ReadPage()
        reader.feed(path.read_text(encoding="utf-8"))
        reader.close()
        pages[key] = reader.page
    if not pages:
        raise ValueError("build has no readable .html pages")
    return pages


def local_links(pages):
    for source, page in pages.items():
        for href in page.links:
            t = target(source, page.base, href)
            if t:
                yield source, t


def baseline_selection(old, all_ids=False):
    known = {p: set(page.ids if all_ids else page.anchors) for p, page in old.items()}
    for _, (p, fragment) in local_links(old):
        if p in old and fragment in old[p].ids:
            known[p].add(fragment)
    return known


def manifest_for(old, all_ids=False):
    known = baseline_selection(old, all_ids)
    return {"schema_version": 1, "pages": {
        route: {"anchors": sorted(anchors), "headings": {
            key: val for key, val in sorted(old[route].headings.items()) if key in anchors}}
        for route, anchors in sorted(known.items())}}


def load_manifest(path):
    raw = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(raw, dict) or set(raw) != {"schema_version", "pages"} or raw["schema_version"] != 1:
        raise ValueError("expected a version 1 Anchor Ledger baseline")
    rows = raw["pages"]
    if not isinstance(rows, dict) or not rows:
        raise ValueError("baseline must contain at least one route")
    output = {}
    for route, row in rows.items():
        if (not route.startswith("/") or route.startswith("//") or "\\" in route
            or any(x in (".", "..") for x in route.split("/"))
            or not isinstance(row, dict) or set(row) != {"anchors", "headings"}):
            raise ValueError("invalid baseline route or row")
        anchors, headings = row["anchors"], row["headings"]
        if (not isinstance(anchors, list) or not all(isinstance(a, str) and a for a in anchors)
            or len(anchors) != len(set(anchors)) or not isinstance(headings, dict)
            or not all(k in anchors and isinstance(v, str) and v.strip() for k, v in headings.items())):
            raise ValueError("invalid baseline anchors or headings")
        output[route] = Page(ids=set(anchors), anchors=set(anchors), headings=headings)
    return output


def alias_suggestion(old, heading_lookup, source, dest, anchor):
    if source != dest or dest not in heading_lookup:
        return None
    label = old[source].headings.get(anchor, "")
    matches = heading_lookup[dest].get(label.casefold(), [])
    if not label or len(matches) != 1:
        return None
    return {"at_heading": matches[0], "legacy_id": anchor,
            "html": '<span id="' + escape(anchor, quote=True) + '"></span>'}


def compare(old, new, *, all_ids=False, accepted=None, moves=None):
    accepted = accepted or {}
    moves = moves or {}
    known = baseline_selection(old, all_ids)
    heading_lookup = {}
    for route, page in new.items():
        lookup = heading_lookup.setdefault(route, {})
        for key, label in page.headings.items():
            lookup.setdefault(label.casefold(), []).append(key)
    broken = []
    allowed = []
    for source, ids in sorted(known.items()):
        for anchor in sorted(ids):
            dest = moves.get(source, source)
            if dest in new and anchor in new[dest].ids:
                continue
            url = encoded_ref(source, anchor)
            row = {"url": url, "route_checked": quote(dest, safe="/"),
                   "reason": "missing-fragment" if dest in new else "missing-page"}
            if suggestion := alias_suggestion(old, heading_lookup, source, dest, anchor):
                row["suggested_alias"] = suggestion
            if url in accepted:
                row["justification"] = accepted[url]
                allowed.append(row)
            else:
                broken.append(row)
    current = [{"source": quote(src, safe="/"), "target": encoded_ref(p, frag)}
               for src, (p, frag) in local_links(new)
               if p not in new or (frag not in new[p].ids and frag.lower() != "top")]
    used = {row["url"] for row in allowed}
    return {"old_pages": len(old), "new_pages": len(new), "baseline_fragments": sum(map(len, known.values())),
            "regressions": broken, "accepted": allowed, "stale_acceptances": sorted(set(accepted)-used),
            "candidate_internal_broken_fragments": current,
            "assumed_mappings": dict(sorted(moves.items()))}


def parse_policy(path):
    if not path:
        return {}, {}
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict) or set(data)-{"accept", "assume_moves"}:
        raise ValueError("policy supports only accept and assume_moves")
    accepted, moves = data.get("accept", {}), data.get("assume_moves", {})
    if not isinstance(accepted, dict) or not all(k.startswith("/") and "#" in k and isinstance(v, str) and v.strip()
                                                  for k, v in accepted.items()):
        raise ValueError("accept must map exact output URLs to nonempty reasons")
    if not isinstance(moves, dict) or not all(isinstance(v, str) and k.startswith("/") and v.startswith("/")
                                              and not any(c in k+v for c in "#?")
                                              for k, v in moves.items()):
        raise ValueError("assume_moves must map decoded site paths; it does not verify redirects")
    return accepted, moves


def print_json(value):
    # ASCII JSON round-trips Unicode even when stdout uses a legacy code page.
    print(json.dumps(value, ensure_ascii=True, indent=2))


def main(argv=None):
    argv = list(sys.argv[1:] if argv is None else argv)
    if argv and argv[0] == "capture":
        capture = argparse.ArgumentParser(prog="anchor-ledger capture",
                                          description="Write a compact old-link contract to stdout.")
        capture.add_argument("build", type=Path)
        capture.add_argument("--all-ids", action="store_true")
        args = capture.parse_args(argv[1:])
        try:
            print_json(manifest_for(inventory(args.build), args.all_ids))
        except (OSError, ValueError) as exc:
            print(f"Anchor Ledger: {exc}", file=sys.stderr)
            return 2
        return 0
    p = argparse.ArgumentParser(description=__doc__, epilog="Run anchor-ledger capture --help to save a baseline contract.")
    p.add_argument("old", type=Path, help="previously published HTML build or captured baseline JSON")
    p.add_argument("new", type=Path, help="candidate HTML build")
    p.add_argument("--policy", type=Path, help="JSON acceptances and optional explicitly assumed route mappings")
    p.add_argument("--all-ids", action="store_true", help="treat every old ID as public, not just content and linked anchors")
    p.add_argument("--format", choices=["text", "json"], default="text")
    args = p.parse_args(argv)
    try:
        if args.old.is_file():
            if args.all_ids:
                raise ValueError("--all-ids must be chosen at baseline capture time")
            old = load_manifest(args.old)
        else:
            old = inventory(args.old)
        accepted, moves = parse_policy(args.policy)
        r = compare(old, inventory(args.new), accepted=accepted, moves=moves, all_ids=args.all_ids)
    except (OSError, ValueError) as exc:
        print(f"Anchor Ledger: {exc}", file=sys.stderr); return 2
    if args.format == "json":
        print_json(r)
    else:
        print(f"Checked {r['baseline_fragments']} published fragments across {r['old_pages']} old pages.")
        for row in r["regressions"]:
            print(f"{row['reason']}: {row['url']} (checked {row['route_checked']})")
            if suggestion := row.get("suggested_alias"):
                print(f"  Review alias before {suggestion['at_heading']!r}: {suggestion['html']}")
        print(f"Unapproved breaks: {len(r['regressions'])}; accepted: {len(r['accepted'])}; "
              f"candidate broken internal fragments: {len(r['candidate_internal_broken_fragments'])}.")
        if r["assumed_mappings"]:
            print("Route mappings are assumptions, not verified redirects.")
        if r["stale_acceptances"]:
            print(f"Stale policy entries: {', '.join(r['stale_acceptances'])}")
    return int(bool(r["regressions"]))


if __name__ == "__main__":
    raise SystemExit(main())
