"""Isolated Chromium QA for the public-source case, storage and custom imports."""
import json
import os
from pathlib import Path
from time import perf_counter

from playwright.sync_api import sync_playwright, expect

BASE = os.getenv("XYLEM_QA_URL", "http://127.0.0.1:3000")
OUT = Path(os.getenv("XYLEM_QA_OUT", "audit/v2-workspace/v21-browser"))
OUT.mkdir(parents=True, exist_ok=True)


def submit(page):
    page.locator("#modalForm button[type=submit]").click()


def fill_review(page):
    page.locator("[name=actor]").fill("Browser QA")
    page.locator("[name=rationale]").fill("Isolated browser test")


with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.getenv("XYLEM_CHROMIUM"), args=["--no-sandbox"])
    context = browser.new_context(viewport={"width": 1440, "height": 900}, accept_downloads=True)
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    start = perf_counter()
    page.goto(BASE + "/v2/", wait_until="domcontentloaded")
    expect(page.get_by_role("heading", name="System explorer")).to_be_visible()
    startup = round((perf_counter() - start) * 1000)
    start = perf_counter()
    page.locator("#query").fill("Daggett")
    expect(page.locator("#systemTable tbody tr")).to_have_count(1)
    filtering = round((perf_counter() - start) * 1000)
    start = perf_counter()
    page.locator("[data-pick=CA3600086]").click()
    expect(page.locator("#inspector")).to_contain_text("795")
    interaction = round((perf_counter() - start) * 1000)
    page.get_by_role("button", name="Context", exact=True).click()
    page.get_by_role("link", name="Open connection screening").click()
    expect(page.locator("#view")).to_contain_text("no receiving system within 3 miles")
    page.get_by_role("link", name="Data & methods").click()
    page.get_by_role("button", name="Daggett / Terrace case").click()
    submit(page)
    expect(page.get_by_role("heading", name="Daggett capital consolidation")).to_be_visible()
    page.get_by_role("button", name="Alternatives", exact=True).click()
    expect(page.locator("#projectDetail")).to_contain_text("$13,989,000")
    expect(page.locator("#projectDetail tbody tr")).to_have_count(5)
    assert page.locator("#projectDetail tbody").get_by_text("Unknown", exact=True).count() == 10
    page.screenshot(path=OUT / "daggett-alternatives-desktop.png", full_page=True)
    page.get_by_role("link", name="Funding", exact=True).click()
    for value in ["$16,000,000", "$34,466,327", "$337,880", "$11,038,500", "D2517009"]:
        expect(page.locator("#view")).to_contain_text(value)
    page.get_by_role("link", name="Scenarios").click()
    page.locator("#runForm [name=budget]").fill("12000000")
    page.locator("#runForm [name=year]").fill("2024")
    page.get_by_role("button", name="Run scope plan").click()
    page.get_by_role("button", name="Cancel run", exact=True).click()
    expect(page.locator("#scopeResults")).to_contain_text("canceled")
    start = perf_counter()
    page.get_by_role("button", name="Run scope plan").click()
    expect(page.get_by_role("button", name="Save run receipt")).to_be_enabled()
    worker = round((perf_counter() - start) * 1000)
    expect(page.locator("#scopeResults")).to_contain_text("$11,038,500")
    expect(page.locator("#scopeResults")).to_contain_text("optimal")
    page.evaluate("window.scrollTo(0,0)")
    page.screenshot(path=OUT / "after-scenarios-1440.png", full_page=True)
    page.get_by_role("button", name="Save run receipt").click()
    expect(page.locator("#toast")).to_contain_text("Run receipt saved")
    page.get_by_role("link", name="Reports").click()
    expect(page.locator("#packet")).to_contain_text("$11,038,500")
    with page.expect_download() as download:
        page.get_by_role("button", name="Export receipt").click()
    download.value.save_as(OUT / "daggett-receipt.json")
    receipt = json.loads((OUT / "daggett-receipt.json").read_text())
    assert receipt["result"]["ids"] == ["case-daggett-capital"]
    page.reload(wait_until="domcontentloaded")
    expect(page.locator("#packet")).to_contain_text(receipt["scenarioHash"])
    for width in [1024, 768, 390, 320]:
        page.set_viewport_size({"width": width, "height": 844})
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), (
            width, page.evaluate("""Array.from(document.querySelectorAll('body *')).filter(
            e => e.getBoundingClientRect().right > innerWidth+1 && !e.closest('.datawrap') && !e.closest('.leaflet-container')
            ).map(e=>[e.tagName,e.id,e.className]).slice(0,12)"""))
        if width == 390:
            page.get_by_role("link", name="Scenarios").click()
            page.screenshot(path=OUT / "after-scenarios-390.png", full_page=True)
            page.get_by_role("link", name="Reports").click()
            page.screenshot(path=OUT / "daggett-report-390.png", full_page=True)

    page.set_viewport_size({"width": 1440, "height": 900})
    page.locator("#workspaceSelect").click()
    page.get_by_role("button", name="Create workspace").click()
    page.locator("#modalForm [name=name]").fill("Browser test inventory")
    page.locator("#modalForm [name=base]").select_option("custom")
    submit(page)
    expect(page.locator("#regionName")).to_have_text("Browser test inventory")
    page.get_by_role("button", name="Stage dataset").click()
    fd = page.locator("#modalForm")
    fd.locator("[name=dataset]").set_input_files({"name":"test-registry.csv","mimeType":"text/csv",
        "buffer":b"id,name,population,connections\nTEST010,River test system,100,0\nTEST020,Invalid count,0.2,"})
    fd.locator("[name=publisher]").fill("Synthetic browser fixture")
    fd.locator("[name=source]").fill("https://example.org/")
    fd.locator("[name=publication]").fill("2026-12-23")
    submit(page)
    expect(page.get_by_role("heading", name="Inspect and map 2 rows")).to_be_visible()
    submit(page)
    expect(page.get_by_role("heading", name="Review import matches")).to_be_visible()
    expect(page.locator("#dialogContent")).to_contain_text("1 accepted")
    expect(page.locator("#dialogContent")).to_contain_text("1 quarantined")
    fill_review(page)
    submit(page)
    expect(page.locator("#view")).to_contain_text("published with rejected rows")
    page.get_by_role("link", name="Systems", exact=True).click()
    expect(page.locator("#systemTable")).to_contain_text("River test system")
    expect(page.locator("#systemTable")).to_contain_text("Unknown")
    page.locator("[data-pick=TEST010]").click()
    page.get_by_role("button", name="Create project scope").click()
    page.locator("#modalForm [name=name]").fill("Local custom project")
    fill_review(page)
    submit(page)
    expect(page.get_by_role("heading", name="Local custom project")).to_be_visible()

    page.get_by_role("link", name="Connections", exact=True).click()
    page.get_by_role("button", name="Import corridor").click()
    route = {"type": "LineString", "coordinates": [[0, 1, 100], [0.01, 1, 108], [0.02, 1, 104]]}
    form = page.locator("#modalForm")
    form.locator("[name=name]").fill("Synthetic test corridor")
    form.locator("[name=receiver]").fill("TEST-RECEIVER")
    form.locator("[name=geojson]").set_input_files({"name":"test-route.geojson","mimeType":"application/geo+json","buffer":json.dumps(route).encode()})
    form.locator("[name=source]").fill("https://example.org/tile")
    form.locator("[name=date]").fill("2026-12-23")
    form.locator("[name=elevation]").fill("Synthetic height samples in meters")
    fill_review(page)
    submit(page)
    expect(page.locator("#view")).to_contain_text("Synthetic test corridor")
    page.get_by_role("button", name="Elevation profile").click()
    expect(page.get_by_role("img", name="Elevation plotted against cumulative horizontal distance")).to_be_visible()
    page.get_by_role("button", name="Close", exact=True).click()
    with page.expect_download() as geo_download:
        page.get_by_role("button", name="Export corridors as GeoJSON").click()
    geo_download.value.save_as(OUT / "synthetic-corridor.geojson")
    exported = json.loads((OUT / "synthetic-corridor.geojson").read_text())
    assert exported["features"][0]["geometry"] == route

    # Test compare-and-swap independently inside the browser's actual storage implementation.
    conflict = page.evaluate("""async () => {
      const storage = await import('/v2/storage.mjs');
      const db = await storage.openDatabase();
      const a = await storage.saveWorkspace(db,{id:'concurrency-test',name:'test',store:{}},null);
      const writes = await Promise.allSettled([
        storage.saveWorkspace(db,{...a,name:'first'},a.revision),
        storage.saveWorkspace(db,{...a,name:'second'},a.revision),
      ]);
      return [writes.filter(x=>x.status==='fulfilled').length,
        writes.filter(x=>x.status==='rejected'&&x.reason.message.includes('another tab')).length];
    }""")
    assert conflict == [1, 1]
    assert not errors, errors
    measurements = {"chromium":browser.version, "startup_ms":startup,
        "filter_ms":filtering, "system_selection_ms":interaction, "daggett_worker_ms":worker}
    (OUT / "measurements.json").write_text(json.dumps(measurements, indent=2) + "\n")
    print(json.dumps(measurements))
    browser.close()
