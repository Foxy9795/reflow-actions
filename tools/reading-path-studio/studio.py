"""Local-only Reading Path Studio HTTP server and OCR pipeline."""
from __future__ import annotations
import argparse
import base64
import csv
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import io
import json
import os
from pathlib import Path
import re
import shutil
from statistics import median
import subprocess
import tempfile
import threading
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent
MAX_BYTES = 16 * 1024 * 1024
MAX_PAGES = 8
OCR_LOCK = threading.BoundedSemaphore(1)
STATIC = {"/": ("index.html", "text/html"), "/app.js": ("app.js", "text/javascript"),
          "/style.css": ("style.css", "text/css"), "/core.js": ("core.js", "text/javascript"),
          "/checkpoint.js": ("checkpoint.js", "text/javascript")}

class StudioError(Exception):
    pass

def run(command, cwd, timeout=25):
    try:
        return subprocess.run(command, cwd=cwd, check=True, timeout=timeout,
                              stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                              stdin=subprocess.DEVNULL,
                              env={**os.environ, "LC_ALL": "C", "OMP_THREAD_LIMIT": "1"}).stdout
    except FileNotFoundError as exc:
        raise StudioError(f"Required executable missing: {command[0]}.") from exc
    except subprocess.TimeoutExpired as exc:
        raise StudioError(f"{command[0]} timed out on this document.") from exc
    except subprocess.CalledProcessError as exc:
        raise StudioError(f"{command[0]} could not process this document (exit {exc.returncode}).") from exc

def parse_tsv(data):
    groups = {}
    for row in csv.DictReader(io.StringIO(data), delimiter="\t", quoting=csv.QUOTE_NONE):
        if row.get("level") != "5" or not (value := row.get("text", "").strip()):
            continue
        try:
            k = tuple(int(row[n]) for n in ("block_num", "par_num", "line_num"))
            x, y, w, h = (int(row[n]) for n in ("left", "top", "width", "height"))
            conf = float(row["conf"])
        except (ValueError, KeyError, TypeError):
            continue
        if min(x, y) < 0 or min(w, h) <= 0 or not 0 <= conf <= 100:
            continue
        groups.setdefault(k, []).append((x, y, x+w, y+h, conf, value))
    result = []
    segments = []
    for words in groups.values():
        # Tesseract sometimes emits an entire two-column row as one line.
        # Keep OCR word order and split only across conspicuously large gaps.
        threshold = max(38, median(row[3]-row[1] for row in words)*2.2)
        segment = []
        for word in words:
            if segment:
                prior = segment[-1]
                gap = max(word[0]-prior[2], prior[0]-word[2])
                if gap > threshold:
                    segments.append(segment)
                    segment = []
            segment.append(word)
        if segment:
            segments.append(segment)
    for words in segments:
        left, top = min(r[0] for r in words), min(r[1] for r in words)
        right, bottom = max(r[2] for r in words), max(r[3] for r in words)
        result.append({"bbox": [left, top, right-left, bottom-top],
                       "confidence": round(sum(r[4] for r in words)/len(words)),
                       "text": " ".join(r[5] for r in words)[:3000]})
    return result

