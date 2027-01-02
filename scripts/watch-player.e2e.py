"""End-to-end regression test for the anime watch player (next episode, shortcuts).

Streams are faked, so no source-service is needed. Needs ffmpeg and Python Playwright.

  NEXT_PUBLIC_SOURCE_SERVICE_URL=http://source.test yarn workspace @animeflix/frontend dev -p 3100
  python scripts/watch-player.e2e.py [http://localhost:3100]
"""
import json
import re
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:3100"
ANIME = 151801  # Mashle, 12 episodes
CORS = {"Access-Control-Allow-Origin": "*"}
VIDEO = Path(tempfile.gettempdir()) / "kessoku-player-e2e.webm"


def make_video():
    if not VIDEO.exists():
        subprocess.run(
            ["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=s=160x90:r=5:d=120",
             "-c:v", "libvpx", "-g", "5", str(VIDEO)], check=True)
    return VIDEO.read_bytes()


def serve_video(route, data):
    m = re.match(r"bytes=(\d+)-(\d*)", route.request.headers.get("range", ""))
    start = int(m[1]) if m else 0
    end = int(m[2]) if m and m[2] else len(data) - 1
    headers = {**CORS, "Content-Type": "video/webm", "Accept-Ranges": "bytes"}
    if m:
        headers["Content-Range"] = f"bytes {start}-{end}/{len(data)}"
    route.fulfill(status=206 if m else 200, headers=headers, body=data[start:end + 1])


class Player:
    def __init__(self, page, episode=1):
        self.page = page
        res = page.goto(f"{BASE}/watch/{ANIME}?episode={episode}", timeout=30000)
        assert res.ok, f"watch page answered {res.status}"
        self.ready()

    def ready(self):
        self.page.wait_for_function(
            "() => { const v = document.querySelector('video'); return v && v.duration > 100 && !v.paused }",
            timeout=20000)

    def episode(self):
        return int(re.search(r"episode=(\d+)", self.page.url)[1])

    def settle(self):
        self.page.wait_for_timeout(2500)
        self.ready()

    def time(self):
        return self.page.evaluate("document.querySelector('video').currentTime")

    def seek(self, t):
        self.page.evaluate("t => { document.querySelector('video').currentTime = t }", t)
        self.page.wait_for_timeout(600)

    def entry(self):
        raw = self.page.evaluate("localStorage.getItem('kessoku.progress.v1')")
        return json.loads(raw or "{}").get(str(ANIME)) or {}

    def watched(self):
        return self.entry().get("watched", [])


def check(name, got, want):
    assert got == want, f"{name}: got {got!r}, want {want!r}"


def auto_next(page):
    p = Player(page)
    p.seek(119)
    p.settle()
    check("episode", p.episode(), 2)
    check("watched", p.watched(), [1])


def skip_outro(page):
    p = Player(page, 2)
    p.seek(22)  # more than 90 s left: only the jump itself can mark it
    page.get_by_role("button", name="Skip Outro").click()
    p.settle()
    check("episode", p.episode(), 3)
    check("watched", p.watched(), [2])


def last_episode(page):
    p = Player(page, 12)
    p.seek(119)
    page.wait_for_timeout(2500)
    check("episode", p.episode(), 12)
    check("watched", p.watched(), [12])


def next_key(page):
    p = Player(page)  # never clicked, never paused
    page.keyboard.press("n")
    p.settle()
    check("episode", p.episode(), 2)
    check("watched", p.watched(), [1])
    page.keyboard.press("N")  # caps lock, and a freshly mounted player
    p.settle()
    check("episode", p.episode(), 3)
    check("watched", p.watched(), [1, 2])


def seek_keys(page):
    p = Player(page)
    p.seek(40)
    page.keyboard.press("ArrowRight")
    page.keyboard.press("l")
    after = p.time()
    assert after > 48, f"forward while playing: {after}"
    page.keyboard.press("j")
    page.keyboard.press("ArrowLeft")
    assert p.time() < after - 8, f"back while playing: {p.time()}"
    page.keyboard.press("k")
    check("paused", page.evaluate("document.querySelector('video').paused"), True)
    page.keyboard.press(" ")
    check("paused", page.evaluate("document.querySelector('video').paused"), False)
    # Focused player: each press acts exactly once.
    page.locator("[aria-label='Video player']").focus()
    p.seek(40)
    page.keyboard.press("k")
    check("paused", page.evaluate("document.querySelector('video').paused"), True)


