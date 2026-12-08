"use client";

import { useEffect, useRef, type RefObject } from "react";

/**
 * When an overlay is open, the Android / browser back button closes it instead of
 * leaving the page. Same pattern as the profile drawer: push a history entry on
 * open, listen for `popstate`, and pop that entry on close so the stack stays clean.
 *
 * Modern Web Guidance's native `<dialog closedby>` does this for real `<dialog>`
 * modals, but support is limited (no Safari yet). This app's overlays are not
 * native dialogs, so the history fallback stays the shared path.
 *
 * Set `skipPopRef.current = true` before a close that is itself a navigation, so
 * cleanup does not undo that navigation with `history.back()`.
 */
export function useCloseOnBackButton(
  open: boolean,
  close: () => void,
  skipPopRef?: RefObject<boolean>,
) {
  const pushedRef = useRef(false);
  const localSkip = useRef(false);
  const skip = skipPopRef ?? localSkip;

  useEffect(() => {
    if (!open) return;

    window.history.pushState({ closeOverlay: true }, "");
    pushedRef.current = true;

    function onPopState() {
      pushedRef.current = false;
      close();
    }

    window.addEventListener("popstate", onPopState);
    return () => {
      window.removeEventListener("popstate", onPopState);
      if (pushedRef.current) {
        pushedRef.current = false;
        if (skip.current) {
          skip.current = false;
        } else {
          window.history.back();
        }
      }
    };
    // close is stable enough for overlays; re-running on every render would push extra history entries.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
}
