export const runWindowMaximizedSubscription = async (
  onChange: (maximized: boolean) => void,
  isCancelled: () => boolean,
  subscribe: (listener: (maximized: boolean) => void) => Promise<() => void>,
): Promise<() => void> => {
  const stop = await subscribe((maximized) => {
    if (!isCancelled()) onChange(maximized);
  });
  if (isCancelled()) {
    stop();
  }
  return stop;
};