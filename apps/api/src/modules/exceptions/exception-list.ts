export interface ListedCaseRow {
  subject: Record<string, string>;
}

export type WithListContext<T extends ListedCaseRow> = Omit<T, 'subject'> & {
  actionType: string | null;
  source: string | null;
};

export function proposalIdsOf(rows: readonly ListedCaseRow[]): string[] {
  return [
    ...new Set(rows.flatMap((row) => (row.subject.proposalId ? [row.subject.proposalId] : []))),
  ];
}

export function withListContext<T extends ListedCaseRow>(
  rows: readonly T[],
  actionTypeByProposal: ReadonlyMap<string, string>,
): WithListContext<T>[] {
  return rows.map(({ subject, ...row }) => ({
    ...row,
    actionType: subject.proposalId ? (actionTypeByProposal.get(subject.proposalId) ?? null) : null,
    source: typeof subject.source === 'string' ? subject.source : null,
  }));
}
