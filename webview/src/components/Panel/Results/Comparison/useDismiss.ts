import { RefObject, useEffect } from "react";

/** Closes a popup on Escape or a click outside `ref`, which holds the popup and its button */
export const useDismiss = (
  ref: RefObject<HTMLElement | null>,
  isOpen: boolean,
  close: () => void,
): void => {
  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const handle = (event: Event): void => {
      if (
        event instanceof KeyboardEvent
          ? event.key === "Escape"
          : !ref.current?.contains(event.target as Node)
      ) {
        close();
      }
    };
    document.addEventListener("keydown", handle);
    document.addEventListener("pointerdown", handle);
    return (): void => {
      document.removeEventListener("keydown", handle);
      document.removeEventListener("pointerdown", handle);
    };
  }, [ref, isOpen, close]);
};
