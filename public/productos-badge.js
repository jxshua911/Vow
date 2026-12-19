(function () {
  if (window.parent === window || window.__PRODUCTOS_PREVIEW_ACTIVITY__) return;
  window.__PRODUCTOS_PREVIEW_ACTIVITY__ = true;
  var positions = new WeakMap();
  positions.set(document, window.scrollY);
  var lastAction = "";
  var lastSent = 0;
  function send(action) {
    var now = Date.now();
    if (action === lastAction && now - lastSent < 150) return;
    lastAction = action;
    lastSent = now;
    window.parent.postMessage({ type: "productos-preview-activity", action: action }, "*");
  }
  // Capture also covers nested scroll containers, touch, and keyboard scrolling.
  document.addEventListener("scroll", function (event) {
    var target = event.target;
    if (!target || typeof target !== "object") return;
    var y = target === document ? window.scrollY : target.scrollTop;
    if (typeof y !== "number") return;
    var previous = positions.has(target) ? positions.get(target) : 0;
    if (Math.abs(y - previous) < 12) return;
    positions.set(target, y);
    send(y > previous ? "hide" : "reveal");
  }, { capture: true, passive: true });
  document.addEventListener("pointermove", function (event) {
    if (event.pointerType !== "touch") send(event.clientY <= 12 ? "reveal" : "content");
  }, { passive: true });
})();
(function() {
  // Double-load guard. Deliberately NOT "is an element with our id present":
  // agent-authored badges claim that same id, which made the platform badge
  // silently give up — leaving the project with a one-off badge, or none.
  // Ownership is tracked on window instead.
  if (window.__productosBadgeLoaded) return;
  window.__productosBadgeLoaded = true;

  // Check if dismissed
  try {
    if (localStorage.getItem('productos-badge-dismissed') === 'true') return;
  } catch(e) {}

  // Check if parent requested badge hidden via URL param
  try {
    var params = new URLSearchParams(window.location.search);
    if (params.get('productos_hide_badge') === '1') return;
  } catch(e) {}

  // Wait for body
  function inject() {
    if (!document.body) {
      setTimeout(inject, 50);
      return;
    }

    // Replace any foreign badge sitting in our slot so every project shows the
    // SAME default badge rather than a hand-rolled variant.
    var prior = document.getElementById('productos-badge');
    if (prior) {
      if (prior.getAttribute('data-productos-badge') === 'platform') return;
      prior.parentNode && prior.parentNode.removeChild(prior);
    }

    var badge = document.createElement('div');
    badge.id = 'productos-badge';
    badge.setAttribute('data-productos-badge', 'platform');
    badge.innerHTML = `
      <style>
        @keyframes productos-badge-fade-in {
          from { opacity: 0; transform: translateY(10px); }
          to { opacity: 1; transform: translateY(0); }
        }
        #productos-badge {
          position: fixed;
          bottom: 16px;
          right: 16px;
          z-index: 2147483640;
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
          animation: productos-badge-fade-in 0.3s ease;
        }
        #productos-badge a {
          display: flex;
          align-items: center;
          gap: 8px;
          padding: 8px 12px;
          background: linear-gradient(135deg, #18181b 0%, #27272a 100%);
          border: 1px solid rgba(255,255,255,0.1);
          border-radius: 8px;
          color: #fafafa;
          font-size: 13px;
          font-weight: 500;
          text-decoration: none;
          box-shadow: 0 4px 12px rgba(0,0,0,0.15), 0 0 0 1px rgba(255,255,255,0.05);
          transition: all 0.2s ease;
        }
        #productos-badge a:hover {
          transform: translateY(-1px);
          box-shadow: 0 6px 16px rgba(0,0,0,0.2);
        }
        #productos-badge .prefix {
          color: #a1a1aa;
        }
        #productos-badge .brand {
          display: flex;
          align-items: center;
          gap: 4px;
          color: #fafafa;
        }
        #productos-badge .close {
          position: absolute;
          top: -6px;
          right: -6px;
          width: 18px;
          height: 18px;
          padding: 0;
          background: #3f3f46;
          border: 1px solid rgba(255,255,255,0.1);
          border-radius: 50%;
          color: #a1a1aa;
          font-size: 12px;
          cursor: pointer;
          display: flex;
          align-items: center;
          justify-content: center;
        }
        #productos-badge .close:hover {
          background: #52525b;
          color: #fafafa;
        }
        #productos-badge {
          transition: opacity 0.15s ease, visibility 0.15s ease;
        }
        /* Yielding keeps the badge's box (so it can be re-measured) but takes
           it out of sight, hit-testing and the tab order. */
        #productos-badge[data-productos-badge-yield="true"] {
          opacity: 0;
          visibility: hidden;
          pointer-events: none;
        }
      </style>
      <a href="https://productos.dev?ref=badge" target="_blank" rel="noopener noreferrer">
        <span class="prefix">Built with</span>
        <span class="brand">
          <svg width="14" height="14" viewBox="0 0 36 36" fill="none">
            <path d="M4 32 L18 4 L32 32 Z" fill="#E5E5E5"/>
            <path d="M18 4 L4 32 L18 32 Z" fill="#B3B3B3"/>
            <path d="M18 4 L18 32 L32 4 Z" fill="#808080"/>
          </svg>
          ProductOS
        </span>
      </a>
      <button class="close" onclick="this.parentElement.remove();try{localStorage.setItem('productos-badge-dismissed','true');}catch(e){}" aria-label="Close">&times;</button>
    `;
    document.body.appendChild(badge);
    watchForCoveredControls(badge);
  }

  // The badge is fixed to the bottom-right corner above everything the app
  // draws. Generated apps put their own controls there too — e.g. a narrow
  // drawer whose full-width footer button ("Edit details") ran underneath the
  // badge, so the badge covered part of it (UX-3, 2026-12-16). The app's layout
  // can't be known in advance, so the badge steps aside instead: while it would
  // sit over an interactive control or an open dialog/drawer it hides, and it
  // returns when that area is clear. Feature-detected throughout, so a browser
  // missing any of these APIs simply keeps the old always-visible badge.
  var YIELD_ATTR = 'data-productos-badge-yield';
  var CONTROL_SELECTOR = 'a[href],button,input,select,textarea,summary,label,' +
    '[role="button"],[role="link"],[role="menuitem"],[role="tab"],[role="checkbox"],' +
    '[role="switch"],[role="option"],[contenteditable="true"],[tabindex]:not([tabindex="-1"])';
  var OVERLAY_SELECTOR = '[role="dialog"],[role="alertdialog"],[aria-modal="true"],dialog[open]';

  function coversAppContent(badge) {
    if (typeof document.elementsFromPoint !== 'function') return false;
    if (!badge.isConnected || typeof badge.getBoundingClientRect !== 'function') return false;
    var r = badge.getBoundingClientRect();
    if (!r || !r.width || !r.height) return false;
    var inset = 2;
    var points = [
      [r.left + inset, r.top + inset], [r.right - inset, r.top + inset],
      [r.left + inset, r.bottom - inset], [r.right - inset, r.bottom - inset],
      [(r.left + r.right) / 2, (r.top + r.bottom) / 2]
    ];
    for (var i = 0; i < points.length; i++) {
      var stack = document.elementsFromPoint(points[i][0], points[i][1]) || [];
      for (var j = 0; j < stack.length; j++) {
        var el = stack[j];
        if (!el || badge.contains(el)) continue;
        if (el === document.documentElement || el === document.body) continue;
        if (typeof el.closest !== 'function') continue;
        if (el.closest(CONTROL_SELECTOR) || el.closest(OVERLAY_SELECTOR)) return true;
      }
    }
    return false;
  }

  function watchForCoveredControls(badge) {
    var pending = false;
    function update() {
      pending = false;
      var covered = false;
      try { covered = coversAppContent(badge); } catch (e) {}
      var next = covered ? 'true' : 'false';
      if (badge.getAttribute(YIELD_ATTR) !== next) badge.setAttribute(YIELD_ATTR, next);
    }
    function schedule() {
      if (pending) return;
      pending = true;
      if (typeof window.requestAnimationFrame === 'function') window.requestAnimationFrame(update);
      else setTimeout(update, 16);
    }
    try {
      if (typeof window.addEventListener === 'function') {
        window.addEventListener('resize', schedule);
        // Capture: inner scroll containers don't bubble scroll to window.
        window.addEventListener('scroll', schedule, true);
      }
      if (typeof document.addEventListener === 'function') {
        // Drawers usually slide in: re-check once they've settled.
        document.addEventListener('transitionend', schedule, true);
        document.addEventListener('animationend', schedule, true);
      }
      if (typeof MutationObserver === 'function') {
        new MutationObserver(schedule).observe(document.body, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ['class', 'style', 'open', 'hidden', 'aria-hidden', 'data-state']
        });
      }
    } catch (e) {}
    schedule();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', inject);
  } else {
    inject();
  }
})();