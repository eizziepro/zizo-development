import React, { createContext, useContext, useState, useCallback } from 'react';
import { CheckCircle, AlertCircle, AlertTriangle, InfoCircle, XClose } from '@untitledui/icons';

export type NotificationVariant = 'success' | 'error' | 'warning' | 'info';

export interface ToastItem {
  id: string;
  title: string;
  description?: string;
  variant: NotificationVariant;
  action?: {
    label: string;
    onClick: () => void;
  };
}

interface NotificationContextType {
  toasts: ToastItem[];
  addToast: (toast: Omit<ToastItem, 'id'>) => void;
  removeToast: (id: string) => void;
  toast: (title: string, description?: string, variant?: NotificationVariant) => void;
}

const NotificationContext = createContext<NotificationContextType | undefined>(undefined);

export const NotificationProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const addToast = useCallback((toastData: Omit<ToastItem, 'id'>) => {
    const id = 'toast-' + Math.random().toString(36).substring(2, 9);
    const newToast: ToastItem = { ...toastData, id };
    setToasts((prev) => [...prev, newToast]);

    setTimeout(() => {
      removeToast(id);
    }, 5000);
  }, [removeToast]);

  const toast = useCallback((title: string, description?: string, variant: NotificationVariant = 'info') => {
    addToast({ title, description, variant });
  }, [addToast]);

  return (
    <NotificationContext.Provider value={{ toasts, addToast, removeToast, toast }}>
      {children}
      {/* Toast container floating top-right with top-layer z-index */}
      <div
        className="fixed top-6 right-6 z-[9999] flex flex-col gap-2.5 max-w-sm w-full pointer-events-none"
        aria-live="polite"
      >
        {toasts.map((t) => {
          const variantConfig = {
            success: {
              cardClass: 'border-emerald-600 bg-emerald-950 text-white shadow-2xl shadow-emerald-950/40',
              icon: <CheckCircle className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />,
            },
            error: {
              cardClass: 'border-rose-600 bg-rose-950 text-white shadow-2xl shadow-rose-950/40',
              icon: <AlertCircle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />,
            },
            warning: {
              cardClass: 'border-amber-600 bg-amber-950 text-white shadow-2xl shadow-amber-950/40',
              icon: <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />,
            },
            info: {
              cardClass: 'border-[#17645F] bg-[#17191A] text-white shadow-2xl shadow-black/40',
              icon: <InfoCircle className="w-5 h-5 text-[#4BB4AD] shrink-0 mt-0.5" />,
            },
          }[t.variant] || {
            cardClass: 'border-[#17645F] bg-[#17191A] text-white shadow-2xl',
            icon: <InfoCircle className="w-5 h-5 text-[#4BB4AD] shrink-0 mt-0.5" />,
          };

          return (
            <div
              key={t.id}
              className={`pointer-events-auto rounded-[8px] border p-4 shadow-2xl backdrop-blur-md transition-all duration-300 flex items-start justify-between gap-3 animate-in fade-in slide-in-from-top-2 ${variantConfig.cardClass}`}
              role="alert"
            >
              <div className="flex items-start gap-3">
                {variantConfig.icon}
                <div className="space-y-1">
                  <p className="font-semibold text-sm leading-tight text-white">{t.title}</p>
                  {t.description && <p className="text-xs text-white/80 leading-normal">{t.description}</p>}
                  {t.action && (
                    <button
                      type="button"
                      onClick={() => {
                        t.action?.onClick();
                        removeToast(t.id);
                      }}
                      className="text-xs font-semibold underline mt-1.5 inline-block hover:opacity-80 cursor-pointer"
                    >
                      {t.action.label}
                    </button>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => removeToast(t.id)}
                className="opacity-70 hover:opacity-100 text-xs shrink-0 p-1 cursor-pointer text-white/80"
                aria-label="Close notification"
              >
                <XClose className="w-4 h-4" />
              </button>
            </div>
          );
        })}
      </div>
    </NotificationContext.Provider>
  );
};

export const useNotifications = () => {
  const context = useContext(NotificationContext);
  if (!context) {
    throw new Error('useNotifications must be used within a NotificationProvider');
  }
  return context;
};
