"""Real loopback browser + OCR + downloadable HTML acceptance scenario."""
import os
from pathlib import Path
import subprocess
import sys
import tempfile
from playwright.sync_api import sync_playwright,expect
ROOT=Path(__file__).resolve().parents[1]

def main():
    server=subprocess.Popen([sys.executable,"-B","studio.py","--port","0"],cwd=ROOT,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,text=True)
    try:
        uri=server.stdout.readline().split()[-1]
        with tempfile.TemporaryDirectory() as tmp,sync_playwright() as p:
            executable=os.environ.get("CHROMIUM_BIN")
            browser=p.chromium.launch(executable_path=executable or None)
            context=browser.new_context(accept_downloads=True,viewport={"width":1380,"height":1040})
            page=context.new_page()
            faults=[]
            bad_network=[]
            page.on("pageerror",lambda e:faults.append(str(e)))
            page.on("request",lambda req:bad_network.append(req.url) if not req.url.startswith((uri,"data:","blob:")) else None)
            page.goto(uri)
            page.get_by_role("button",name="Try the field guide").click()
            expect(page.get_by_role("status")).to_contain_text("Review the order before exporting",timeout=20000)
            items=page.locator("#lines button")
            page.get_by_role("button",name="Suggest columns").click()
            after=items.all_inner_texts()
            assert next(i for i,t in enumerate(after) if "sunrise" in t)<next(i for i,t in enumerate(after) if "Evening Survey" in t),after
            sunrise=page.get_by_role("button",name="before sunrise",exact=False)
            sunrise.focus()
            sunrise.press("Alt+ArrowUp")
            expect(page.get_by_role("status")).to_contain_text("Moved the line")
            expect(sunrise).to_be_focused()
            page.get_by_role("button",name="Undo",exact=True).click()
            assert after==items.all_inner_texts()
            page.get_by_role("button",name="Morning Survey",exact=False).click()
            page.get_by_label("Text",exact=True).fill("Morning <survey>")
            page.get_by_label("HTML role").select_option("h2")
            page.get_by_role("button",name="Save line").click()
            page.get_by_role("button",name="Preview HTML").click()
            expect(page.get_by_role("heading",name="Output preview")).to_be_focused()
            expect(page.get_by_role("heading",name="Morning <survey>")).to_be_visible()
            with page.expect_download() as dl:
                page.get_by_role("button",name="Download HTML").click()
            target=Path(tmp)/dl.value.suggested_filename
            dl.value.save_as(target)
            downloaded=target.read_text()
            assert "<h2>Morning &lt;survey&gt;</h2>" in downloaded
            assert downloaded.index("before sunrise")<downloaded.index("Evening Survey")
            assert "<script" not in downloaded
            with page.expect_download() as cp:
                page.get_by_role("button",name="Save review checkpoint").click()
            checkpoint=Path(tmp)/cp.value.suggested_filename
            cp.value.save_as(checkpoint)
            page.reload()
            expect(page.locator("#workbench")).to_be_hidden()
            page.get_by_label("Reopen a review checkpoint").set_input_files(checkpoint)
            expect(page.get_by_role("status")).to_contain_text("Edited text and reading order restored")
            with page.expect_download() as replay:
                page.get_by_role("button",name="Download HTML").click()
            reopened=Path(tmp)/"reopened.html"
            replay.value.save_as(reopened)
            assert reopened.read_bytes()==target.read_bytes()
            page.get_by_label("Source PDF").set_input_files(ROOT/"examples"/"column-handout.pdf")
            page.get_by_role("button",name="Analyze PDF").click()
            expect(page.get_by_role("status")).to_contain_text("Review the order before exporting",timeout=20000)
            page.set_viewport_size({"width":390,"height":850})
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
            assert not faults,faults
            assert not bad_network,bad_network
            if os.environ.get("BROWSER_SCREENSHOT"):
                page.set_viewport_size({"width":1380,"height":1040})
                page.screenshot(path=os.environ["BROWSER_SCREENSHOT"],full_page=True)
            browser.close()
            print("PASS: real scanned PDF → local OCR → visual-order correction, keyboard reorder and undo → semantic preview → actual escaped HTML download; checkpoint reload yields identical HTML, arbitrary local PDF upload and mobile replay.")
    finally:
        server.terminate()
        server.wait(timeout=5)

if __name__=="__main__":main()
