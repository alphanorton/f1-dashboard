import React, { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  Card, CardHeader, CardTitle, CardDescription, CardContent,
} from '@/components/ui/card';
import { PageHeader } from '@/components/ui/PageHeader';
import { Switch } from '@/components/ui/switch';
import { Button } from '@/components/ui/button';
import { useAppStore } from '@/hooks/useAppStore';
import { clearCache as clearDataServiceCache } from '@/services/f1DataService';
import { clearDataSyncCache } from '@/api/dataSync';
import { clearStaticJsonCache } from '@/hooks/useCachedData';
import { toast } from '@/components/ui/toaster';
import {
  Settings as SettingsIcon, Database, RefreshCw, Trash2,
} from 'lucide-react';

export function Settings() {
  const queryClient = useQueryClient();
  const { sidebarOpen, setSidebarOpen } = useAppStore();
  const [cacheCleared, setCacheCleared] = useState(false);

  const handleClearCache = () => {
    localStorage.removeItem('f1-test-2026-store');
    clearDataServiceCache();
    clearDataSyncCache();
    clearStaticJsonCache();
    queryClient.clear();
    setCacheCleared(true);
    toast({
      title: 'Cache cleared',
      description: 'Local dashboard data and preferences were reset. Refresh the page to reload.',
    });
    setTimeout(() => setCacheCleared(false), 4000);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings"
        subtitle="Configure your dashboard preferences"
        icon={SettingsIcon}
      />

      {/* Preferences & Data Sources */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Database className="h-5 w-5 text-blue-400" />
            Preferences &amp; data sources
          </CardTitle>
          <CardDescription>
            Interface preferences and read-only sources powering the 2026 season dashboard.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between gap-4 p-3 rounded-lg bg-surface border border-gray-700/50">
            <div>
              <p className="text-sm font-medium text-white">Expanded sidebar</p>
              <p className="text-xs text-gray-400 mt-0.5">
                Show full navigation labels on desktop screens
              </p>
            </div>
            <Switch
              checked={sidebarOpen}
              onCheckedChange={setSidebarOpen}
              aria-label="Expanded sidebar"
            />
          </div>

          <div className="flex items-center justify-between gap-4 p-3 rounded-lg bg-surface border border-gray-700/50">
            <div>
              <p className="text-sm font-medium text-white">Season snapshots</p>
              <p className="text-xs text-gray-400 mt-0.5">
                Bundled 2026 calendar, standings, results, and track maps
              </p>
            </div>
            <span className="text-xs font-medium text-gray-300">
              Local JSON
            </span>
          </div>

          <div className="flex items-center justify-between gap-4 p-3 rounded-lg bg-surface border border-gray-700/50">
            <div>
              <p className="text-sm font-medium text-white">Session &amp; stint APIs</p>
              <p className="text-xs text-gray-400 mt-0.5">
                OpenF1 &amp; Jolpica (used on Tyre Strategy and Driver Comparison)
              </p>
            </div>
            <span className="text-xs font-medium text-gray-300">
              Read-only
            </span>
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
          <CardDescription>
            Remove locally stored dashboard data and cached API responses from this browser.
          </CardDescription>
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
    </div>
  );
}
