import { Suspense, createElement, lazy, useRef, type ComponentProps, type ComponentType } from 'react';

export function lazyDialog<C extends ComponentType<any>>(
  load: () => Promise<{ default: C }>,
  useIsOpen: () => boolean,
): (props: ComponentProps<C>) => JSX.Element | null {
  const Inner = lazy(load);
  return function LazyDialog(props: ComponentProps<C>) {
    const open = useIsOpen();
    const everOpened = useRef(false);
    if (open) everOpened.current = true;
    if (!everOpened.current) return null;
    return createElement(Suspense, { fallback: null }, createElement(Inner as ComponentType<ComponentProps<C>>, props));
  };
}
