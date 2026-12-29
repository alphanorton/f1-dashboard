import { Link } from 'react-router-dom';
import { ArrowLeft, Car, Trophy } from 'lucide-react';
import { PageHeader } from '@/components/ui/PageHeader';
import { TeamLegendCard } from '@/components/teams/TeamLegendCard';
import { TEAM_LEGENDS } from '@/lib/teamLegends';

export function TeamLegends() {
  return (
    <div className="space-y-6 pb-10 lg:pb-16">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to="/teams"
          className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-gray-700 bg-gray-900/70 px-3.5 text-sm font-semibold text-gray-200 transition-colors hover:border-rose-300/40 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to Teams
        </Link>
      </div>

      <PageHeader
        title="Team Legends Archive"
        subtitle="The defining driver for each of the 11 Formula 1 constructors — with verified team-era statistics, explicit lineage notes for rebranded teams, and an honest first-season entry for Cadillac."
        context="Team history"
        icon={Trophy}
      />

      <section aria-label="All 11 team legends">
        <ul className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {TEAM_LEGENDS.map((entry) => (
            <li key={entry.teamId} className="min-w-0">
              <TeamLegendCard entry={entry} showProfileLink variant="archive" />
            </li>
          ))}
        </ul>
      </section>

      <footer className="rounded-xl border border-white/10 bg-[#120e14]/70 px-4 py-3.5 text-xs leading-relaxed text-gray-400">
        <p>
          All legend statistics reflect verified historical records for each driver&apos;s tenure with that constructor or stated predecessor lineage (Renault era for Alpine, AlphaTauri era for Racing Bulls, BMW Sauber era for Audi). Max Verstappen&apos;s totals include this app&apos;s bundled 2026 season snapshot. All photographs are self-hosted from Wikimedia Commons under CC BY or CC BY-SA licences; full provenance is recorded in <code className="rounded bg-white/5 px-1.5 py-0.5 text-gray-300">CREDITS.md</code>.
        </p>
        <p className="mt-2">
          <Link
            to="/teams"
            className="inline-flex items-center gap-1 font-semibold text-gray-200 underline decoration-rose-300/50 underline-offset-4 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-f1-red rounded"
          >
            <Car className="h-3.5 w-3.5" aria-hidden="true" />
            Browse 2026 teams
          </Link>
        </p>
      </footer>
    </div>
  );
}
