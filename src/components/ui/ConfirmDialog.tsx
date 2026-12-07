interface ConfirmDialogProps {
  isOpen: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  isDanger?: boolean;
  isBusy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  isOpen,
  title,
  description,
  confirmLabel = 'Confirmar acción',
  cancelLabel = 'Cancelar',
  isDanger = false,
  isBusy = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
    >
      <div className="w-full max-w-md border border-hairline bg-surface p-5 sm:p-8 space-y-5">
        <h2 id="confirm-dialog-title" className="font-serif text-2xl font-semibold text-ink">
          {title}
        </h2>
        <p className="text-sm leading-relaxed text-ink-muted">{description}</p>
        <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
          <button
            type="button"
            disabled={isBusy}
            onClick={onCancel}
            className="px-4 py-2 text-sm font-medium border border-hairline bg-surface text-ink hover:bg-surface-muted transition-colors whitespace-normal sm:whitespace-nowrap text-center min-h-[40px]"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={isBusy}
            onClick={onConfirm}
            className={`px-4 py-2 text-sm font-medium transition-colors whitespace-normal sm:whitespace-nowrap text-center min-h-[40px] disabled:opacity-60 ${
              isDanger
                ? 'bg-danger text-accent-ink hover:opacity-90'
                : 'bg-accent text-accent-ink hover:bg-accent-hover'
            }`}
          >
            {isBusy ? 'Procesando...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
