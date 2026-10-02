import { Kbd } from '@darkmagicstudios/design-system';
import { binding, bindingCaps, type KeyId } from '@/shared/keymap';

export function MenuShortcut({ id }: { id: KeyId }) {
  const caps = bindingCaps(binding(id))[0];
  if (!caps || caps.length === 0) return null;
  return (
    <span className="ml-auto flex shrink-0 items-center gap-0.5 pl-6" aria-hidden>
      {caps.map((cap, i) => (
        <Kbd key={i}>{cap}</Kbd>
      ))}
    </span>
  );
}
