"""Real Safari on macOS (GitHub Actions macos-latest), via safaridriver + Selenium.
Safari can't take full-page screenshots through WebDriver, so this captures the first screen."""
import json, os, time, datetime

OUT = os.environ.get("QA_OUT", "out")
JOB = os.environ.get("QA_JOB", "safari")
URL = os.environ["QA_URL"]
SIZES = [s.strip() for s in os.environ.get("QA_SIZES", "1920x1080,768x1024,375x812").split(",") if s.strip()]
HIDE = os.environ.get("QA_HIDE_BANNERS", "true") != "false"
os.makedirs(OUT, exist_ok=True)

BANNER_CSS = """#onetrust-consent-sdk,#onetrust-banner-sdk,.onetrust-pc-dark-filter,#CybotCookiebotDialog,#CybotCookiebotDialogBodyUnderlay,
#usercentrics-root,#didomi-host,.qc-cmp2-container,.osano-cm-window,.cmplz-cookiebanner,.cc-window,.cc-banner,.cookie-notice,#cookie-notice,
#cookie-law-info-bar,.cky-consent-container,#truste-consent-track,#sp_message_container,.fc-consent-root,#cmpbox,#cmpbox2,
[class*="cookie-banner" i],[id*="cookie-banner" i],[class*="consent-banner" i],[id*="consent-banner" i]{display:none!important;visibility:hidden!important}
*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;transition:none!important;caret-color:transparent!important}"""
# The Mac VM shows classic scrollbars, which take ~15px of width and shift the layout; Chrome's screenshots have none.
NO_SCROLLBARS = """html{scrollbar-width:none!important}::-webkit-scrollbar{display:none!important;width:0!important;height:0!important}"""

SCROLL_THROUGH = """var done = arguments[arguments.length - 1];
var step = Math.max(200, Math.floor(innerHeight * 0.8)), max = Math.min(document.documentElement.scrollHeight, 15000), y = 0;
(function next() { if (y >= max) { scrollTo(0, 0); return setTimeout(done, 800); } scrollTo(0, y); y += step; setTimeout(next, 150); })();"""

result = {"job": JOB, "runId": os.environ.get("QA_RUN_ID", "local"), "url": URL,
          "startedAt": datetime.datetime.utcnow().isoformat() + "Z", "shots": []}

def save():
    with open(os.path.join(OUT, f"{JOB}.json"), "w") as f:
        json.dump(result, f, indent=2)

try:
    from selenium import webdriver
    driver = webdriver.Safari()
except Exception as e:  # noqa: BLE001
    for s in SIZES:
        result["shots"].append({"browser": "safari", "label": "Safari", "engine": "WebKit", "real": True, "size": s,
                                "error": f"Could not start Safari: {str(e).splitlines()[0]}"})
    save()
    raise SystemExit(0)

version = driver.capabilities.get("browserVersion", "")
driver.set_page_load_timeout(90)
driver.set_script_timeout(60)
add_style = "var s=document.createElement('style');s.textContent=arguments[0];document.head.appendChild(s);"
for s in SIZES:
    w, h = [int(x) for x in s.lower().split("x")]
    shot = {"browser": "safari", "label": "Safari", "engine": "WebKit", "real": True, "version": version,
            "size": s, "file": f"safari-{s}.png", "kind": "screen", "consoleErrors": [], "failedRequests": [],
            "note": "Real Safari captures the first screen only (WebDriver limitation). Console errors aren't available."}
    try:
        # Size the window so the *viewport* (inside Safari's toolbar) matches the requested size.
        driver.set_window_rect(0, 0, w, h)
        iw, ih = driver.execute_script("return [innerWidth, innerHeight]")
        driver.set_window_rect(0, 0, w + (w - iw), h + (h - ih))
        t0 = time.time()
        driver.get(URL)
        shot["loadMs"] = int((time.time() - t0) * 1000)
        # Wait for the page to finish (pages that never finish still get captured after 20 s).
        end = time.time() + 20
        while time.time() < end and driver.execute_script("return document.readyState") != "complete":
            time.sleep(0.5)
        driver.execute_script(add_style, NO_SCROLLBARS + (BANNER_CSS if HIDE else ""))
        try:  # scroll through once so lazy images / sections render, like the other browsers
            driver.execute_async_script(SCROLL_THROUGH)
        except Exception:  # noqa: BLE001
            driver.execute_script("scrollTo(0, 0)")
        time.sleep(2)
        m = driver.execute_script("""return {vw: innerWidth, vh: innerHeight, ph: document.documentElement.scrollHeight,
            ox: Math.max(0, document.documentElement.scrollWidth - innerWidth), dpr: devicePixelRatio,
            sw: screen.availWidth, sh: screen.availHeight}""")
        shot.update({"viewport": {"w": m["vw"], "h": m["vh"]}, "pageHeight": m["ph"], "overflowX": m["ox"], "dpr": m["dpr"],
                     "screen": {"w": m["sw"], "h": m["sh"]}})
        if m["vw"] != w:
            shot["note"] += f" Safari's window was {m['vw']}px wide instead of {w}px (the Mac's screen is {m['sw']}×{m['sh']})."
        elif m["vh"] < h:
            shot["note"] += f" The Mac's screen is {m['sw']}×{m['sh']}, so only the top {m['vh']}px could be shown."
        driver.save_screenshot(os.path.join(OUT, shot["file"]))
    except Exception as e:  # noqa: BLE001
        shot["error"] = str(e).splitlines()[0]
        shot.pop("file", None)
    result["shots"].append(shot)
    save()
    print(f"Safari {s}: {'ERROR ' + shot['error'] if 'error' in shot else 'ok'}")

driver.quit()
result["finishedAt"] = datetime.datetime.utcnow().isoformat() + "Z"
save()
