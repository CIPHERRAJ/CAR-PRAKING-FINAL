import React from 'react';

// Simple toast implementation for demo
const toastState = {
  toasts: [],
  listeners: []
};

export const toast = ({ title, description, variant = 'default' }) => {
  const id = Math.random().toString(36).substr(2, 9);
  const newToast = {
    id,
    title,
    description,
    variant,
    timestamp: Date.now()
  };
  
  toastState.toasts.push(newToast);
  toastState.listeners.forEach(listener => listener(toastState.toasts));
  
  // Auto remove after 5 seconds
  setTimeout(() => {
    toastState.toasts = toastState.toasts.filter(t => t.id !== id);
    toastState.listeners.forEach(listener => listener(toastState.toasts));
  }, 5000);
};

export const useToast = () => {
  const [toasts, setToasts] = React.useState(toastState.toasts);
  
  React.useEffect(() => {
    const listener = (newToasts) => setToasts([...newToasts]);
    toastState.listeners.push(listener);
    
    return () => {
      const index = toastState.listeners.indexOf(listener);
      if (index > -1) {
        toastState.listeners.splice(index, 1);
      }
    };
  }, []);
  
  const dismissToast = (id) => {
    toastState.toasts = toastState.toasts.filter(t => t.id !== id);
    toastState.listeners.forEach(listener => listener(toastState.toasts));
  };
  
  return {
    toast,
    toasts,
    dismiss: dismissToast
  };
};

// Simple Toast component
export const Toaster = () => {
  const { toasts, dismiss } = useToast();
  
  return (
    <div className="fixed bottom-4 right-4 z-50 space-y-2">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={`
            max-w-sm bg-white border rounded-lg shadow-lg p-4 transition-all duration-300
            ${toast.variant === 'destructive' ? 'border-red-500' : 'border-gray-200'}
          `}
          style={{ animation: 'slideIn 0.3s ease-out' }}
        >
          <div className="flex justify-between items-start">
            <div className="flex-1">
              <div className="font-semibold text-sm">{toast.title}</div>
              {toast.description && (
                <div className="text-sm text-gray-600 mt-1">{toast.description}</div>
              )}
            </div>
            <button
              onClick={() => dismiss(toast.id)}
              className="ml-2 text-gray-400 hover:text-gray-600"
            >
              ×
            </button>
          </div>
        </div>
      ))}
    </div>
  );
};