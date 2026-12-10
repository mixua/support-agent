(() => {
const CSS = `
html{zoom:1.3333;height:100%!important}
dialog{max-height:calc(100vh - 150px)!important;margin-top:24px!important;margin-bottom:auto!important}
#kb-body{max-height:calc(100vh - 330px)!important}
#__ov{position:fixed!important;inset:0!important;width:100%!important;height:100%!important;margin:0!important;padding:0!important;border:0!important;background:transparent!important;overflow:visible!important;pointer-events:none!important;color:#fff}
#__ov *{pointer-events:none!important;box-sizing:border-box}
#__cap,#__role{display:none!important}
#__cap{position:absolute;left:0;right:0;bottom:0;height:90px;background:#0f172a;color:#fff;display:flex;align-items:center;justify-content:center;text-align:center;padding:0 48px;font:500 22px/1.3 -apple-system,BlinkMacSystemFont,"Segoe UI",Inter,Helvetica,Arial,sans-serif}
#__hl{position:absolute;display:none;border:3px solid #f59e0b;border-radius:10px;box-shadow:0 0 0 4px rgba(245,158,11,.25),0 0 18px rgba(245,158,11,.55)}
#__cur{position:absolute;left:0;top:0;width:26px;height:26px;filter:drop-shadow(1px 2px 2px rgba(0,0,0,.45))}
.__rip{position:absolute;width:14px;height:14px;margin:-7px 0 0 -7px;border-radius:50%;border:3px solid #2563eb;animation:__rip .6s ease-out forwards}
@keyframes __rip{from{transform:scale(.5);opacity:.9}to{transform:scale(4);opacity:0}}
#__role{position:absolute;left:50%;bottom:120px;transform:translateX(-50%);display:none;background:#1d4ed8;color:#fff;font:600 24px/1 -apple-system,BlinkMacSystemFont,"Segoe UI",Inter,Helvetica,Arial,sans-serif;padding:14px 26px;border-radius:999px;box-shadow:0 6px 22px rgba(0,0,0,.35)}
#__tip{position:absolute;display:none;max-width:460px;background:#111827;color:#fff;font:13px/1.4 ui-monospace,Menlo,monospace;padding:8px 11px;border-radius:6px;box-shadow:0 4px 14px rgba(0,0,0,.35);border:1px solid #f59e0b}`;
let k = 1, target = null;
function setup() {
  if (document.getElementById('__ov')) return;
  const st = document.createElement('style'); st.textContent = CSS; document.head.append(st);
  const ov = document.createElement('div'); ov.id = '__ov'; ov.setAttribute('popover', 'manual');
  ov.innerHTML = '<div id="__hl"></div><div id="__tip"></div><div id="__role"></div><svg id="__cur" viewBox="0 0 24 24"><path d="M3 2 L3 19 L8 14.5 L11.5 22 L14.5 20.6 L11 13.3 L18 13 Z" fill="#fff" stroke="#111" stroke-width="1.6" stroke-linejoin="round"/></svg><div id="__cap"></div>';
  document.body.append(ov); ov.showPopover();
  const hl = ov.querySelector('#__hl'), cur = ov.querySelector('#__cur'), tip = ov.querySelector('#__tip');
  const calc = () => { k = document.documentElement.getBoundingClientRect().width / document.documentElement.offsetWidth || 1; };
  calc(); window.addEventListener('resize', calc);
  const place = (x, y) => { cur.style.transform = `translate(${x / k}px,${y / k}px)`; };
  place(960, 560);
  document.addEventListener('mousemove', e => place(e.clientX, e.clientY), true);
  document.addEventListener('mousedown', e => { const r = document.createElement('div'); r.className = '__rip'; r.style.left = e.clientX / k + 'px'; r.style.top = e.clientY / k + 'px'; ov.append(r); setTimeout(() => r.remove(), 700); }, true);
  (function loop() {
    if (target && target.isConnected) {
      const r = target.getBoundingClientRect(), p = 5 / k;
      hl.style.display = 'block';
      hl.style.left = r.left / k - p + 'px'; hl.style.top = r.top / k - p + 'px';
      hl.style.width = r.width / k + 2 * p + 'px'; hl.style.height = r.height / k + 2 * p + 'px';
    } else hl.style.display = 'none';
    requestAnimationFrame(loop);
  })();
  const scroller = el => { for (let p = el.parentElement; p; p = p.parentElement) { const s = getComputedStyle(p); if (/(auto|scroll)/.test(s.overflowY) && p.scrollHeight > p.clientHeight + 2) return p; } return null; };
  window.__ov = {
    k: () => k,
    caption(t) { ov.querySelector('#__cap').textContent = t; this.bump(); },
    role(t, ms = 1600) { const r = ov.querySelector('#__role'); r.textContent = t; r.style.display = 'block'; clearTimeout(this._rt); this._rt = setTimeout(() => { r.style.display = 'none'; }, ms); },
    bump() { ov.hidePopover(); ov.showPopover(); },
    hl(el) { target = el; },
    tip(el, text) { if (!el) { tip.style.display = 'none'; return; } const r = el.getBoundingClientRect(); tip.textContent = text; tip.style.display = 'block'; tip.style.left = Math.max(10, r.left / k - 20) + 'px'; tip.style.top = r.bottom / k + 10 + 'px'; },
    scroll(el, minMs = 600) {
      return new Promise(res => {
        const sc = scroller(el); if (!sc) return res(0);
        const r = el.getBoundingClientRect(), s = sc.getBoundingClientRect(), m = 16;
        if (r.top >= s.top + m / 2 * k && r.bottom <= s.bottom - m / 2 * k) return res(0);
        const max = sc.scrollHeight - sc.clientHeight, from = sc.scrollTop;
        const to = Math.max(0, Math.min(max, from + (r.top - s.top) / k - m));
        const d = to - from; if (Math.abs(d) < 2) return res(0);
        const dur = Math.min(1500, Math.max(minMs, Math.abs(d) * 1.3)), t0 = performance.now();
        (function f(now) { const t = Math.min(1, (now - t0) / dur), e = t < .5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; sc.scrollTop = from + d * e; t < 1 ? requestAnimationFrame(f) : res(dur); })(t0);
      });
    },
  };
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setup); else setup();
})();
