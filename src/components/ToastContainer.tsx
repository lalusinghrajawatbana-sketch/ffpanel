import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';
import type { ToastItem } from '../types/marketplace';

interface Props {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}

export function ToastContainer({ toasts, onDismiss }: Props) {
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="fixed bottom-5 right-5 z-50 flex flex-col gap-2.5 max-w-sm w-[calc(100vw-2.5rem)] pointer-events-none"
    >
      {toasts.map((toast) => {
        const icon =
          toast.type === 'success' ? (
            <CheckCircle2 size={18} className="text-emerald-400 shrink-0 mt-0.5" />
          ) : toast.type === 'error' ? (
            <AlertCircle size={18} className="text-[#ff496f] shrink-0 mt-0.5" />
          ) : (
            <Info size={18} className="text-[#c45cff] shrink-0 mt-0.5" />
          );

        const borderClass =
          toast.type === 'success'
            ? 'border-emerald-500/40'
            : toast.type === 'error'
              ? 'border-[#ff496f]/50'
              : 'border-[#a43bff]/50';

        return (
          <div
            key={toast.id}
            role="status"
            className={`pointer-events-auto rounded-xl bg-[#150f21]/95 backdrop-blur-md border ${borderClass} px-4 py-3 shadow-2xl flex items-start gap-3`}
          >
            {icon}
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-[#f7f4ff] leading-snug">{toast.title}</p>
              {toast.message && (
                <p className="text-xs text-[#b7abc7] mt-0.5 leading-relaxed">{toast.message}</p>
              )}
            </div>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              aria-label="Dismiss notification"
              className="text-[#9f93ad] hover:text-white p-0.5 cursor-pointer"
            >
              <X size={15} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
