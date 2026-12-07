import http.client
import json
from pathlib import Path
import shutil
import threading
import unittest
from http.server import ThreadingHTTPServer
import studio

PDF = Path(__file__).resolve().parents[1] / "examples" / "column-handout.pdf"

class OCRTests(unittest.TestCase):
    def test_rejects_non_pdf_bytes(self):
        with self.assertRaisesRegex(studio.StudioError, "PDF file is required"):
            studio.ocr_pdf(b"not a PDF")

    def test_rejects_option_like_language(self):
        with self.assertRaisesRegex(studio.StudioError, "valid installed"):
            studio.ocr_pdf(b"%PDF-1.4", "--not-an-option")

    def test_rejects_bad_tsv_and_separates_column_gap(self):
        columns = "level\tblock_num\tpar_num\tline_num\tleft\ttop\twidth\theight\tconf\ttext\n"
        rows = "5\t1\t1\t1\t10\t20\t21\t15\t89.2\tA\n5\t1\t1\t1\t35\t20\t20\t15\t90.2\tbird\n5\t1\t1\t1\t410\t20\t100\t15\t95.0\tEvening\n5\t5\t1\t1\t0\t0\t0\t0\t99\tNot valid\n"
        actual = studio.parse_tsv(columns + rows)
        self.assertEqual([v["text"] for v in actual], ["A bird", "Evening"])
        self.assertEqual(actual[0]["bbox"], [10,20,45,15])

    @unittest.skipUnless(all(shutil.which(t) for t in ("pdfinfo","pdftoppm","tesseract")), "OCR dependencies missing")
    def test_real_raster_fixture_has_two_columns(self):
        page, = studio.ocr_pdf(PDF.read_bytes())["pages"]
        lines = [r["text"] for r in page["regions"]]
        self.assertGreaterEqual(len(lines),10)
        self.assertIn("Morning Survey",lines)
        self.assertIn("Evening Survey",lines)
        self.assertTrue(any("wind was cooler at dusk" in line for line in lines))
        self.assertTrue(page["image"].startswith("data:image/png;base64,"))

class HTTPTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = ThreadingHTTPServer(("127.0.0.1",0),studio.Handler)
        cls.t = threading.Thread(target=cls.server.serve_forever,daemon=True)
        cls.t.start()
        cls.port = cls.server.server_port

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.t.join()

    def request(self,method,path,body=None,headers=None):
        c = http.client.HTTPConnection("127.0.0.1",self.port,timeout=4)
        try:
            c.request(method,path,body,headers or {})
            r = c.getresponse()
            return r.status,dict(r.getheaders()),r.read()
        finally:
            c.close()

    def test_static_pages_have_privacy_headers_and_no_cors(self):
        code,head,body=self.request("GET","/")
        self.assertEqual(code,200)
        self.assertIn("frame-ancestors 'none'",head["Content-Security-Policy"])
        self.assertNotIn("Access-Control-Allow-Origin",head)
        self.assertIn(b"Reading Path Studio",body)

    def test_cross_origin_and_wrong_host_refused(self):
        self.assertEqual(self.request("GET","/",headers={"Host":"not-local.test"})[0],403)
        code,_,_=self.request("POST","/api/ocr",b"%PDF-1.4",{"Origin":"https://foreign.test","Content-Type":"application/pdf"})
        self.assertEqual(code,403)

    def test_invalid_local_upload_reports_error(self):
        headers={"Origin":f"http://127.0.0.1:{self.port}","Content-Type":"application/pdf"}
        code,_,body=self.request("POST","/api/ocr",b"Not a PDF",headers)
        self.assertEqual(code,422)
        self.assertIn("PDF file is required", json.loads(body)["error"])

    def test_fixed_routes_dont_serve_source_tree(self):
        self.assertEqual(self.request("GET","/../studio.py")[0],404)

if __name__=="__main__":
    unittest.main()