def ocr_pdf(data, language="eng"):
    if not data.startswith(b"%PDF-"):
        raise StudioError("A PDF file is required.")
    if len(data) > MAX_BYTES:
        raise StudioError("PDF exceeds the 16 MiB limit.")
    if not re.fullmatch(r"[A-Za-z0-9_]+(?:\+[A-Za-z0-9_]+){0,2}", language):
        raise StudioError("Choose one to three valid installed OCR language names.")
    with tempfile.TemporaryDirectory(prefix="reading-path-") as temp:
        root = Path(temp)
        (root/"input.pdf").write_bytes(data)
        info = run(["pdfinfo", "input.pdf"], temp).decode("ascii", errors="replace")
        match = re.search(r"^Pages:\s+(\d+)$", info, re.MULTILINE)
        if not match or not 1 <= int(match[1]) <= MAX_PAGES:
            raise StudioError("The PDF must have between one and eight pages.")
        pages = []
        total_png_bytes = 0
        for n in range(1, int(match[1])+1):
            run(["pdftoppm", "-f", str(n), "-l", str(n), "-scale-to", "2200",
                 "-singlefile", "-png", "input.pdf", "page"], temp)
            png = (root/"page.png").read_bytes()
            total_png_bytes += len(png)
            if total_png_bytes > 32 * 1024 * 1024:
                raise StudioError("Rendered previews exceed the 32 MiB limit; split the PDF.")
            width, height = (int.from_bytes(png[i:i+4], "big") for i in (16,20))
            if max(width,height)>2200 or min(width,height)<1:
                raise StudioError("Invalid raster dimensions.")
            rows = parse_tsv(run(["tesseract", "page.png", "stdout", "-l", language, "--psm", "3", "tsv"], temp).decode("utf-8", "replace"))
            if len(rows) > 1500:
                raise StudioError(f"Page {n} exceeds the maximum of 1,500 OCR lines.")
            pages.append({"number": n, "width": width, "height": height,
                          "image": "data:image/png;base64,"+base64.b64encode(png).decode("ascii"),
                          "regions": rows})
        return {"pages": pages}

class Handler(BaseHTTPRequestHandler):
    server_version = "ReadingPath"
    def allowed(self, post=False):
        host = f"127.0.0.1:{self.server.server_port}"
        origin = self.headers.get("Origin")
        return self.headers.get("Host") == host and (not post or origin == f"http://{host}")
    def payload(self, status, body, mime="application/json"):
        self.send_response(status)
        self.send_header("Content-Type", mime+"; charset=utf-8" if mime.startswith(("text/","application/json")) else mime)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'")
        self.send_header("Referrer-Policy", "no-referrer")
        self.end_headers()
        try:
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            pass
    def problem(self, status, error):
        self.payload(status,json.dumps({"error": str(error)}).encode())
    def do_GET(self):
        if not self.allowed():
            return self.problem(403,"Open the exact local URL printed in the terminal.")
        path=urlsplit(self.path).path
        if path in STATIC:
            name,mime=STATIC[path]
            return self.payload(200, (ROOT/"web"/name).read_bytes(), mime)
        if path == "/demo.pdf":
            return self.payload(200,(ROOT/"examples"/"column-handout.pdf").read_bytes(),"application/pdf")
        self.problem(404,"Not found.")
    def do_POST(self):
        if not self.allowed(post=True):
            return self.problem(403,"Cross-origin requests are not permitted.")
        if self.path != "/api/ocr":
            return self.problem(404,"Not found.")
        if self.headers.get("Content-Type") != "application/pdf":
            return self.problem(415,"Expected application/pdf.")
        try:
            size=int(self.headers.get("Content-Length",""))
        except ValueError:
            size=-1
        if not 1 <= size <= MAX_BYTES:
            return self.problem(413,"Choose a PDF under 16 MiB.")
        if not OCR_LOCK.acquire(blocking=False):
            return self.problem(429,"Another document is being processed. Retry after it completes.")
        try:
            self.connection.settimeout(15)
            data=self.rfile.read(size)
            if len(data)!=size:
                raise StudioError("Incomplete PDF body.")
            out=ocr_pdf(data, self.headers.get("X-OCR-Language","eng"))
            self.payload(200,json.dumps(out,ensure_ascii=False).encode("utf-8"))
        except (StudioError,TimeoutError) as exc:
            self.problem(422,exc)
        finally:
            OCR_LOCK.release()

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port",type=int,default=8765)
    args=parser.parse_args()
    missing=[x for x in ("pdfinfo","pdftoppm","tesseract") if not shutil.which(x)]
    if missing:
        parser.exit(2,"Install Poppler and Tesseract first. Missing: "+", ".join(missing)+"\n")
    with ThreadingHTTPServer(("127.0.0.1",args.port),Handler) as server:
        print(f"Reading Path Studio: http://127.0.0.1:{server.server_port}",flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass

if __name__=="__main__":
    main()
