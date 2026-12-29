/**
 * On-page controls. Kept in `storage.sync`, apart from everything else, because the
 * content script reads it and must not have access to API keys in `storage.local`.
 */
export interface PageControls {
  button: boolean;
  selection: boolean;
  side: "left" | "right";
  /** Vertical position of the button, as a fraction of the window height. */
  top: number;
}

export const DEFAULT_CONTROLS: PageControls = {
  button: true,
  selection: true,
  side: "right",
  top: 0.78,
};
