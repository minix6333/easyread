/*!
 * liquid-glass.js — Apple-style liquid glass refraction for any element.
 *
 * Usage:
 *   <script src="liquid-glass.js"></script>
 *   const glass = liquidGlass(document.querySelector('.my-card'), { scale: -112 });
 *
 * The module owns the SVG filter, displacement map, backdrop-filter wiring,
 * resize handling, and the frosted-blur fallback for browsers that can't do
 * SVG-filtered backdrops (Safari, Firefox). Visual dressing (tint, inner
 * highlight, glare, shadows) stays in your CSS — see GLASS.md for the recipe.
 *
 * Technique per https://aave.com/design/building-glass-for-the-web and
 * https://github.com/rizroze/liquid-glass
 */
(function (global) {
  "use strict";

  const SVG_NS = "http://www.w3.org/2000/svg";
  let uid = 0;
  let svgDefs = null;

  // Chromium can apply SVG filters via backdrop-filter; Safari and Firefox
  // silently no-op, so they get the frosted fallback instead.
  const supported = (() => {
    const ua = navigator.userAgent;
    const isSafari = /Safari/.test(ua) && !/Chrome|Chromium|Edg/.test(ua);
    const isFirefox = /Firefox/.test(ua);
    if (isSafari || isFirefox) return false;
    if (!CSS.supports("backdrop-filter", "url(#lg)")) return false;
    try {
      const c = document.createElement("canvas");
      c.width = c.height = 4;
      c.getContext("2d").getImageData(0, 0, 1, 1);
      return true;
    } catch (_) {
      return false;
    }
  })();

  function ensureDefs() {
    if (svgDefs) return svgDefs;
    const svg = document.createElementNS(SVG_NS, "svg");
    // width/height 0 keeps it renderable (display:none would break feImage)
    svg.setAttribute("width", "0");
    svg.setAttribute("height", "0");
    svg.setAttribute("aria-hidden", "true");
    svg.style.position = "absolute";
    svgDefs = document.createElementNS(SVG_NS, "defs");
    svg.appendChild(svgDefs);
    document.body.appendChild(svg);
    return svgDefs;
  }

  // Displacement map, gradient-difference method: a red left->right ramp
  // encodes X displacement, a blue top->bottom ramp encodes Y ("difference"
  // keeps both since the channels are disjoint). A blurred, inset 50%-gray
  // rounded rect neutralizes the interior, confining the refraction bulge to
  // an edge band whose curvature is set by the blur radius.
  // FOLI: the map only depends on the size and shape, and toDataURL() is the slow part (5–20 ms each). A row of
  // same-size toolbar buttons, or a menu opened again, reuses the one already made.
  const mapCache = new Map();
  function makeMap(w, h, radius, border, mapBlur) {
    const key = w + "x" + h + "/" + radius + "/" + border + "/" + mapBlur;
    const hit = mapCache.get(key);
    if (hit) { mapCache.delete(key); mapCache.set(key, hit); return hit; }
    const url = drawMap(w, h, radius, border, mapBlur);
    mapCache.set(key, url);
    if (mapCache.size > 64) mapCache.delete(mapCache.keys().next().value);
    return url;
  }
  function drawMap(w, h, radius, border, mapBlur) {
    // FOLI: the map is a smooth ramp plus a blurred rounded rect, so it is drawn small (longest side 192 px) and the
    // feImage stretches it back (preserveAspectRatio="none") — it looks the same, and toDataURL() costs a fraction.
    // A CPU-backed canvas (willReadFrequently) also skips the GPU readback that stalled for 20+ ms on big panels.
    const k = Math.min(1, 192 / Math.max(w, h));
    const cw = Math.max(2, Math.round(w * k)), ch = Math.max(2, Math.round(h * k));
    const canvas = document.createElement("canvas");
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.scale(cw / w, ch / h);

    const gx = ctx.createLinearGradient(0, 0, w, 0);
    gx.addColorStop(0, "rgb(0,0,0)");
    gx.addColorStop(1, "rgb(255,0,0)");
    ctx.fillStyle = gx;
    ctx.fillRect(0, 0, w, h);

    const gy = ctx.createLinearGradient(0, 0, 0, h);
    gy.addColorStop(0, "rgb(0,0,0)");
    gy.addColorStop(1, "rgb(0,0,255)");
    ctx.globalCompositeOperation = "difference";
    ctx.fillStyle = gy;
    ctx.fillRect(0, 0, w, h);

    ctx.globalCompositeOperation = "source-over";
    const inset = border * Math.min(w, h);
    ctx.filter = "blur(" + Math.max(0.5, mapBlur * k) + "px)";  // the filter works in canvas pixels, not the scaled space
    ctx.fillStyle = "rgba(128,128,128,0.93)";
    ctx.beginPath();
    ctx.roundRect(inset, inset, w - inset * 2, h - inset * 2,
                  Math.max(radius - inset, 2));
    ctx.fill();
    ctx.filter = "none";
    return canvas.toDataURL();
  }

  // Three displacement passes at staggered scales (R strongest), channels
  // isolated with feColorMatrix and recombined with screen blends — the
  // faint prism fringe at the rim.
  function buildFilter(id, scales) {
    const filter = document.createElementNS(SVG_NS, "filter");
    filter.setAttribute("id", id);
    filter.setAttribute("x", "0");
    filter.setAttribute("y", "0");
    filter.setAttribute("width", "100%");
    filter.setAttribute("height", "100%");
    // Load-bearing: filters default to linearRGB, which re-maps the map's
    // neutral gray 128 to ~0.216 and injects a constant phantom displacement.
    filter.setAttribute("color-interpolation-filters", "sRGB");

    const feImage = document.createElementNS(SVG_NS, "feImage");
    // FOLI: a 1px placeholder until the map is drawn (an empty href shows up as a nameless resource entry)
    feImage.setAttribute("href", "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==");
    feImage.setAttribute("x", "0");
    feImage.setAttribute("y", "0");
    feImage.setAttribute("result", "map");
    feImage.setAttribute("preserveAspectRatio", "none");
    filter.appendChild(feImage);

    const keep = [
      "1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0",
      "0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0",
      "0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0",
    ];
    const channels = [];
    for (let i = 0; i < 3; i++) {
      const disp = document.createElementNS(SVG_NS, "feDisplacementMap");
      disp.setAttribute("in", "SourceGraphic");
      disp.setAttribute("in2", "map");
      disp.setAttribute("scale", scales[i]);
      disp.setAttribute("xChannelSelector", "R");
      disp.setAttribute("yChannelSelector", "B");
      disp.setAttribute("result", "d" + i);
      filter.appendChild(disp);

      const cm = document.createElementNS(SVG_NS, "feColorMatrix");
      cm.setAttribute("in", "d" + i);
      cm.setAttribute("type", "matrix");
      cm.setAttribute("values", keep[i]);
      cm.setAttribute("result", "c" + i);
      filter.appendChild(cm);
      channels.push("c" + i);
    }

    const blend1 = document.createElementNS(SVG_NS, "feBlend");
    blend1.setAttribute("in", channels[0]);
    blend1.setAttribute("in2", channels[1]);
    blend1.setAttribute("mode", "screen");
    blend1.setAttribute("result", "c01");
    filter.appendChild(blend1);

    const blend2 = document.createElementNS(SVG_NS, "feBlend");
    blend2.setAttribute("in", "c01");
    blend2.setAttribute("in2", channels[2]);
    blend2.setAttribute("mode", "screen");
    filter.appendChild(blend2);

    ensureDefs().appendChild(filter);
    return { filter, feImage };
  }

  function radiusOf(raw, w, h) {
    const v = parseFloat(raw) || 0;
    return String(raw).trim().endsWith("%") ? (v / 100) * Math.min(w, h) : v;
  }

  /**
   * Apply liquid glass to an element.
   *
   * @param {Element} el
   * @param {Object} [opts]
   * @param {number} [opts.scale=-112]     Displacement strength (negative = magnifying bulge).
   * @param {number} [opts.chroma=6]       Per-channel scale stagger; 0 disables the prism fringe.
   * @param {number} [opts.border=0.07]    Neutral inset as a fraction of the smaller side.
   * @param {number} [opts.mapBlur=12]     Edge-curvature softness (px) of the map's gray inset.
   * @param {number} [opts.blur=3]         Backdrop blur (px) behind the glass interior.
   * @param {number} [opts.saturate=1.5]   Backdrop saturation boost.
   * @param {number} [opts.radius]         Corner radius override (px); default reads border-radius.
   * @param {number} [opts.fallbackBlur=16] Frosted blur (px) where refraction is unsupported.
   * @returns {{supported: boolean, refresh: Function, destroy: Function}}
   */
  function liquidGlass(el, opts) {
    const o = Object.assign(
      { scale: -112, chroma: 6, border: 0.07, mapBlur: 12,
        blur: 3, saturate: 1.5, radius: null, fallbackBlur: 16 },
      opts
    );

    if (!supported) {
      const frosted = "blur(" + o.fallbackBlur + "px) saturate(" + o.saturate + ")";
      el.style.backdropFilter = frosted;
      el.style.webkitBackdropFilter = frosted;
      el.classList.add("lg-fallback");
      return { supported: false, refresh: function () {}, destroy: function () {
        el.style.backdropFilter = "";
        el.style.webkitBackdropFilter = "";
        el.classList.remove("lg-fallback");
      } };
    }

    const id = "lg-filter-" + (++uid);
    const scales = [o.scale, o.scale + o.chroma, o.scale + 2 * o.chroma];
    const parts = buildFilter(id, scales);

    // FOLI: never force a layout. Until the map exists the element gets a plain frosted backdrop; the size comes from
    // the ResizeObserver (measured during the browser's own layout), and the refraction switches on in that same frame.
    // Before, every glass element read offsetWidth and getComputedStyle when it was created and again 120 ms later —
    // on a page that was still loading, each read was a full layout (17–47 ms apiece).
    // opts.filterOnly: the caller bakes blur/saturate into the filter, so backdrop-filter is just url(#id).
    const final = o.filterOnly ? "url(#" + id + ")" : "url(#" + id + ") blur(" + o.blur + "px) saturate(" + o.saturate + ")";
    el.style.backdropFilter = "blur(" + o.blur + "px) saturate(" + o.saturate + ")";
    let w0 = 0, h0 = 0, raw = null, ready = false, timer = null;
    function setMap(w, h) {
      w = Math.round(w); h = Math.round(h);
      if (!w || !h || (w === w0 && h === h0)) return;
      w0 = w; h0 = h;
      if (o.radius == null && raw == null) raw = getComputedStyle(el).borderTopLeftRadius || "0px";
      const radius = o.radius != null ? o.radius : radiusOf(raw, w, h);
      parts.feImage.setAttribute("href", makeMap(w, h, radius, o.border, o.mapBlur));
      parts.feImage.setAttribute("width", w);
      parts.feImage.setAttribute("height", h);
      if (!ready) { ready = true; el.style.backdropFilter = final; }
    }
    function refresh() { raw = null; w0 = h0 = 0; setMap(el.offsetWidth, el.offsetHeight); }  // asked for explicitly: measure now

    // While the page is swapping layouts in a View Transition (<html data-vt>), drawing the map stalls; wait it out.
    function later(w, h) {
      if (document.documentElement.dataset.vt) { timer = setTimeout(() => later(w, h), 160); return; }
      setMap(w, h);
    }
    const ro = new ResizeObserver(function (entries) {
      const e = entries[entries.length - 1], b = e.borderBoxSize && e.borderBoxSize[0];
      const w = b ? b.inlineSize : e.target.offsetWidth, h = b ? b.blockSize : e.target.offsetHeight;
      if (!ready && !document.documentElement.dataset.vt) { setMap(w, h); return; }  // first size: right away
      clearTimeout(timer);
      timer = setTimeout(() => later(w, h), 120);  // resizing: once it settles
    });
    ro.observe(el);

    return {
      supported: true,
      id: id,
      refresh: refresh,
      destroy: function () {
        ro.disconnect();
        clearTimeout(timer);
        parts.filter.remove();
        el.style.backdropFilter = "";
      },
    };
  }

  global.liquidGlass = liquidGlass;
})(window);
