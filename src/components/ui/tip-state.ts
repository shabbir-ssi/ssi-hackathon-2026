/**
 * Why a tooltip is open, as plain state, so the rules are testable without a browser. A mouse hover or a
 * keyboard focus shows it while it lasts; a click or tap pins it until a second click, Escape, a tap outside,
 * a scroll or leaving the trigger with the keyboard.
 */
export interface TipState {
  hover: boolean;
  focus: boolean;
  pinned: boolean;
}

export type TipEvent = "enter" | "leave" | "focus" | "blur" | "toggle" | "close";

export const TIP_CLOSED: TipState = { hover: false, focus: false, pinned: false };

export const tipOpen = (s: TipState): boolean => s.hover || s.focus || s.pinned;

export function tipReducer(state: TipState, event: TipEvent): TipState {
  switch (event) {
    case "enter":
      return { ...state, hover: true };
    case "leave":
      return { ...state, hover: false };
    case "focus":
      return { ...state, focus: true };
    case "toggle":
      return state.pinned ? TIP_CLOSED : { ...state, pinned: true };
    case "blur":
    case "close":
      return TIP_CLOSED;
  }
}
