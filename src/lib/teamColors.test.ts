import { describe, expect, it } from 'vitest';
import {
  CURRENT_TEAM_COLOR_SEASON,
  TEAM_COLORS_BY_SEASON,
  UNKNOWN_TEAM_COLOR,
  getTeamColor,
  getTeamColor2026,
  getTeamTextColor,
  getTeamTextColor2026,
} from './teamColors.ts';

describe('teamColors', () => {
  it('returns the current-season palette by default', () => {
    expect(getTeamColor('Ferrari')).toBe(TEAM_COLORS_BY_SEASON[CURRENT_TEAM_COLOR_SEASON].Ferrari);
    expect(getTeamColor('Mercedes', 2026)).toBe('#27F4D2');
  });

  it('falls back to the most recent earlier palette for a future season', () => {
    // 2027 has no palette yet: last season's colours, not grey.
    expect(getTeamColor('Ferrari', 2027)).toBe(getTeamColor('Ferrari', 2026));
    expect(getTeamTextColor('Aston Martin', 2027)).toBe(getTeamTextColor('Aston Martin', 2026));
  });

  it('keeps historical team names coloured and unknowns grey', () => {
    expect(getTeamColor('AlphaTauri', 2023)).toBe('#4E7C9B');
    expect(getTeamColor('Kick Sauber')).toBe('#52E252');
    expect(getTeamColor('No Such Team')).toBe(UNKNOWN_TEAM_COLOR);
    expect(getTeamColor(null)).toBe(UNKNOWN_TEAM_COLOR);
    expect(getTeamColor(undefined)).toBe(UNKNOWN_TEAM_COLOR);
  });

  it('lifts only the text colour for low-contrast liveries', () => {
    expect(getTeamColor('Aston Martin', 2026)).toBe('#00665E');
    expect(getTeamTextColor('Aston Martin', 2026)).toBe('#00A17E');
    expect(getTeamTextColor('Ferrari', 2026)).toBe(getTeamColor('Ferrari', 2026));
  });

  it('keeps the deprecated 2026 aliases working', () => {
    expect(getTeamColor2026('McLaren')).toBe(getTeamColor('McLaren', 2026));
    expect(getTeamTextColor2026('Aston Martin')).toBe(getTeamTextColor('Aston Martin', 2026));
  });
});
