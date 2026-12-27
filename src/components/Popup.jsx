import { useEffect, useRef } from 'react';
import { CircleAlert, CircleCheck } from 'lucide-react';
import { useApp } from '../lib/store.jsx';

// The confirmation pop-up. It closes by itself, or when you click anywhere, and never blocks the page.
export function Popup() {
  const { toast, dismiss } = useApp();
  const ref = useRef(null);
  useEffect(() => {
    if (!toast) return undefined;
    ref.current?.showPopover?.(); // shows above an open form
    const timer = setTimeout(() => window.addEventListener('pointerdown', dismiss, { once: true }), 300);
    return () => { clearTimeout(timer); window.removeEventListener('pointerdown', dismiss); };
  }, [toast]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div role="status" aria-live="polite">
      {toast && (
        <div key={toast.key} ref={ref} popover="manual" className="popup pointer-events-none fixed inset-0 m-auto grid h-fit w-[min(20rem,calc(100vw-2rem))] justify-items-center gap-2 rounded-3xl border border-line bg-surface p-6 text-center text-ink shadow-2xl">
          {toast.ok ? <CircleCheck size={52} strokeWidth={1.75} className="text-good" aria-hidden /> : <CircleAlert size={44} strokeWidth={1.75} className="text-warn" aria-hidden />}
          {toast.ok && <p className="text-lg font-bold">Success</p>}
          <p className={toast.ok ? 'text-muted' : 'font-medium'}>{toast.text}</p>
        </div>
      )}
    </div>
  );
}
