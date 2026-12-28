import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { applyMotionAttributes, type MotionMode } from '@/lib/motionPrefs';
import { DEFAULT_SEASON, isSupportedSeason } from '@/lib/seasonData';
import { STORE_KEY, migrateAppStoreStorage } from '@/lib/storeMigration';

if (typeof window !== 'undefined') {
  migrateAppStoreStorage(window.localStorage);
}

interface AppState {
  sidebarOpen: boolean;
  motionMode: MotionMode;
  selectedSeason: number;
  introReplayTick: number;
  /** Favourite driver code (e.g. 'NOR') and team short name, kept only in
   *  this browser's localStorage — no account involved. */
  favouriteDriver: string | null;
  favouriteTeam: string | null;
  toggleSidebar: () => void;
  setSidebarOpen: (open: boolean) => void;
  setMotionMode: (mode: MotionMode) => void;
  setSelectedSeason: (season: number) => void;
  setFavouriteDriver: (code: string | null) => void;
  setFavouriteTeam: (team: string | null) => void;
  triggerIntroReplay: () => void;
}

export const useAppStore = create<AppState>()(
  persist(
    (set) => ({
      sidebarOpen: true,
      motionMode: 'auto',
      selectedSeason: DEFAULT_SEASON,
      introReplayTick: 0,
      favouriteDriver: null,
      favouriteTeam: null,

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
      setFavouriteDriver: (code) => set({ favouriteDriver: code ? code.toUpperCase() : null }),
      setFavouriteTeam: (team) => set({ favouriteTeam: team || null }),
      triggerIntroReplay: () => set((state) => ({ introReplayTick: state.introReplayTick + 1 })),
    }),
    {
      name: STORE_KEY,
      partialize: (state) => ({
        sidebarOpen: state.sidebarOpen,
        motionMode: state.motionMode,
        selectedSeason: state.selectedSeason,
        favouriteDriver: state.favouriteDriver,
        favouriteTeam: state.favouriteTeam,
      }),
      merge: (persistedState, currentState) => {
        const persisted = (persistedState ?? {}) as Partial<AppState>;
        return {
          ...currentState,
          ...persisted,
          selectedSeason: isSupportedSeason(Number(persisted.selectedSeason))
            ? Number(persisted.selectedSeason)
            : DEFAULT_SEASON,
          favouriteDriver: typeof persisted.favouriteDriver === 'string' && persisted.favouriteDriver
            ? persisted.favouriteDriver.toUpperCase()
            : null,
          favouriteTeam: typeof persisted.favouriteTeam === 'string' && persisted.favouriteTeam
            ? persisted.favouriteTeam
            : null,
        };
      },
      onRehydrateStorage: () => (state) => {
        applyMotionAttributes(state?.motionMode ?? 'auto');
      },
    }
  )
);