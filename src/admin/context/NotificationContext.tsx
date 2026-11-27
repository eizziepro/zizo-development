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
          const badgeConfig = {
            success: {
              badgeClass: 'bg-emerald-400/25 text-emerald-100',
              icon: <CheckCircle className="w-4 h-4 text-emerald-200" />,
            },
            error: {
              badgeClass: 'bg-rose-400/25 text-rose-100',
              icon: <AlertCircle className="w-4 h-4 text-rose-200" />,
            },
            warning: {
              badgeClass: 'bg-amber-400/25 text-amber-100',
              icon: <AlertTriangle className="w-4 h-4 text-amber-200" />,
            },
            info: {
              badgeClass: 'bg-white/20 text-[#FAF9F6]',
              icon: <InfoCircle className="w-4 h-4 text-[#FAF9F6]" />,
            },
          }[t.variant] || {
            badgeClass: 'bg-white/20 text-[#FAF9F6]',
            icon: <InfoCircle className="w-4 h-4 text-[#FAF9F6]" />,
          };

          return (
            <div
              key={t.id}
              className="pointer-events-auto rounded-[10px] border border-[#155A56] bg-[#17645F] text-[#FAF9F6] p-4 shadow-2xl shadow-[#17645F]/40 backdrop-blur-md transition-all duration-300 flex items-start justify-between gap-3 animate-in fade-in slide-in-from-top-2"
              role="alert"
            >
              <div className="flex items-start gap-3">
                <div className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${badgeConfig.badgeClass}`}>
                  {badgeConfig.icon}
                </div>
                <div className="space-y-1">
                  <p className="font-semibold text-sm leading-tight text-[#FAF9F6]">{t.title}</p>
                  {t.description && <p className="text-xs text-[#FAF9F6]/85 leading-normal">{t.description}</p>}
                  {t.action && (
                    <button
                      type="button"
                      onClick={() => {
                        t.action?.onClick();
                        removeToast(t.id);
                      }}
                      className="text-xs font-semibold underline mt-1.5 inline-block text-[#FAF9F6] hover:opacity-80 cursor-pointer"
                    >
                      {t.action.label}
                    </button>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => removeToast(t.id)}
                className="opacity-70 hover:opacity-100 text-xs shrink-0 p-1 cursor-pointer text-[#FAF9F6]"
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
