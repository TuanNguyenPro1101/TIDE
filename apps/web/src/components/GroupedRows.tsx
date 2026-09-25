import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from './icons';

/**
 * One level of a `GroupedRows` hierarchy. `groupKey` decides which rows share
 * a group, `label` is the already-translated header text, and `compareGroups`
 * orders the groups at this level (comparing one representative row per
 * group). `detail`, when given, is extra translated header text computed from
 * the group's rows; null renders nothing.
 */
export type GroupLevel<T> = {
  groupKey: (row: T) => string;
  label: (row: T) => string;
  compareGroups: (a: T, b: T) => number;
  detail?: (rows: readonly T[]) => string | null;
};

type GroupedRowsProps<T> = {
  rows: readonly T[];
  levels: readonly GroupLevel<T>[];
  renderLeaf: (rows: readonly T[]) => ReactNode;
  /** True while a filter or search narrows `rows` — every group renders expanded. */
  forceExpanded: boolean;
};

/**
 * Renders `rows` as a collapsible template → … → leaf hierarchy. Each level
 * buckets the rows it receives by `groupKey`, orders the buckets with
 * `compareGroups`, and recurses into the remaining levels; once `levels` is
 * exhausted it hands the group's own rows to `renderLeaf`. A group collapses
 * by default unless it is the only group at its level or a filter/search is
 * active — never both hidden with CSS: a collapsed group's leaf is not
 * rendered at all.
 */
export function GroupedRows<T>({ rows, levels, renderLeaf, forceExpanded }: GroupedRowsProps<T>) {
  if (levels.length === 0) return <>{renderLeaf(rows)}</>;

  const [level, ...restLevels] = levels as [GroupLevel<T>, ...GroupLevel<T>[]];
  const buckets = new Map<string, T[]>();
  for (const row of rows) {
    const key = level.groupKey(row);
    const bucket = buckets.get(key);
    if (bucket) bucket.push(row);
    else buckets.set(key, [row]);
  }
  const groupKeys = [...buckets.keys()].sort((a, b) => {
    const rowsA = buckets.get(a)!;
    const rowsB = buckets.get(b)!;
    return level.compareGroups(rowsA[0]!, rowsB[0]!);
  });
  const singleGroup = groupKeys.length === 1;

  return (
    <>
      {groupKeys.map((key) => {
        const groupRows = buckets.get(key)!;
        return (
          <DisclosureGroup
            key={key}
            label={level.label(groupRows[0]!)}
            detail={level.detail?.(groupRows) ?? null}
            count={groupRows.length}
            singleGroup={singleGroup}
            forceExpanded={forceExpanded}
          >
            <GroupedRows forceExpanded={forceExpanded} levels={restLevels} renderLeaf={renderLeaf} rows={groupRows} />
          </DisclosureGroup>
        );
      })}
    </>
  );
}

function DisclosureGroup({ label, detail, count, singleGroup, forceExpanded, children }: {
  label: string;
  detail: string | null;
  count: number;
  singleGroup: boolean;
  forceExpanded: boolean;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  // null = the reader has not toggled this group by hand yet, so it follows
  // the computed default (expanded when it is the only group at its level).
  const [manuallyOpen, setManuallyOpen] = useState<boolean | null>(null);
  const isOpen = forceExpanded || (manuallyOpen ?? singleGroup);

  return (
    <div className="grouped-rows__group">
      <button
        aria-expanded={isOpen}
        className="grouped-rows__header"
        onClick={() => setManuallyOpen(!isOpen)}
        onKeyDown={(event) => {
          // A native <button> already activates on Enter/Space in a real
          // browser, but jsdom does not synthesize that click — handle both
          // keys explicitly (and preventDefault, so a real browser never
          // double-toggles from its own native activation).
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            setManuallyOpen(!isOpen);
          }
        }}
        type="button"
      >
        <Icon name={isOpen ? 'chevron-down' : 'chevron-right'} size={14} />
        <span className="grouped-rows__label">{label}</span>
        {detail !== null && <span className="grouped-rows__detail">{detail}</span>}
        <span className="grouped-rows__count numeric">{t('grouping.count', { count })}</span>
      </button>
      {isOpen && <div className="grouped-rows__body">{children}</div>}
    </div>
  );
}
