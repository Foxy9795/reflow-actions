# Reading Path Studio

**Make a scanned page read the way it looks.** OCR can identify all the words and still put them in the wrong sequence, especially on two-column scans. Reading Path Studio is a local workbench for reviewing the scan next to its editable reading path and exporting structured HTML. It is a standalone tool, not a patch for OCRmyPDF.

| Workflow | What you see |
| --- | --- |
| Read a scan | Local rasterization and OCR produce numbered lines, page previews, and confidence hints. |
| Review order | Select a region on the page or in the keyboard-accessible sequence list; use column suggestions, move lines, and undo changes. |
| Repair text and structure | Correct OCR text, add heading roles, join paragraph lines, annotate simple tables or omit decorative text. |
| Export | Preview the same semantic block sequence the downloaded, self-contained HTML will use. |

## Start in about one minute

Install Python 3.10+, Poppler (`pdfinfo` and `pdftoppm`) and Tesseract with its English language data. Python's standard library serves the app; there is no pip or npm dependency to use it.

- Debian/Ubuntu: `sudo apt install poppler-utils tesseract-ocr tesseract-ocr-eng`
- macOS: `brew install poppler tesseract`
- Windows: install Poppler and Tesseract from trusted distributions, put their executables on PATH, and use `py -3 studio.py`. Windows has not been tested in this release.

Run `python3 studio.py` and open **http://127.0.0.1:8765**. Use `--port 0` for a free port or `--port 9810` for a custom port. Stop the server with Ctrl+C. Use the exact printed URL.

1. Choose **Try the field guide**. It actually reads a bundled **image-only** PDF, not hard-coded OCR output.
2. Check the numbered regions. The raw sequence can alternate between columns. Choose **Suggest columns** and check that the left survey ends before the evening survey starts. Use **Undo** to compare.
3. Focus a line and press **Alt+↑/↓**, or use **Move earlier/later**. Change its text or role and select **Save line**. You can undo the last 60 text and order edits.
4. Mark section names as headings. Choose **Continue prior paragraph** only where a printed line wraps. For a simple table, mark consecutive regions as **Table header** and **Table row**; use one `|` between each pair of cells, with no empty cells. Rows with different widths become separate tables; malformed rows remain paragraphs so text is not discarded.
5. Check document title and HTML language, preview the output, then download it. A multi-page export includes page headings. Review reading order and meaningful images separately before you distribute it.

To read your own scan, choose a PDF (1–8 pages, at most 16 MiB). For another OCR language, install the relevant Tesseract data and enter its code, e.g. `deu`; check installed choices using `tesseract --list-langs`. Select the language of the **HTML** separately with a tag such as `de` or `en-IN`.

## What this does and does not verify

- It exports an ordered HTML alternative. It does **not** modify or tag the original PDF, inspect existing PDF tags, reconstruct missing content, generate meaningful alt text, support complex tables, or certify WCAG/PDF-UA compliance.
- Page order is fixed. Column suggestions and large-gap splitting are intentionally conservative heuristics for simple layouts and may mistake aligned form fields for columns. Right-to-left and multilingual layout ordering has not been verified. OCR may split, merge, omit, or misread text.
- The app does not inspect your folders or call external services. The browser sends the selected bytes to the loopback server. Poppler/Tesseract read files in a temporary directory that is removed on normal completion. Edits live in the open browser tab unless you select **Save review checkpoint**. Reopen a saved checkpoint using the file input in the import panel; it restores all pages, text, roles, edited order, title and language, but not undo history. It contains the full raster previews and recognized text, and should be stored as privately as the original. No autosave, account or server-side project storage is used. This is not a sandbox for hostile PDFs. Keep Poppler and Tesseract patched; process only trusted documents in a normal, non-administrator account; do not expose the server to other computers.
- The converter limits PDF bytes/pages, decoded raster dimensions, total preview size, and subprocess time. Still close it after use; a native converter could consume resources or mishandle a malicious file.

## Development and verification

```sh
python3 -B -m unittest discover -s tests -p 'test_*.py'
node --test tests/core.test.js
python3 -m pip install playwright
python3 -m playwright install chromium
python3 -B tests/browser_e2e.py
```

An existing Chromium-style executable can be selected with `CHROMIUM_BIN=/path/to/chromium` for the browser acceptance test. The Python suite explicitly skips the real OCR case if system executables are missing; don't count a skip as a pass. The browser scenario tests the real server, real OCR, keyboard movement/undo, editing, structure, exact downloaded bytes, and closing/reopening a checkpoint without changing those bytes. It does not replace testing with screen readers and their users. To regenerate the synthetic scan on Linux, use `python3 examples/make_demo.py` with Pillow and DejaVu fonts available.

`studio.py` owns PDF → raster → TSV → region conversion plus the loopback server. In the browser, `web/core.js` owns order and semantic HTML generation; `web/app.js` owns the interaction. The fixture is synthetic and contains no real personal data.

The problem is documented in [OCRmyPDF #1035](https://github.com/ocrmypdf/OCRmyPDF/issues/1035). For why output order matters, see [W3C PDF3: Ensuring correct tab and reading order](https://www.w3.org/WAI/WCAG22/Techniques/pdf/PDF3). This project is not affiliated with those projects.

MIT-licensed. See [LICENSE](LICENSE).

### Manual screen-reader acceptance check

I recommend reviewing both the app and the generated file with the screen reader your audience uses:

1. **NVDA on Windows:** Start NVDA, open the app in Firefox or Chrome, and navigate by landmark or Tab. Confirm the upload, language, sequence, move and save controls announce their accessible names. Import the demo, expect the OCR completion notification, and use the named Move buttons if Alt+Arrow conflicts with your NVDA settings.
2. With the HTML preview or downloaded file open in the browser, use the headings list (NVDA+F7, then Headings) to check the title and marked headings. Use NVDA+Down Arrow to read continuously: morning paragraphs should come before evening paragraphs. For a simple annotated table, Tab/focus the document and read table cells using the screen reader's table commands, confirming the corresponding column heading is announced.
3. **VoiceOver on macOS:** In Safari, enable VoiceOver and use the rotor (VO+U) to inspect landmarks and headings. Move through the sequence and test the named buttons using VO+Space. Read through the exported document with VO+A and verify the same order and table semantics. Keyboard shortcuts vary by VoiceOver navigation and Quick Nav configuration.
4. Check the output against the original scan for missed content, reading order, language, headings, links, images and punctuation. Do not treat successful OCR or an HTML validation pass as proof of accessibility.

These steps are a manual checklist, not a claim that NVDA or VoiceOver was run for this release.
