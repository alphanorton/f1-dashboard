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
import { imageCredits } from '@/lib/championImages';
import { headshotCredits } from '@/lib/driverHeadshots';
import {
  Settings as SettingsIcon, Database, RefreshCw, Trash2, Share2, Copy, ShieldCheck, Image as ImageIcon, BookOpen,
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
    try {
      for (const key of Object.keys(localStorage)) {
        if (key.startsWith('f1-racepace-')) localStorage.removeItem(key);
      }
    } catch {
      // Storage unavailable; nothing else to clear.
    }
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
            <div className="flex items-center justify-between gap-4 p-3 rounded-lg border border-white/10 bg-[#120e16]/80 transition-colors hover:border-white/20">
              <div>
                <p className="text-sm font-medium text-white">Expanded navigation</p>
                <p className="text-xs text-gray-400 mt-0.5">
                  Show page names alongside icons in the left sidebar
                </p>
              </div>
              <Switch
                checked={sidebarOpen}
                onCheckedChange={setSidebarOpen}
                aria-label="Expanded navigation"
              />
            </div>
  
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-lg border border-white/10 bg-[#120e16]/80 transition-colors hover:border-white/20">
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
                          ? 'min-h-[40px] rounded-md bg-f1-red px-2.5 sm:px-3 py-1 text-xs font-semibold text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80'
                          : 'min-h-[40px] rounded-md px-2.5 sm:px-3 py-1 text-xs font-medium text-gray-300 hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-f1-red'
                      }
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
            </div>
  
            <div className="flex items-center justify-between gap-4 p-3 rounded-lg border border-white/10 bg-[#120e16]/80 transition-colors hover:border-white/20">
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
  
            <div className="flex items-center justify-between gap-4 p-3 rounded-lg border border-white/10 bg-[#120e16]/80 transition-colors hover:border-white/20">
              <div>
                <p className="text-sm font-medium text-white">Historical telemetry (post-session)</p>
                <p className="text-xs text-gray-400 mt-0.5">
                  Tyre stints, race pace, and lap telemetry from OpenF1 after sessions end.
                  OpenF1&apos;s free access is restricted while a session is running; the Live page uses the separate public timing feed instead.
                </p>
              </div>
              <span className="text-xs font-medium text-gray-300">
                Read-only
              </span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <BookOpen className="h-5 w-5 text-emerald-400" />
              Data sources &amp; methodology
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-xs leading-relaxed text-gray-400">
            <p>
              This is an unofficial fan project, not affiliated with Formula 1, the FIA, or any
              team. Team and driver names and logos belong to their respective owners.
            </p>
            <p>
              Everything here runs on free sources — no paid APIs. Live timing uses the public Formula 1 timing feed; it is undocumented and can change or close at any time, in which case the Live page shows its unavailable state.
              Coverage differs by page because the sources do: results and standings cover
              2021–2026, while tyre stints and lap telemetry start in 2023.
            </p>
            <ul className="list-disc space-y-2 pl-4">
              <li>
                <strong className="text-gray-200">Jolpica F1 API</strong> — schedules,
                race/sprint results, standings, qualifying, fastest laps, and pit stops
                (2021–2026). Held races are served from bundled snapshots of this data (below);
                the live API is only a refresh or fallback for newer rounds.
              </li>
              <li>
                <strong className="text-gray-200">OpenF1 (historical)</strong> — tyre stints, lap
                times, sector times, car telemetry, race-control messages, and classifications for
                2023–2026. Finished sessions are served from bundled per-weekend snapshots first;
                the API is only a refresh/fallback for practice sessions, non-preset laps, or
                races held since the last sync. Its free tier is restricted while a session is
                running, so these pages are post-session analysis and fill in after sessions end.
              </li>
              <li>
                <strong className="text-gray-200">Formula 1 live timing feed (public)</strong> — the
                Live page timing tower, sectors, tyre stints, race control, track status and
                session weather. Car positions and live telemetry are not included; those require
                an F1 TV subscription and are never requested.
              </li>
              <li>
                <strong className="text-gray-200">Open-Meteo / MET Norway</strong> — the circuit
                weather widget shows the <em>current</em> forecast at the circuit&apos;s location,
                not a race-day forecast. Track temperature and tyre guidance derived from it are
                model estimates, not sensor readings. If both providers fail, the last good
                forecast (up to 24 hours old) is shown with a stale label and its age.
              </li>
              <li>
                <strong className="text-gray-200">Bundled snapshots (static-first)</strong> — the
                calendar, standings, results, historical season archives, per-season pit-stop
                snapshots, per-weekend OpenF1 tyre/telemetry snapshots, circuits, and some tyre
                presets ship as JSON with the site and load instantly, including offline once
                cached. Automated syncs fetch new results, standings, and pit stops from
                Jolpica and new tyre/telemetry data from OpenF1 after a race is held and commit
                them into these files, so they can lag the latest session until the next sync
                runs; if that sync fails, the previous snapshot keeps being served.
              </li>
            </ul>
            <p>
              <strong className="text-gray-200">Methodology, briefly:</strong> race pace uses each
              driver&apos;s median lap after excluding lap 1, pit in/out laps, safety-car/VSC/red-flag
              laps, and outliers, normalised against the field median on the same lap. Tyre
              degradation relates that normalised pace to tyre age by compound. Both are
              indicative — traffic, DRS, and strategy still affect them — and each analysis section
              states its own exclusions and limits.
            </p>
            <p>
              <strong className="text-gray-200">Last updated:</strong> bundled snapshots are as
              shipped with this build of the site and are refreshed automatically after race
              weekends (results/standings within minutes of a complete classification, pit
              stops and OpenF1 tyre/telemetry snapshots within hours). Any live-API refresh or
              fallback is fetched when you open a page (and cached briefly in your browser), so
              its freshness depends on those services publishing post-session data.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <ImageIcon className="h-5 w-5 text-amber-400" />
              Image credits
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs leading-relaxed text-gray-400">
            <p>
              Driver and champion photos are sourced from Wikimedia Commons and remain under
              their original licences (typically Creative Commons Attribution or
              Attribution-ShareAlike), credited to their respective photographers.
            </p>
            <p>
              The full per-image attribution list — file, author, licence, and source link for
              every photo — is maintained in <code className="text-gray-200">CREDITS.md</code> in
              the project repository.
            </p>
            {headshotCredits.length > 0 && (
              <details>
                <summary className="cursor-pointer font-semibold text-gray-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red">
                  Per-season driver headshot credits ({headshotCredits.length})
                </summary>
                <p className="mt-2">
                  Historical-season avatars use these freely licensed Commons
                  photographs from that season where available (otherwise the nearest
                  season&apos;s photo, labelled with its real year, or initials). The
                  2026-kit portraits are only shown for 2026.
                </p>
                <ul className="mt-2 space-y-1.5">
                  {headshotCredits.map((credit) => (
                    <li key={`${credit.usedFor}-${credit.sourceUrl}`}>
                      <a
                        href={credit.sourceUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-gray-200 underline decoration-gray-600 underline-offset-2 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
                      >
                        {credit.title}
                      </a>
                      {credit.author ? ` — ${credit.author}` : ''} · {credit.license} · used for {credit.usedFor}
                    </li>
                  ))}
                </ul>
              </details>
            )}
            {imageCredits.length > 0 && (
              <details>
                <summary className="cursor-pointer font-semibold text-gray-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red">
                  Champion image credits ({imageCredits.length})
                </summary>
                <ul className="mt-2 space-y-1.5">
                  {imageCredits.map((credit) => (
                    <li key={`${credit.usedFor}-${credit.sourceUrl}`}>
                      <a
                        href={credit.sourceUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-gray-200 underline decoration-gray-600 underline-offset-2 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
                      >
                        {credit.title}
                      </a>
                      {credit.author ? ` — ${credit.author}` : ''} · {credit.license} · used for {credit.usedFor}
                    </li>
                  ))}
                </ul>
              </details>
            )}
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
