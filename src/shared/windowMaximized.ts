export const shouldApplyMaximized = (cancelled: boolean, value: boolean) =>
  !cancelled ? value : null;

export type MaximizedListener = (maximized: boolean) => void;