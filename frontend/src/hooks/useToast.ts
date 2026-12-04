import { create } from 'zustand';

interface Toast {
  id: string;
  title: string;
  description?: string;
  // 'staged': a save that is a pending change, not on the router until it is committed.
  variant?: 'default' | 'destructive' | 'success' | 'staged';
}

interface ToastStore {
  toasts: Toast[];
  addToast: (toast: Omit<Toast, 'id'>) => void;
  removeToast: (id: string) => void;
}

export const useToastStore = create<ToastStore>((set) => ({
  toasts: [],
  addToast: (toast) => {
    const id = Math.random().toString(36).substring(7);
    set((state) => ({
      toasts: [...state.toasts, { ...toast, id }],
    }));
    // Auto-remove after 5 seconds
    setTimeout(() => {
      set((state) => ({
        toasts: state.toasts.filter((t) => t.id !== id),
      }));
    }, 5000);
  },
  removeToast: (id) =>
    set((state) => ({
      toasts: state.toasts.filter((t) => t.id !== id),
    })),
}));

export const useToast = () => {
  const { addToast } = useToastStore();

  const toast = {
    success: (title: string, description?: string) => {
      addToast({ title, description, variant: 'success' });
    },
    error: (title: string, description?: string) => {
      addToast({ title, description, variant: 'destructive' });
    },
    /**
     * For a page's save through the router's config: the save is staged, so the toast says
     * what was saved and that it is pending (the Toaster adds that line), never "done".
     */
    staged: (title: string, description?: string) => {
      addToast({ title, description, variant: 'staged' });
    },
    info: (title: string, description?: string) => {
      addToast({ title, description, variant: 'default' });
    },
  };

  return { toast };
};
