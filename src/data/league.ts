export interface LeagueEntry {
  id: string;
  name: string;
  rating: number;
  xp: number;
  initials: string;
  isUser?: boolean;
}

const STATIC_RIVALS: Omit<LeagueEntry, 'isUser'>[] = [
  { id: 'r1', name: 'Daniel Johnson', rating: 1420, xp: 940, initials: 'DJ' },
  { id: 'r2', name: 'Sofia Morales', rating: 1315, xp: 710, initials: 'SM' },
  { id: 'r3', name: 'Mateo Rivera', rating: 1190, xp: 520, initials: 'MR' },
  { id: 'r4', name: 'Elena Novak', rating: 1085, xp: 340, initials: 'EN' },
  { id: 'r5', name: 'Lucas Chen', rating: 960, xp: 190, initials: 'LC' },
  { id: 'r6', name: 'Amara Okafor', rating: 840, xp: 95, initials: 'AO' },
];

export function buildWeeklyLeaderboard(
  userName: string,
  userElo: number,
  userXp: number,
): LeagueEntry[] {
  const initials = userName
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('') || 'EQ';

  const all: LeagueEntry[] = [
    ...STATIC_RIVALS,
    {
      id: 'user',
      name: userName,
      rating: userElo,
      xp: userXp,
      initials,
      isUser: true,
    },
  ];

  return all.sort((a, b) => b.xp - a.xp || b.rating - a.rating);
}
