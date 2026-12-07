import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { applyMotionAttributes, type MotionMode } from '@/lib/motionPrefs';

interface AppState {
  sidebarOpen: boolean;
  motionMode: MotionMode;
  toggleSidebar: () => void;
  setSidebarOpen: (open: boolean) => void;
  setMotionMode: (mode: MotionMode) => void;
}

export const useAppStore = create<AppState>()(
  persist(
    (set) => ({
      sidebarOpen: true,
      motionMode: 'auto',

      toggleSidebar: () => set((state) => ({ sidebarOpen: !state.sidebarOpen })),
      setSidebarOpen: (open) => set({ sidebarOpen: open }),
      setMotionMode: (motionMode) => {
        applyMotionAttributes(motionMode);
        set({ motionMode });
      },
    }),
    {
      name: 'f1-test-2026-store',
      partialize: (state) => ({
        sidebarOpen: state.sidebarOpen,
        motionMode: state.motionMode,
      }),
      onRehydrateStorage: () => (state) => {
        applyMotionAttributes(state?.motionMode ?? 'auto');
      },
    }
  )
);