import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { isBenignExternalExtensionError } from './utils/stagexLogic';

if (typeof window !== 'undefined') {
  window.addEventListener(
    'error',
    (event: ErrorEvent) => {
      const err = event.error as Error | undefined;
      if (
        isBenignExternalExtensionError({
          message: event.message || err?.message,
          filename: event.filename,
          stack: err?.stack,
        })
      ) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    },
    true,
  );

  window.addEventListener(
    'unhandledrejection',
    (event: PromiseRejectionEvent) => {
      const reason = event.reason as { message?: string; stack?: string } | string | undefined;
      const message = typeof reason === 'string' ? reason : reason?.message;
      const stack = typeof reason === 'object' && reason !== null ? reason.stack : undefined;
      if (isBenignExternalExtensionError({ message, stack })) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    },
    true,
  );
}

createRoot(document.getElementById('root')!).render(<App />);

