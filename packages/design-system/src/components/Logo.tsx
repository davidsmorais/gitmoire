export function Logo({
  size = 32,
  className,
  animated = false,
}: {
  size?: number;
  className?: string;
  animated?: boolean | 'loop';
}) {
  const loop = animated === 'loop';
  const animation = !animated
    ? undefined
    : loop
      ? 'gitmoire-pulse 2.6s ease-in-out infinite'
      : 'gitmoire-in 0.7s cubic-bezier(0.16,1,0.3,1) both';
  return (
    <>
      {animated && (
        <style>{`@keyframes gitmoire-in { from { opacity: 0; transform: scale(0.92); } to { opacity: 1; transform: scale(1); } }
@keyframes gitmoire-pulse { 0%, 100% { opacity: 1; transform: scale(1); } 50% { opacity: 0.82; transform: scale(0.96); } }`}</style>
      )}
      <img
        src="/gitmoire.png"
        width={size}
        height={size}
        style={animation ? { width: size, height: size, animation } : { width: size, height: size }}
        className={className}
        alt="GitMoire"
      />
    </>
  );
}
