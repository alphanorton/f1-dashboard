import React, { Component, lazy, Suspense, useEffect } from 'react';
import './styles/race-control.css';
import { BrowserRouter, Routes, Route, Link } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { TooltipProvider } from '@/components/ui/tooltip';
import { RacingBackground } from '@/components/motion/RacingBackground';
import { Sidebar } from '@/components/layout/Sidebar';
import { Header } from '@/components/layout/Header';
import { MobileTabBar } from '@/components/layout/MobileTabBar';
import { ScrollToTop } from '@/components/layout/ScrollToTop';
import { PageLoader } from '@/components/ui/PageLoader';
import { ErrorState } from '@/components/ui/ErrorState';
import { Dashboard } from '@/pages/Dashboard';
import { useAppStore } from '@/hooks/useAppStore';
import { useSpotlight } from '@/hooks/useSpotlight';
import { PageTransition } from '@/components/motion/PageTransition';
import { applyMotionAttributes } from '@/lib/motionPrefs';
import { SeoManager } from '@/lib/seo';
import { Flag } from 'lucide-react';

function lazyWithRetry<T extends React.ComponentType<unknown>>(
  importer: () => Promise<{ default: T }>
) {
  return lazy(async () => {
    let lastError: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return await importer();
      } catch (err) {
        lastError = err;
        await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1)));
      }
    }
    throw lastError;
  });
}

const TrackMapPage = lazyWithRetry(() => import('@/pages/TrackMapPage').then((m) => ({ default: m.TrackMapPage })));
const Standings = lazyWithRetry(() => import('@/pages/Standings').then((m) => ({ default: m.Standings })));
const GrandPrix = lazyWithRetry(() => import('@/pages/GrandPrix').then((m) => ({ default: m.GrandPrix })));
const TireStrategy = lazyWithRetry(() => import('@/pages/TireStrategy').then((m) => ({ default: m.TireStrategy })));
const FastestLaps = lazyWithRetry(() => import('@/pages/FastestLaps').then((m) => ({ default: m.FastestLaps })));
const LapTelemetry = lazyWithRetry(() => import('@/pages/LapTelemetry').then((m) => ({ default: m.LapTelemetry })));
const Settings = lazyWithRetry(() => import('@/pages/Settings').then((m) => ({ default: m.Settings })));

class RouteErrorBoundary extends Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || 'Failed to load page.' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <ErrorState
          title="Could not load page"
          message={this.state.message}
          onRetry={() => {
            // React.lazy caches a rejected import promise. Resetting the boundary alone
            // would immediately render the same failed promise; reload to request the
            // route chunk again after a transient network or deployment issue.
            window.location.reload();
          }}
          className="mx-auto my-8 max-w-md"
        />
      );
    }
    return this.props.children;
  }
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

function PageFallback() {
  return (
    <div className="flex h-64 items-center justify-center">
      <PageLoader message="Loading..." />
    </div>
  );
}

function NotFound() {
  return (
    <div className="mx-auto my-12 max-w-md rounded-2xl border border-white/10 bg-surface/80 p-8 text-center">
      <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl border border-f1-red/30 bg-f1-red/10 text-f1-red">
        <Flag className="h-6 w-6" aria-hidden="true" />
      </div>
      <h1 className="font-f1 text-2xl font-black uppercase text-white">Page not found</h1>
      <p className="mt-2 text-sm text-gray-400">
        The route you opened does not exist in this Formula 1 dashboard.
      </p>
      <Link
        to="/"
        className="mt-6 inline-flex min-h-[44px] items-center justify-center rounded-lg bg-f1-red px-5 text-sm font-bold text-white transition-colors hover:bg-red-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
      >
        Back to Season Overview
      </Link>
    </div>
  );
}

function App() {
  const motionMode = useAppStore((state) => state.motionMode);
  useSpotlight();

  useEffect(() => {
    applyMotionAttributes(motionMode);
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => applyMotionAttributes(motionMode);
    media.addEventListener?.('change', onChange);
    return () => media.removeEventListener?.('change', onChange);
  }, [motionMode]);

  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <BrowserRouter>
          <SeoManager />
          <ScrollToTop />
          <a
            href="#main"
            className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-f1-red focus:px-4 focus:py-2 focus:text-sm focus:font-bold focus:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            Skip to content
          </a>
          <div className="race-control-shell app-backdrop min-h-screen bg-gray-900">
            <RacingBackground />
            <div className="race-control-workspace flex min-h-screen min-w-0">
              <Sidebar />
              <div className="f1-workspace-column flex min-w-0 flex-1 flex-col">
                <Header />
                <main id="main" className="f1-main race-control-main min-w-0 flex-1 p-4 pb-24 sm:p-6 lg:pb-8 lg:p-8">
                  <RouteErrorBoundary>
                    <Suspense fallback={<PageFallback />}>
                      <PageTransition>
                      <Routes>
                        <Route path="/" element={<Dashboard />} />
                        <Route path="/grand-prix" element={<GrandPrix />} />
                        <Route path="/standings" element={<Standings />} />
                        <Route path="/track-map" element={<TrackMapPage />} />
                        <Route path="/tyres" element={<TireStrategy />} />
                        <Route path="/fastest-laps" element={<FastestLaps />} />
                        <Route path="/telemetry" element={<LapTelemetry />} />
                        <Route path="/settings" element={<Settings />} />
                        <Route path="*" element={<NotFound />} />
                      </Routes>
                      </PageTransition>
                    </Suspense>
                  </RouteErrorBoundary>
                </main>
              </div>
            </div>
            <MobileTabBar />
          </div>
        </BrowserRouter>
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
