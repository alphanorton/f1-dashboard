import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  Card, CardHeader, CardTitle, CardContent,
} from '@/components/ui/card';
import { PageHeader } from '@/components/ui/PageHeader';
import { Switch } from '@/components/ui/switch';
import { Button } from '@/components/ui/button';
import { useAppStore } from '@/hooks/useAppStore';
import { clearAppStoreKeys } from '@/lib/storeMigration';
import type { MotionMode } from '@/lib/motionPrefs';
import { clearCache as clearDataServiceCache } from '@/services/f1DataService';
import { clearDataSyncCache } from '@/api/dataSync';
import { clearStaticJsonCache } from '@/hooks/useCachedData';
import { clearSeasonBundleCache } from '@/lib/seasonData';
import { toast } from '@/components/ui/toaster';
import {
  Settings as SettingsIcon, Database, RefreshCw, Trash2, Share2, Copy, ShieldCheck,
} from 'lucide-react';

const MOTION_OPTIONS: Array<{ value: MotionMode; label: string; hint: string }> = [
  { value: 'auto', label: 'Auto', hint: 'Adapts automatically for mobile & low-power devices' },
  { value: 'full', label: 'Full', hint: 'Forces all glass blur, background motion, and visual effects' },
  { value: 'lite', label: 'Lite', hint: 'Drops glass blur & heavy decorative effects on all devices' },
  { value: 'reduced', label: 'Minimal', hint: 'Static view with no background motion or rotating globe' },
];

export function Settings() {
  const queryClient = useQueryClient();
  const { sidebarOpen, setSidebarOpen, motionMode, setMotionMode } = useAppStore();
  const [cacheCleared, setCacheCleared] = useState(false);

  const selectedMotionHint = MOTION_OPTIONS.find((opt) => opt.value === motionMode)?.hint ?? MOTION_OPTIONS[0].hint;

  const handleClearCache = () => {
    setMotionMode('auto');
    clearAppStoreKeys(localStorage);
    clearDataServiceCache();
    clearDataSyncCache();
    clearStaticJsonCache();
    clearSeasonBundleCache();
    queryClient.clear();
    setCacheCleared(true);
    toast({
      title: 'Cache cleared',
      description: 'Local dashboard data and preferences were reset. Refresh the page to reload.',
    });
    setTimeout(() => setCacheCleared(false), 4000);
  };

  const handleShare = async () => {
    const url = window.location.href;
    try {
      if (typeof navigator.share === 'function') {
        await navigator.share({ title: document.title || 'F1 Dashboard', url });
        return;
      }
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable in this browser.');
      await navigator.clipboard.writeText(url);
      toast({ title: 'Link copied', description: 'The current dashboard view is ready to share.' });
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') return;
      toast({
        title: 'Could not share this view',
        description: 'Copy the page address from your browser and share it manually.',
      });
    }
  };

  return (
    <div className="settings-page space-y-6">
      <PageHeader
        title="Settings"
        subtitle="Tune the dashboard experience and manage local data."
        icon={SettingsIcon}
      />

      <div className="settings-workspace-grid">
        <div className="settings-main-column">
        {/* Preferences & Data Sources */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Database className="h-5 w-5 text-blue-400" />
              Preferences &amp; data sources
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center justify-between gap-4 p-3 rounded-lg bg-surface border border-gray-700/50">
              <div>
                <p className="text-sm font-medium text-white">Expanded navigation</p>
                <p className="text-xs text-gray-400 mt-0.5">
                  Show page names alongside icons in the top navigation
                </p>
              </div>
              <Switch
                checked={sidebarOpen}
                onCheckedChange={setSidebarOpen}
                aria-label="Expanded navigation"
              />
            </div>
  
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-lg bg-surface border border-gray-700/50">
              <div>
                <p className="text-sm font-medium text-white">Animations &amp; visual effects</p>
                <p className="text-xs text-gray-400 mt-0.5">
                  {selectedMotionHint}
                </p>
              </div>
              <div
                role="radiogroup"
                aria-label="Animations and visual effects"
                className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-gray-700/70 bg-gray-900/80 p-1 shrink-0 self-start sm:self-auto"
              >
                {MOTION_OPTIONS.map((option) => {
                  const active = motionMode === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setMotionMode(option.value)}
                      className={
                        active
                          ? 'min-h-[34px] rounded-md bg-f1-red px-2.5 sm:px-3 py-1 text-xs font-semibold text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80'
                          : 'min-h-[34px] rounded-md px-2.5 sm:px-3 py-1 text-xs font-medium text-gray-300 hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-f1-red'
                      }
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
            </div>
  
            <div className="flex items-center justify-between gap-4 p-3 rounded-lg bg-surface border border-gray-700/50">
              <div>
                <p className="text-sm font-medium text-white">Season archives</p>
                <p className="text-xs text-gray-400 mt-0.5">
                  2026 calendar, standings, results, and track maps alongside 2021–2025 archives
                </p>
              </div>
              <span className="text-xs font-medium text-gray-300">
                Bundled
              </span>
            </div>
  
            <div className="flex items-center justify-between gap-4 p-3 rounded-lg bg-surface border border-gray-700/50">
              <div>
                <p className="text-sm font-medium text-white">Live timing &amp; telemetry</p>
                <p className="text-xs text-gray-400 mt-0.5">
                  Race results, pit stops, and stint telemetry across OpenF1 &amp; Jolpica
                </p>
              </div>
              <span className="text-xs font-medium text-gray-300">
                Read-only
              </span>
            </div>
          </CardContent>
        </Card>
        </div>
        <aside className="settings-side-column" aria-label="Sharing and local maintenance">
        {/* Sharing and access */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Share2 className="h-5 w-5 text-f1-red" />
              Share &amp; access
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex flex-col gap-3 rounded-lg border border-gray-700/50 bg-surface p-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <div className="rounded-lg border border-white/10 bg-white/[0.04] p-2">
                  <Copy className="h-4 w-4 text-gray-300" aria-hidden="true" />
                </div>
                <div>
                  <p className="text-sm font-medium text-white">Share this dashboard view</p>
                  <p className="mt-0.5 text-xs text-gray-400">
                    Shares the current page and selected season. No account or editing access is granted.
                  </p>
                </div>
              </div>
              <Button type="button" onClick={handleShare} className="shrink-0">
                <Share2 className="mr-2 h-4 w-4" />
                Share view
              </Button>
            </div>
            <div className="flex items-start gap-2 rounded-lg border border-emerald-500/15 bg-emerald-500/[0.04] p-3">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
              <p className="text-xs leading-relaxed text-gray-400">
                Public visitors can browse the dashboard. Race classifications and championship data remain read-only in the visitor interface.
              </p>
            </div>
          </CardContent>
        </Card>

        {/* Cache */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Trash2 className="h-5 w-5 text-amber-400" />
              Cache
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-lg bg-surface border border-gray-700/50">
              <div>
                <p className="text-sm font-medium text-white">Clear cached data</p>
                <p className="text-xs text-gray-400 mt-0.5">
                  Resets all locally cached race data, query caches, and settings for this browser.
                </p>
              </div>
              <Button
                variant="outline"
                onClick={handleClearCache}
                className="border-red-500/40 text-red-400 hover:bg-red-500/10 hover:text-red-300 focus-visible:ring-red-500"
              >
                <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                {cacheCleared ? 'Cleared' : 'Clear cache'}
              </Button>
            </div>
          </CardContent>
        </Card>
        </aside>
      </div>
    </div>
  );
}
