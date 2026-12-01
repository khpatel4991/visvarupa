// Interest-triggered hint popovers (interestfor + popover="hint") following modern-web-guidance:
//   1. Wire accessible ARIA upfront (before polyfill load) so browse-mode screen readers see role="tooltip"
//      and aria-describedby on action/navigation triggers (never aria-expanded on action buttons/links).
//   2. Conditionally load @oddbird/popover-polyfill and interestfor ONLY when native support is missing.
//   3. Handle popover="hint" fallback on browsers where native popover exists without "hint" support.

let polyfillsStarted = false;
let listenersAttached = false;
const ownedExpanded = new WeakSet<Element>();

const norm = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();

function accessibleName(el: Element): string {
  const labelledBy = el.getAttribute("aria-labelledby");
  if (labelledBy) {
    const parts = labelledBy
      .split(/\s+/)
      .map((id) => norm(document.getElementById(id)?.textContent))
      .filter(Boolean);
    if (parts.length) return parts.join(" ");
  }
  const ariaLabel = norm(el.getAttribute("aria-label"));
  if (ariaLabel) return ariaLabel;
  const clone = el.cloneNode(true) as Element;
  clone.querySelectorAll("[aria-hidden='true']").forEach((n) => n.remove());
  const text = norm(clone.textContent);
  if (text) return text;
  const imgAlt = norm(el.querySelector("img[alt]")?.getAttribute("alt"));
  if (imgAlt) return imgAlt;
  return norm(el.getAttribute("title"));
}

function isPopoverOpen(el: Element): boolean {
  try {
    return el.matches(":popover-open") || el.classList.contains(":popover-open");
  } catch {
    return el.classList.contains(":popover-open");
  }
}

/** Wire ARIA semantics for all [interestfor] triggers pointing to [popover="hint"] elements in `root`. */
export function wireInterestHints(root: ParentNode = document): void {
  if (typeof document === "undefined") return;

  const triggers = root.querySelectorAll("[interestfor]");
  for (const trigger of triggers) {
    const targetId = trigger.getAttribute("interestfor");
    if (!targetId) continue;
    const hint = document.getElementById(targetId);
    if (!hint || hint.getAttribute("popover") !== "hint") continue;

    const hintText = norm(hint.textContent);
    const triggerName = accessibleName(trigger);
    if (hintText && triggerName && hintText.toLowerCase() === triggerName.toLowerCase()) {
      continue; // Hint repeats trigger's accessible name — add nothing.
    }

    if (!hint.hasAttribute("role")) {
      hint.setAttribute("role", "tooltip");
    }

    if (!triggerName) {
      if (!trigger.hasAttribute("aria-labelledby")) {
        trigger.setAttribute("aria-labelledby", targetId);
      }
      continue;
    }

    const opensOnActivation =
      trigger.getAttribute("popovertarget") === targetId ||
      trigger.getAttribute("commandfor") === targetId;

    if (opensOnActivation) {
      if (!trigger.hasAttribute("aria-expanded")) {
        trigger.setAttribute("aria-expanded", String(isPopoverOpen(hint)));
        ownedExpanded.add(trigger);
      }
    } else if (!trigger.hasAttribute("aria-describedby")) {
      trigger.setAttribute("aria-describedby", targetId);
    }
  }

  attachGlobalHintListeners();
  ensureHintPolyfills();
}

function attachGlobalHintListeners(): void {
  if (listenersAttached || typeof document === "undefined") return;
  listenersAttached = true;

  // `toggle` does not bubble — use capture phase to sync aria-expanded for owned toggletip triggers.
  document.addEventListener(
    "toggle",
    (event) => {
      const target = event.target as HTMLElement | null;
      if (!target?.id || target.getAttribute("popover") !== "hint") return;
      const open = (event as ToggleEvent).newState === "open";
      document.querySelectorAll(`[interestfor="${CSS.escape(target.id)}"]`).forEach((trigger) => {
        if (ownedExpanded.has(trigger)) {
          trigger.setAttribute("aria-expanded", String(open));
        }
      });
    },
    true,
  );

  // Fallback for browsers with native popover that do not yet recognize popover="hint" (defaults to "manual").
  if (Object.hasOwn(HTMLElement.prototype, "popover")) {
    const probe = document.createElement("div");
    probe.setAttribute("popover", "hint");
    if ((probe as HTMLElement).popover !== "hint") {
      document.addEventListener(
        "beforetoggle",
        (event) => {
          const target = event.target as HTMLElement | null;
          if (!target?.id) return;
          const toggletip =
            target.getAttribute("popover") === "hint" &&
            document.querySelector(`[popovertarget="${CSS.escape(target.id)}"]`);
          if ((event as ToggleEvent).newState === "open" && toggletip) {
            target.setAttribute("popover", "auto");
          }
        },
        true,
      );
    }
  }
}

function ensureHintPolyfills(): void {
  if (polyfillsStarted || typeof window === "undefined") return;
  polyfillsStarted = true;

  // MANDATORY: Feature-detect native popover before loading @oddbird/popover-polyfill.
  if (!Object.hasOwn(HTMLElement.prototype, "popover")) {
    void import("@oddbird/popover-polyfill");
  }

  // MANDATORY: Feature-detect interestForElement on HTMLButtonElement.prototype before loading interestfor.
  if (!("interestForElement" in HTMLButtonElement.prototype)) {
    void import("interestfor");
  }
}
