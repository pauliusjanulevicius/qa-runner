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
        time.sleep(3)
        if HIDE:
            driver.execute_script("var s=document.createElement('style');s.textContent=arguments[0];document.head.appendChild(s);", BANNER_CSS)
        time.sleep(1)
        m = driver.execute_script("""return {vw: innerWidth, vh: innerHeight, ph: document.documentElement.scrollHeight,
            ox: Math.max(0, document.documentElement.scrollWidth - innerWidth), dpr: devicePixelRatio}""")
        shot.update({"viewport": {"w": m["vw"], "h": m["vh"]}, "pageHeight": m["ph"], "overflowX": m["ox"], "dpr": m["dpr"]})
        if m["vw"] != w:
            shot["note"] += f" The macOS screen only allowed a {m['vw']}px wide window."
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
