/* Web copy only: load clips in the order they are watched, instead of all of them at once.
   The current page streams first; the following pages are then fetched whole, two at a time. */
(() => {
  "use strict";
  const slides = Array.from(document.querySelectorAll(".slide"));
  const online = location.protocol.startsWith("http");
  const blobs = new Map();                       // url -> object URL, fetched whole
  const flights = new Map();                     // url -> AbortController
  const streaming = new Set();                   // clips of the current page still buffering
  const LANES = 2;
  let at = 0;

  const vids = (i) => (slides[i] ? Array.from(slides[i].querySelectorAll("video[data-src]")) : []);
  const poster = (v) => { if (v.dataset.poster) { v.poster = v.dataset.poster; delete v.dataset.poster; } };
  const full = (v) => v.readyState >= 4 || (v.duration && v.buffered.length && v.buffered.end(v.buffered.length - 1) >= v.duration - 0.2);
  const mark = (v) => { const s = v.closest(".slide"); s.classList.toggle("is-loading", Array.from(s.querySelectorAll("video[data-src]")).some((x) => x.getAttribute("src") && x.readyState < 3 && !x.error)); };

  function attach(v, src) {
    v.src = src;
    v.preload = "auto";
    if (!online) return;
    streaming.add(v);
    mark(v);
  }

  function settle(v) {
    mark(v);
    if (streaming.has(v) && full(v)) { streaming.delete(v); pump(); }
  }

  function show(i) {                             // called on every page turn, before playback starts
    at = i;
    const now = new Set(vids(i).map((v) => v.dataset.src));
    const soon = new Set(vids(i + 1).map((v) => v.dataset.src));
    flights.forEach((ctl, url) => { if (now.has(url) || !soon.has(url)) { ctl.abort(); flights.delete(url); } });
    streaming.forEach((v) => { if (!slides[i].contains(v)) streaming.delete(v); });
    [i, i + 1, i - 1].forEach((k) => { vids(k).forEach(poster); if (slides[k]) slides[k].querySelectorAll("img").forEach((m) => { m.loading = "eager"; }); });
    vids(i).forEach((v) => {
      if (v.getAttribute("src")) { if (online && !full(v)) { streaming.add(v); mark(v); } return; }
      const url = v.dataset.src;
      attach(v, blobs.get(url) || url);
    });
    pump();
  }

  function next() {
    for (let d = 1; d <= slides.length; d += 1) {
      const i = (at + d) % slides.length;
      for (const v of vids(i)) {
        const url = v.dataset.src;
        poster(v);
        if (!v.getAttribute("src") && !blobs.has(url) && !flights.has(url)) return url;
      }
    }
    return null;
  }

  function pump() {
    if (!online || streaming.size) return;
    while (flights.size < LANES) {
      const url = next();
      if (!url) return;
      const ctl = new AbortController();
      flights.set(url, ctl);
      fetch(url, { signal: ctl.signal })
        .then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.blob(); })
        .then((b) => { blobs.set(url, URL.createObjectURL(b)); if (flights.get(url) === ctl) flights.delete(url); pump(); })
        .catch(() => { if (flights.get(url) !== ctl) return; flights.delete(url); setTimeout(pump, 1500); });
    }
  }

  slides.forEach((s) => s.querySelectorAll("video[data-src]").forEach((v) => {
    ["loadeddata", "progress", "canplay", "canplaythrough", "playing", "suspend"].forEach((e) => v.addEventListener(e, () => settle(v)));
    v.addEventListener("waiting", () => mark(v));
    v.addEventListener("error", () => {          // a dropped connection: try the same clip again
      streaming.delete(v);
      const n = Number(v.dataset.retry || 0);
      if (n < 4) {
        v.dataset.retry = n + 1;
        setTimeout(() => { attach(v, `${v.dataset.src}?r=${n + 1}`); if (slides[at].contains(v) && v.dataset.autoplay === "loop") v.play().catch(() => {}); }, 1000 * (n + 1));
      }
      pump();
    });
  }));
  window.addEventListener("beforeprint", () => slides.forEach((_, i) => vids(i).forEach(poster)));

  if (!window.matchMedia("(min-width: 960px) and (min-height: 540px)").matches) {
    const io = new IntersectionObserver((es) => es.forEach((e) => {
      if (!e.isIntersecting) return;
      const v = e.target; poster(v);
      if (!v.getAttribute("src")) attach(v, blobs.get(v.dataset.src) || v.dataset.src);
    }), { rootMargin: "60% 0px" });
    slides.forEach((_, i) => vids(i).forEach((v) => io.observe(v)));
  }
  window.deckLoad = show;
})();