def keys_left_alone(page):
    p = Player(page)
    box = page.get_by_placeholder("Ep no.")
    box.click()
    page.keyboard.type("n k5")
    check("typed", box.input_value(), "n k5")
    check("episode", p.episode(), 1)
    box.evaluate("e => e.blur()")
    page.keyboard.press("Control+n")
    page.keyboard.press("Alt+n")
    page.wait_for_timeout(500)
    check("episode after modifiers", p.episode(), 1)
    volume = page.evaluate("document.querySelector('video').volume")
    page.keyboard.press("ArrowDown")
    check("volume", page.evaluate("document.querySelector('video').volume"), volume)
    page.wait_for_function("window.scrollY > 0", timeout=3000)


def tile_jump(page):
    p = Player(page)
    p.seek(20)
    page.locator("button[aria-current]", has_text=re.compile(r"^5$")).click()
    p.settle()
    check("episode", p.episode(), 5)
    check("watched", p.watched(), [])


def next_button(page):
    p = Player(page)
    page.mouse.move(600, 400)
    page.get_by_role("button", name="Next episode (n)").click()
    page.wait_for_url("**episode=2**")
    check("watched", p.watched(), [1])
    check("resume", p.entry()["ep"], 2)  # even before episode 2 has played
    p.settle()
    check("episode", p.episode(), 2)


def held_next_key(page):
    p = Player(page)
    page.locator("[aria-label='Video player']").focus()
    page.keyboard.down("n")
    for _ in range(40):
        page.keyboard.down("n")  # auto-repeat
        page.wait_for_timeout(50)
    page.keyboard.up("n")
    p.settle()
    check("episode", p.episode(), 2)


def menu_open(page):
    p = Player(page)
    page.locator("button[aria-current]", has_text=re.compile(r"^5$")).click(button="right")
    page.keyboard.press("n")
    page.wait_for_timeout(500)
    check("episode", p.episode(), 1)


def leaving_keeps_position(page):
    p = Player(page)
    p.seek(10)
    p.seek(25)  # inside the 5 s write throttle, so only the final write has it
    page.locator("button[aria-current]", has_text=re.compile(r"^5$")).click()
    page.wait_for_url("**episode=5**")
    entry = p.entry()
    check("resume episode", entry["ep"], 1)
    assert entry["sec"] >= 25, f"final position lost: {entry}"


def rewind_survives_leaving(page):
    p = Player(page, 6)
    p.seek(50)
    page.keyboard.press("k")
    page.wait_for_timeout(500)
    check("watched", p.watched(), [6])
    page.locator("button[aria-current]", has_text=re.compile(r"^2$")).click(button="right")
    page.get_by_role("menuitem", name="Unwatch from here").click()
    page.locator("button[aria-current]", has_text=re.compile(r"^2$")).click()
    p.settle()
    check("watched", p.watched(), [])


def embed_then_our_player(page):
    def no_source(route):
        route.fulfill(headers=CORS, json={"mode": "embed"})

    page.context.route("http://source.test/watch**", no_source)
    page.goto(f"{BASE}/watch/{ANIME}?episode=3", timeout=30000)
    retry = page.get_by_role("button", name="Try our server")
    retry.wait_for()
    page.context.unroute("http://source.test/watch**", no_source)
    retry.click()
    page.wait_for_function("() => document.querySelector('video')?.duration > 100", timeout=20000)


CASES = [embed_then_our_player, auto_next, skip_outro, last_episode, next_key, next_button, held_next_key, seek_keys,
         keys_left_alone, menu_open, tile_jump, leaving_keeps_position, rewind_survives_leaving]


def run(case):
    data = VIDEO.read_bytes()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(args=["--autoplay-policy=no-user-gesture-required"])
        ctx = browser.new_context(viewport={"width": 1280, "height": 800}, service_workers="block")
        ctx.route("http://source.test/watch**", lambda r: r.fulfill(headers=CORS, json={
            "mode": "direct", "provider": "test", "sources": [{"url": "http://source.test/v.webm"}]}))
        ctx.route("http://source.test/v.webm", lambda r: serve_video(r, data))
        ctx.route("**/api.aniskip.com/**", lambda r: r.fulfill(headers=CORS, json={
            "found": True, "results": [{"skipType": "ed", "interval": {"startTime": 20, "endTime": 120}}]}))
        page = ctx.new_page()
        try:
            case(page)
            return None
        except Exception as err:  # noqa: BLE001
            return str(err).splitlines()[0]
        finally:
            browser.close()


if __name__ == "__main__":
    make_video()
    with ThreadPoolExecutor(6) as pool:
        results = list(pool.map(run, CASES))
    for case, err in zip(CASES, results):
        print(f"{'FAIL' if err else 'PASS'}  {case.__name__}{'  ' + err if err else ''}")
    sys.exit(any(results))
