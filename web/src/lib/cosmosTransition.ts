// 60fps Cosmic Explosion Transweb Navigation using the Web Animations API (element.animate())
// and Same-Document View Transitions (document.startViewTransition).
//
// Performance & accessibility guarantees (modern-web-guidance: motion + same-document-transitions):
//   • Compositor-only properties (transform, opacity, clip-path) — locked 60fps, zero layout thrash.
//   • Single smooth golden expansion (no rapid light-to-dark flashing, WCAG 2.3.1 compliant).
//   • Strictly respects prefers-reduced-motion: skips spatial explosion and navigates directly.
//   • Mandatory Accessibility Routing: programmatically moves focus to the newly revealed 3D Cosmos
//     stage container (#cosmos-stage, tabindex="-1") once navigation completes.
import { reducedMotion } from "./motion";
import { navigate, type Route } from "./router";

// The 9 Sacred Text constellation colors + luminous gilt
const COSMOS_PALETTE = [
  "#e3c584", "#c9a45c", "#c8693f", "#61a072", "#d4a54b",
  "#e38d34", "#4fa59b", "#9183d0", "#c5cdd8", "#c4534a", "#5b82b8",
];

let preloaded = false;
let transitionRunning = false;

/** Eagerly preload the lazy 3D Cosmos chunk on hover/focus so clicking bursts with zero stall. */
export function preloadCosmos(): void {
  if (preloaded) return;
  preloaded = true;
  void import("../views/Observatory").catch(() => {
    preloaded = false;
  });
}

function focusCosmosStage(): void {
  // Wait a frame for React + Suspense to commit the Observatory container, then route focus.
  let tries = 0;
  const attempt = () => {
    const el = document.getElementById("cosmos-stage");
    if (el) {
      el.focus({ preventScroll: true });
      return;
    }
    if (tries++ < 20) requestAnimationFrame(attempt);
  };
  requestAnimationFrame(attempt);
}

function commitNavigation(route: Route): void {
  const doc = document as Document & {
    startViewTransition?: (cb: () => void) => { finished: Promise<void> };
  };
  if (typeof doc.startViewTransition === "function") {
    const vt = doc.startViewTransition(() => navigate(route));
    vt.finished.finally(focusCosmosStage);
  } else {
    navigate(route);
    focusCosmosStage();
  }
}

/**
 * Trigger a 60fps Web Animations API cosmic explosion radiating from `originEl`,
 * seamlessly transitioning into the 3D Cosmos (`/cosmos`).
 */
