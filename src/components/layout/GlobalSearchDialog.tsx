import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Calendar, Car, LayoutDashboard, MapPin, Search, Trophy, User,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  Dialog, DialogContent, DialogDescription, DialogTitle,
} from '@/components/ui/dialog';
import {
  loadSearchIndex, searchEntries, type SearchEntry, type SearchKind,
} from '@/lib/globalSearch';

/**
 * Command palette behind global search. Split into its own chunk and
 * lazy-loaded on first open (button or Ctrl/Cmd+K) so neither the dialog
 * code nor the search index is part of the initial bundle. Desktop gets a
 * centered modal; mobile gets a full-height sheet.
 */

const KIND_META: Record<SearchKind, { label: string; icon: typeof Trophy }> = {
  section: { label: 'Sections', icon: LayoutDashboard },
  driver: { label: 'Drivers', icon: User },
  team: { label: 'Teams', icon: Car },
  race: { label: 'Races', icon: Calendar },
  circuit: { label: 'Circuits', icon: MapPin },
};
const KIND_ORDER: SearchKind[] = ['driver', 'team', 'section', 'race', 'circuit'];

export function GlobalSearchDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const navigate = useNavigate();
  const [entries, setEntries] = useState<SearchEntry[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open || entries) return;
    let cancelled = false;
    loadSearchIndex()
      .then((loaded) => {
        if (!cancelled) setEntries(loaded);
      })
      .catch(() => {
        if (!cancelled) setLoadError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [open, entries]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
    }
  }, [open]);

  const flat = useMemo(() => {
    if (!entries) return [];
    if (!query.trim()) {
      // Empty query: offer the sections as a starting point.
      return entries.filter((entry) => entry.k === 'section');
    }
    const results = searchEntries(entries, query).map((result) => result.entry);
    return KIND_ORDER.flatMap((kind) => results.filter((entry) => entry.k === kind));
  }, [entries, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    listRef.current
      ?.querySelector(`[data-search-index="${activeIndex}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  const choose = (entry: SearchEntry | undefined) => {
    if (!entry) return;
    onOpenChange(false);
    navigate(entry.p);
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((index) => Math.min(index + 1, flat.length - 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((index) => Math.max(index - 1, 0));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      choose(flat[activeIndex]);
    }
  };

  let lastKind: SearchKind | null = null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="left-0 right-0 top-0 flex h-dvh max-h-dvh w-full max-w-none translate-x-0 translate-y-0 flex-col gap-0 rounded-none border-white/15 bg-[#0d0a11]/98 p-0 backdrop-blur-lg sm:left-[50%] sm:right-auto sm:top-[12%] sm:h-auto sm:max-h-[76dvh] sm:w-[min(92vw,40rem)] sm:max-w-none sm:translate-x-[-50%] sm:rounded-2xl"
        aria-label="Global search"
      >
        <DialogTitle className="sr-only">Search drivers, teams, races and sections</DialogTitle>
        <DialogDescription className="sr-only">
          Type to search across the dashboard. Use arrow keys and Enter to open a result.
        </DialogDescription>
        <div className="flex items-center gap-3 border-b border-white/10 px-4 pt-[env(safe-area-inset-top)] sm:pt-0">
          <Search className="h-5 w-5 shrink-0 text-gray-400" aria-hidden="true" />
          <input
            ref={inputRef}
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={onKeyDown}
            type="search"
            role="combobox"
            aria-expanded={flat.length > 0}
            aria-controls="global-search-results"
            aria-activedescendant={flat.length ? `global-search-option-${activeIndex}` : undefined}
            aria-label="Search drivers, teams, races and sections"
            placeholder="Search drivers, teams, races… (VER, Monaco 2023, ورشتپن)"
            className="min-h-[56px] w-full bg-transparent text-base text-white placeholder:text-gray-400 focus:outline-none"
          />
        </div>

        <div
          ref={listRef}
          id="global-search-results"
          role="listbox"
          aria-label="Search results"
          className="min-h-0 flex-1 overflow-y-auto p-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))]"
        >
          {!entries && !loadError && (
            <p className="px-3 py-6 text-sm text-gray-400">Loading search index…</p>
          )}
          {loadError && (
            <p className="px-3 py-6 text-sm text-gray-300">
              Search index could not be loaded. Close and try again.
            </p>
          )}
          {entries && flat.length === 0 && (
            <p className="px-3 py-6 text-sm text-gray-300">
              No matches for “{query}”. Try a driver code (VER), a race with a year
              (Monaco 2023), or a Persian name (ورشتپن).
            </p>
          )}
          {flat.map((entry, index) => {
            const showHeading = entry.k !== lastKind;
            lastKind = entry.k;
            const Icon = KIND_META[entry.k].icon;
            return (
              <div key={`${entry.k}-${entry.p}-${entry.t}`}>
                {showHeading && (
                  <p className="px-3 pb-1 pt-3 text-[11px] font-bold uppercase tracking-[0.16em] text-gray-400">
                    {KIND_META[entry.k].label}
                  </p>
                )}
                <button
                  type="button"
                  id={`global-search-option-${index}`}
                  data-search-index={index}
                  role="option"
                  aria-selected={index === activeIndex}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => choose(entry)}
                  className={cn(
                    'flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors',
                    index === activeIndex ? 'bg-white/[0.08]' : 'bg-transparent',
                  )}
                >
                  <Icon className="h-4 w-4 shrink-0 text-f1-redText" aria-hidden="true" />
                  <span className="min-w-0">
                    <span className="block break-words text-sm font-semibold text-white">{entry.t}</span>
                    <span className="block break-words text-xs text-gray-400">{entry.s}</span>
                  </span>
                </button>
              </div>
            );
          })}
        </div>
      </DialogContent>
    </Dialog>
  );
}
