export function LoadingState({
  message = 'Cargando información institucional...',
}: {
  message?: string;
}) {
  return (
    <div
      className="border border-hairline bg-surface p-8 space-y-3.5"
      aria-busy="true"
    >
      <p className="text-sm font-medium text-ink-muted">{message}</p>
      <div className="h-2.5 w-2/3 bg-surface-muted animate-pulse" />
      <div className="h-2.5 w-1/2 bg-surface-muted animate-pulse" />
    </div>
  );
}