export function explodeIntoCosmos(originEl: HTMLElement | null, route: Route = { view: "observatory" }): void {
  if (transitionRunning) return;
  preloadCosmos();

  // Respect reduced motion: skip spatial explosion, perform direct accessible transition.
  if (reducedMotion() || typeof Element === "undefined" || typeof Element.prototype.animate !== "function") {
    commitNavigation(route);
    return;
  }

  transitionRunning = true;

  const rect = originEl?.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const cx = rect ? rect.left + rect.width / 2 : vw / 2;
  const cy = rect ? rect.top + rect.height / 2 : vh / 2;
  const maxRadius = Math.hypot(Math.max(cx, vw - cx), Math.max(cy, vh - cy)) + 64;

  // Portal container — fixed above everything, pointer-events: none, compositor-isolated
  const portal = document.createElement("div");
  portal.className = "cosmos-portal";
  portal.setAttribute("aria-hidden", "true");
  portal.style.cssText =
    "position:fixed;inset:0;z-index:9999;pointer-events:none;overflow:hidden;contain:strict;";

  // 1. Expanding obsidian cosmic iris (clip-path circle from button center)
  const voidIris = document.createElement("div");
  voidIris.style.cssText =
    "position:absolute;inset:0;background:radial-gradient(circle at " +
    `${cx}px ${cy}px, rgba(28,22,12,0.96) 0%, #090807 42%, #090807 100%);will-change:clip-path,opacity;`;
  portal.appendChild(voidIris);

  // 2. Soft golden Bindu core expansion (smooth continuous bloom, no flashing)
  const core = document.createElement("div");
  core.style.cssText =
    `position:absolute;left:${cx}px;top:${cy}px;width:96px;height:96px;margin:-48px 0 0 -48px;` +
    "border-radius:50%;background:radial-gradient(circle, rgba(243,223,168,0.92) 0%, rgba(201,164,92,0.45) 45%, rgba(201,164,92,0) 74%);" +
    "will-change:transform,opacity;";
  portal.appendChild(core);

  // 3. Concentric gilt armillary shockwave rings
  const ringAnims: Animation[] = [];
  for (let r = 0; r < 3; r++) {
    const ring = document.createElement("div");
    const size = 110 + r * 36;
    ring.style.cssText =
      `position:absolute;left:${cx}px;top:${cy}px;width:${size}px;height:${size}px;` +
      `margin:${-size / 2}px 0 0 ${-size / 2}px;border-radius:50%;` +
      `border:${r === 0 ? 1.5 : 1}px ${r === 1 ? "dashed" : "solid"} rgba(227,197,132,${0.85 - r * 0.2});` +
      "will-change:transform,opacity;";
    portal.appendChild(ring);
    ringAnims.push(
      ring.animate(
        [
          { transform: `scale(0.18) rotate(${r * 35}deg)`, opacity: 0.9 },
          { transform: `scale(${5.4 + r * 2.2}) rotate(${r * 35 + (r % 2 ? -90 : 90)}deg)`, opacity: 0 },
        ],
        {
          duration: 640 + r * 90,
          delay: r * 42,
          easing: "cubic-bezier(0.16, 1, 0.3, 1)",
          fill: "forwards",
        },
      ),
    );
  }

  // 4. 44 GPU-composited radial constellation stars & streaks bursting outward
  const particleAnims: Animation[] = [];
  const COUNT = 44;
  for (let i = 0; i < COUNT; i++) {
    const angle = (i / COUNT) * Math.PI * 2 + ((i * 1.6180339) % 0.24);
    const dist = maxRadius * (0.38 + ((i * 37) % 62) / 100);
    const dx = Math.cos(angle) * dist;
    const dy = Math.sin(angle) * dist;
    const deg = (angle * 180) / Math.PI;
    const isStreak = i % 3 !== 0;
    const color = COSMOS_PALETTE[i % COSMOS_PALETTE.length];
    const p = document.createElement("span");
    const w = isStreak ? 20 + (i % 5) * 8 : 4 + (i % 4) * 1.5;
    const h = isStreak ? 1.6 : w;
    p.style.cssText =
      `position:absolute;left:${cx}px;top:${cy}px;width:${w}px;height:${h}px;` +
      `margin:${-h / 2}px 0 0 ${-w / 2}px;border-radius:999px;background:${color};` +
      `box-shadow:0 0 8px ${color};will-change:transform,opacity;`;
    portal.appendChild(p);
    particleAnims.push(
      p.animate(
        [
          { transform: `translate3d(0, 0, 0) rotate(${deg}deg) scale(0.25)`, opacity: 0 },
          { transform: `translate3d(${(dx * 0.22).toFixed(1)}px, ${(dy * 0.22).toFixed(1)}px, 0) rotate(${deg}deg) scale(1.2)`, opacity: 1, offset: 0.22 },
          { transform: `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) rotate(${deg}deg) scale(0.45)`, opacity: 0 },
        ],
        {
          duration: 520 + (i % 7) * 45,
          delay: (i % 6) * 18,
          easing: "cubic-bezier(0.12, 0.88, 0.24, 1)",
          fill: "forwards",
        },
      ),
    );
  }

  document.body.appendChild(portal);

  // Animate the obsidian iris expansion
  const irisAnim = voidIris.animate(
    [
      { clipPath: `circle(0px at ${cx}px ${cy}px)`, opacity: 0.25 },
      { clipPath: `circle(${maxRadius.toFixed(0)}px at ${cx}px ${cy}px)`, opacity: 1 },
    ],
    {
      duration: 420,
      easing: "cubic-bezier(0.22, 1, 0.36, 1)",
      fill: "forwards",
    },
  );

  // Animate the Bindu golden bloom
  const coreAnim = core.animate(
    [
      { transform: "scale(0.2)", opacity: 0.95 },
      { transform: "scale(4.6)", opacity: 0.55, offset: 0.42 },
      { transform: "scale(10.5)", opacity: 0 },
    ],
    {
      duration: 580,
      easing: "cubic-bezier(0.16, 1, 0.3, 1)",
      fill: "forwards",
    },
  );

  // Warp current <main> gently toward the viewer (compositor-only)
  const mainEl = document.querySelector("main");
  const mainAnim = mainEl?.animate(
    [
      { transform: "scale(1)", opacity: 1 },
      { transform: "scale(1.1)", opacity: 0 },
    ],
    {
      duration: 360,
      easing: "cubic-bezier(0.22, 1, 0.36, 1)",
      fill: "forwards",
    },
  );

  // At apex (~350ms), commit the SPA navigation into the 3D Cosmos, then dissolve the portal veil
  window.setTimeout(() => {
    mainAnim?.cancel();
    commitNavigation(route);

    // Wait a beat for the Observatory canvas shell to paint on obsidian, then dissolve the veil
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const fadeOut = portal.animate(
          [{ opacity: 1 }, { opacity: 0 }],
          {
            duration: 360,
            delay: 60,
            easing: "cubic-bezier(0.2, 0.7, 0.2, 1)",
            fill: "forwards",
          },
        );
        const all = [irisAnim, coreAnim, fadeOut, ...ringAnims, ...particleAnims];
        Promise.race([
          Promise.allSettled(all.map((a) => a.finished)),
          new Promise<void>((resolve) => window.setTimeout(resolve, 1400)),
        ]).finally(() => {
          portal.remove();
          transitionRunning = false;
        });
      });
    });
  }, 350);
}
