/*
 * KambusA11y: screen reader support that works across every screen without
 * touching each modal's own open/close code.
 *
 *  - Marks modals and the menu drawer as dialogs, names them after their
 *    first heading, moves focus into them when they open and back to the
 *    button that opened them when they close.
 *  - Marks SOS / breakdown / detour banners as alerts so TalkBack reads them
 *    out the moment they appear.
 *  - Gives icon-only buttons (including ones created later by JS) a label
 *    taken from their title attribute.
 */
(function () {
    "use strict";

    const DIALOG_SELECTOR = [
        ".kambus-modal-backdrop",
        "#studentMenuDrawer",
        "#temporaryStopModal",
        "#permanentStopModal"
    ].join(",");

    const ALERT_IDS = ["studentSosAlertBanner", "studentDetourAlertBanner"];

    const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

    let idCounter = 0;

    function isShown(el) {
        if (!el || el.classList.contains("hidden")) return false;
        const style = window.getComputedStyle(el);
        return style.display !== "none" && style.visibility !== "hidden";
    }

    function labelIconButtons(root) {
        (root || document).querySelectorAll("button:not([aria-label])").forEach(btn => {
            if (btn.textContent.trim()) return;
            const name = btn.getAttribute("title");
            if (name) btn.setAttribute("aria-label", name);
        });
    }

    function prepareDialog(el) {
        if (el.dataset.a11yDialog) return;
        el.dataset.a11yDialog = "1";
        el.setAttribute("role", "dialog");
        el.setAttribute("aria-modal", "true");
        if (!el.hasAttribute("aria-labelledby") && !el.hasAttribute("aria-label")) {
            const heading = el.querySelector("h1, h2, h3, h4");
            if (heading) {
                if (!heading.id) heading.id = `kambus-dialog-title-${++idCounter}`;
                el.setAttribute("aria-labelledby", heading.id);
            }
        }
        el.__a11yWasShown = isShown(el);
    }

    function onDialogVisibility(el) {
        const shown = isShown(el);
        if (shown === el.__a11yWasShown) return;
        el.__a11yWasShown = shown;
        if (shown) {
            el.__a11yReturnFocus = document.activeElement;
            labelIconButtons(el);
            // Wait a frame so the modal's own open animation and content are in place.
            requestAnimationFrame(() => {
                const heading = el.querySelector("h1, h2, h3, h4");
                const target = heading || el.querySelector(FOCUSABLE);
                if (!target) return;
                if (target === heading && !heading.hasAttribute("tabindex")) heading.setAttribute("tabindex", "-1");
                try { target.focus({ preventScroll: true }); } catch (_) {}
            });
        } else {
            const back = el.__a11yReturnFocus;
            el.__a11yReturnFocus = null;
            if (back && document.contains(back) && typeof back.focus === "function") {
                try { back.focus({ preventScroll: true }); } catch (_) {}
            }
        }
    }

    function init() {
        // Headings get focus only so TalkBack starts reading there; don't draw a ring.
        const style = document.createElement("style");
        style.textContent = '[data-a11y-dialog] [tabindex="-1"]:focus { outline: none; box-shadow: none; }';
        document.head.appendChild(style);

        ALERT_IDS.forEach(id => {
            const el = document.getElementById(id);
            if (el) el.setAttribute("role", "alert");
        });

        // Watch only the dialogs' own class/style (not the whole page), because
        // the map rewrites marker styles many times a second.
        const visibilityObserver = new MutationObserver(mutations => {
            mutations.forEach(m => onDialogVisibility(m.target));
        });
        const watchDialog = el => {
            if (el.__a11yWatched) return;
            el.__a11yWatched = true;
            prepareDialog(el);
            visibilityObserver.observe(el, { attributes: true, attributeFilter: ["class", "style"] });
        };
        document.querySelectorAll(DIALOG_SELECTOR).forEach(watchDialog);
        labelIconButtons(document);

        // New content (JS-built lists, modals): label icon buttons, watch new dialogs.
        const contentObserver = new MutationObserver(mutations => {
            for (const m of mutations) {
                if (m.target.closest && m.target.closest("#map, .leaflet-container")) continue;
                m.addedNodes.forEach(node => {
                    if (node.nodeType !== 1) return;
                    if (node.matches(DIALOG_SELECTOR)) watchDialog(node);
                    node.querySelectorAll(DIALOG_SELECTOR).forEach(watchDialog);
                    if (node.matches("button")) labelIconButtons(node.parentNode);
                    else labelIconButtons(node);
                });
            }
        });
        contentObserver.observe(document.body, { subtree: true, childList: true });
    }

    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
    else init();

    window.KambusA11y = { labelIconButtons };
})();
