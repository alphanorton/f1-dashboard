import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { applyMotionAttributes, type MotionMode } from '@/lib/motionPrefs';
import { DEFAULT_SEASON, isSupportedSeason } from '@/lib/seasonData';

interface AppState {
  sidebarOpen: boolean;
  motionMode: MotionMode;
  selectedSeason: number;
  toggleSidebar: () => void;
  setSidebarOpen: (open: boolean) => void;
  setMotionMode: (mode: MotionMode) => void;
  setSelectedSeason: (season: number) => void;
}

export const useAppStore = create<AppState>()(
  persist(
    (set) => ({
      sidebarOpen: true,
      motionMode: 'auto',
      selectedSeason: DEFAULT_SEASON,

      toggleSidebar: () => set((state) => ({ sidebarOpen: !state.sidebarOpen })),
      setSidebarOpen: (open) => set({ sidebarOpen: open }),
      setMotionMode: (motionMode) => {
        applyMotionAttributes(motionMode);
        set({ motionMode });
      },
      setSelectedSeason: (season) => {
        if (isSupportedSeason(season)) {
          set({ selectedSeason: season });
        }
      },
    }),
    {
      name: 'f1-test-2026-store',
      partialize: (state) => ({
        sidebarOpen: state.sidebarOpen,
        motionMode: state.motionMode,
        selectedSeason: state.selectedSeason,
      }),
      merge: (persistedState, currentState) => {
        const persisted = (persistedState ?? {}) as Partial<AppState>;
        return {
          ...currentState,
          ...persisted,
          selectedSeason: isSupportedSeason(Number(persisted.selectedSeason))
            ? Number(persisted.selectedSeason)
            : DEFAULT_SEASON,
        };
      },
      onRehydrateStorage: () => (state) => {
        applyMotionAttributes(state?.motionMode ?? 'auto');
      },
    }
  )
);