import {
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type RowSelectionState,
  type SortingState,
} from '@tanstack/react-table';
import { ArrowDown, ArrowUp, ArrowUpDown, Search, X } from 'lucide-react';
import { useId, useMemo, useState, type ReactNode } from 'react';
import { cn } from '../../lib/utils.js';
import { Button } from './button.js';
import { Checkbox } from './checkbox.js';
import { Input } from './input.js';
import { EmptyState } from './states.js';

export type DataTableDensity = 'comfortable' | 'compact';

export interface DataTableProps<TData extends { id: string }> {
  data: TData[];
  columns: ColumnDef<TData>[];
  caption: string;
  searchPlaceholder?: string;
  searchLabel?: string;
  filterSlot?: ReactNode;
  totalCount?: number;
  activeFiltersCount?: number;
  onResetAllFilters?: () => void;
  defaultDensity?: DataTableDensity;
  enableDensityToggle?: boolean;
  stickyHeader?: boolean;
  initialSorting?: SortingState;
  enableRowSelection?: boolean;
  bulkActions?: (selectedRows: TData[], clearSelection: () => void) => ReactNode;
  renderMobileCard: (
    row: TData,
    options: { selected: boolean; toggleSelect: () => void },
  ) => ReactNode;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: ReactNode;
  className?: string;
}

/**
 * Reusable dense-yet-readable Coordinator & Admin DataTable:
 * - Search (with explicit `id`/`name`) + optional filter controls
 * - Row density toggle (`Comfortable` / `Compact`, high-contrast active chip)
 * - Document-level primary scroll with sticky `<thead>` (zero nested vertical scrollbar)
 * - Accessible sortable headers (`aria-sort`) + mobile `< lg` sort selector
 * - Multi-row selection with indeterminate header checkbox, scope clarity, & explicit bulk bar
 * - True CSS responsive fallback: crisp `<table>` on `lg+`, stacked zero-overflow cards `< lg`
 * - Note: Stages 5–7 will layer server-side pagination, sorting, filtering, and query-scoped
 *   selection (`docs/UI_FOUNDATION.md`) over this shared presentation contract.
 */
export function DataTable<TData extends { id: string }>({
  data,
  columns,
  caption,
  searchPlaceholder = 'Search by roll number or name...',
  searchLabel = 'Search table records',
  filterSlot,
  totalCount,
  activeFiltersCount = 0,
  onResetAllFilters,
  defaultDensity = 'comfortable',
  enableDensityToggle = true,
  stickyHeader = true,
  initialSorting = [],
  enableRowSelection = false,
  bulkActions,
  renderMobileCard,
  emptyTitle = 'No matching records',
  emptyDescription = 'Try adjusting your search or status filter.',
  emptyAction,
  className,
}: DataTableProps<TData>) {
  const [sorting, setSorting] = useState<SortingState>(initialSorting);
  const [globalFilter, setGlobalFilter] = useState('');
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [density, setDensity] = useState<DataTableDensity>(defaultDensity);
  const searchInputId = useId();
  const mobileSortId = useId();

  const mergedColumns = useMemo<ColumnDef<TData>[]>(() => {
    if (!enableRowSelection) return columns;
    const selectCol: ColumnDef<TData> = {
      id: '__select',
      enableSorting: false,
      header: ({ table }) => {
        const allSelected = table.getIsAllPageRowsSelected();
        const someSelected = table.getIsSomePageRowsSelected();
        return (
          <Checkbox
            aria-label="Select all visible rows"
            checked={allSelected ? true : someSelected ? 'indeterminate' : false}
            onCheckedChange={(value) => table.toggleAllPageRowsSelected(value === true)}
          />
        );
      },
      cell: ({ row }) => (
        <Checkbox
          aria-label={`Select row ${row.original.id}`}
          checked={row.getIsSelected()}
          onCheckedChange={(value) => row.toggleSelected(value === true)}
        />
      ),
    };
    return [selectCol, ...columns];
  }, [columns, enableRowSelection]);

  // eslint-disable-next-line react-hooks/incompatible-library
  const table = useReactTable({
    data,
    columns: mergedColumns,
    getRowId: (row) => row.id,
    state: { sorting, globalFilter, rowSelection },
    onSortingChange: setSorting,
    onGlobalFilterChange: setGlobalFilter,
    onRowSelectionChange: setRowSelection,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    enableRowSelection,
  });

  const rows = table.getRowModel().rows;
  const selectedRows = table.getSelectedRowModel().rows.map((r) => r.original);
  const selectedVisibleCount = rows.filter((r) => r.getIsSelected()).length;
  const selectedOutsideCount = selectedRows.length - selectedVisibleCount;
  const allVisibleSelected = rows.length > 0 && selectedVisibleCount === rows.length;
  const someVisibleSelected = selectedVisibleCount > 0 && !allVisibleSelected;
  const denominator = totalCount ?? data.length;
  const denominatorLabel = denominator === 1 ? 'record' : 'records';
  const hasSearch = Boolean(globalFilter.trim());
  const hasExternalFilters = activeFiltersCount > 0;
  const clearSelection = () => setRowSelection({});
  const sortableCols = table
    .getAllLeafColumns()
    .filter((col) => col.id !== '__select' && col.getCanSort());
  const activeSort = sorting[0];

  const handleResetEmpty = () => {
    setGlobalFilter('');
    onResetAllFilters?.();
  };

  const selectAllMatching = () => {
    const next: RowSelectionState = { ...rowSelection };
    for (const r of rows) {
      next[r.id] = true;
    }
    setRowSelection(next);
  };

  return (
    <div className={cn('space-y-3', className)}>
      {/* Toolbar */}
      <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-1 flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <div className="relative w-full sm:max-w-xs sm:flex-1 sm:min-w-[210px]">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-civic-subtle-text"
              aria-hidden="true"
            />
            <Input
              id={searchInputId}
              name={`${searchInputId}-search`}
              type="search"
              value={globalFilter}
              onChange={(e) => setGlobalFilter(e.target.value)}
              placeholder={searchPlaceholder}
              aria-label={searchLabel}
              className="pl-9 pr-8"
            />
            {globalFilter ? (
              <button
                type="button"
                onClick={() => setGlobalFilter('')}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-civic-subtle-text hover:bg-slate-100 hover:text-civic-ink"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            ) : null}
          </div>
          {filterSlot ? (
            <div className="flex flex-wrap items-center gap-2">{filterSlot}</div>
          ) : null}
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 sm:justify-start lg:justify-end">
          {enableDensityToggle ? (
            <div
              role="group"
              aria-label="Row density"
              className="hidden items-center rounded-md border border-civic-border-soft bg-civic-surface-subtle p-0.5 lg:inline-flex"
            >
              {(['comfortable', 'compact'] as const).map((level) => (
                <button
                  key={level}
                  type="button"
                  aria-pressed={density === level}
                  onClick={() => setDensity(level)}
                  className={cn(
                    'rounded px-2.5 py-1 text-[11.5px] font-semibold capitalize transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-civic-sapphire',
                    density === level
                      ? 'bg-civic-teal text-white shadow-xs'
                      : 'text-civic-muted hover:bg-slate-200/70 hover:text-civic-ink',
                  )}
                >
                  {level}
                </button>
              ))}
            </div>
          ) : null}
          <p className="text-xs font-medium text-civic-subtle-text tabular-nums whitespace-nowrap">
            Showing {rows.length} of {denominator} {denominatorLabel}
          </p>
        </div>
      </div>

      {/* Explicit Bulk Action Bar */}
      {enableRowSelection && selectedRows.length > 0 ? (
        <div
          role="region"
          aria-label="Selected rows bulk actions"
          className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-civic-sapphire/40 bg-civic-sapphire-soft px-3.5 py-2.5"
        >
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <p className="text-xs font-bold text-civic-sapphire-dark tabular-nums">
              {selectedRows.length} {selectedRows.length === 1 ? 'record' : 'records'} selected
              {selectedOutsideCount > 0 ? (
                <span className="ml-1.5 font-medium text-civic-muted">
                  ({selectedOutsideCount} outside current filter)
                </span>
              ) : null}
            </p>
            {!allVisibleSelected && rows.length > 1 ? (
              <button
                type="button"
                onClick={selectAllMatching}
                className="text-xs font-semibold text-civic-sapphire-dark underline underline-offset-2 hover:text-civic-teal focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-civic-sapphire"
              >
                Select all {rows.length} matching
              </button>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {bulkActions ? bulkActions(selectedRows, clearSelection) : null}
            <Button size="sm" variant="secondary" onClick={clearSelection}>
              Clear Selection
            </Button>
          </div>
        </div>
      ) : null}

      {rows.length === 0 ? (
        <EmptyState
          title={emptyTitle}
          description={emptyDescription}
          action={
            hasSearch || hasExternalFilters ? (
              <Button variant="secondary" size="sm" onClick={handleResetEmpty}>
                {hasExternalFilters ? 'Clear Filters & Search' : 'Reset Search'}
              </Button>
            ) : (
              emptyAction
            )
          }
        />
      ) : (
        <>
          {/* Desktop / Wide-Tablet Table (document scroll = zero nested vertical scrollbar) */}
          <div className="hidden rounded-lg border border-civic-border-soft bg-white lg:block lg:overflow-x-auto xl:overflow-visible">
            <table className="w-full border-separate border-spacing-0 text-left text-[13px]">
              <caption className="sr-only">{caption}</caption>
              <thead>
                {table.getHeaderGroups().map((headerGroup) => (
                  <tr key={headerGroup.id}>
                    {headerGroup.headers.map((header) => {
                      const canSort = header.column.getCanSort();
                      const sortDir = header.column.getIsSorted();
                      return (
                        <th
                          key={header.id}
                          scope="col"
                          aria-sort={
                            sortDir === 'asc'
                              ? 'ascending'
                              : sortDir === 'desc'
                                ? 'descending'
                                : canSort
                                  ? 'none'
                                  : undefined
                          }
                          className={cn(
                            'border-b border-civic-border-soft bg-civic-surface-subtle text-[12px] font-bold tracking-[0.01em] text-civic-muted whitespace-nowrap first:rounded-tl-lg last:rounded-tr-lg',
                            stickyHeader && 'xl:sticky xl:top-[var(--shell-top-offset,0px)] xl:z-10',
                            density === 'compact' ? 'px-3 py-1.5' : 'px-3.5 py-2',
                            header.id === '__select' && 'w-10 px-3',
                          )}
                        >
                          {header.isPlaceholder ? null : canSort ? (
                            <button
                              type="button"
                              onClick={header.column.getToggleSortingHandler()}
                              className="inline-flex items-center gap-1 rounded py-0.5 hover:text-civic-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-civic-sapphire"
                            >
                              {flexRender(
                                header.column.columnDef.header,
                                header.getContext(),
                              )}
                              {sortDir === 'asc' ? (
                                <ArrowUp className="h-3.5 w-3.5 text-civic-sapphire" aria-hidden="true" />
                              ) : sortDir === 'desc' ? (
                                <ArrowDown className="h-3.5 w-3.5 text-civic-sapphire" aria-hidden="true" />
                              ) : (
                                <ArrowUpDown className="h-3 w-3 opacity-50" aria-hidden="true" />
                              )}
                            </button>
                          ) : (
                            flexRender(
                              header.column.columnDef.header,
                              header.getContext(),
                            )
                          )}
                        </th>
                      );
                    })}
                  </tr>
                ))}
              </thead>
              <tbody>
                {rows.map((row, rowIndex) => {
                  const isLast = rowIndex === rows.length - 1;
                  return (
                    <tr
                      key={row.id}
                      data-state={row.getIsSelected() ? 'selected' : undefined}
                      className={cn(
                        'transition-colors hover:bg-slate-50/90',
                        row.getIsSelected() && 'bg-civic-sapphire-soft/50',
                      )}
                    >
                      {row.getVisibleCells().map((cell) => (
                        <td
                          key={cell.id}
                          className={cn(
                            'align-middle text-civic-ink',
                            !isLast && 'border-b border-civic-border-hairline',
                            isLast && 'first:rounded-bl-lg last:rounded-br-lg',
                            density === 'compact' ? 'px-3 py-1.5 text-[12.5px]' : 'px-3.5 py-2',
                            cell.column.id === '__select' && 'w-10 px-3',
                          )}
                        >
                          {flexRender(
                            cell.column.columnDef.cell,
                            cell.getContext(),
                          )}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile & Tablet Card Controls + Stacked Cards (zero horizontal scroll) */}
          <div className="space-y-2.5 lg:hidden">
            {enableRowSelection || sortableCols.length > 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-civic-border-soft bg-civic-surface-subtle px-3 py-2">
                {enableRowSelection ? (
                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-civic-ink">
                    <Checkbox
                      aria-label="Select all visible cards"
                      checked={
                        allVisibleSelected
                          ? true
                          : someVisibleSelected
                            ? 'indeterminate'
                            : false
                      }
                      onCheckedChange={(value) => {
                        if (value === true) {
                          selectAllMatching();
                        } else {
                          const next: RowSelectionState = { ...rowSelection };
                          for (const r of rows) {
                            delete next[r.id];
                          }
                          setRowSelection(next);
                        }
                      }}
                    />
                    <span>Select all ({rows.length})</span>
                  </label>
                ) : (
                  <span />
                )}

                {sortableCols.length > 0 ? (
                  <div className="flex items-center gap-1.5">
                    <label
                      htmlFor={mobileSortId}
                      className="text-xs font-medium text-civic-subtle-text"
                    >
                      Sort
                    </label>
                    <select
                      id={mobileSortId}
                      name={`${mobileSortId}-sort`}
                      value={activeSort?.id ?? ''}
                      onChange={(e) => {
                        const colId = e.target.value;
                        if (!colId) {
                          setSorting([]);
                        } else {
                          setSorting([{ id: colId, desc: activeSort?.desc ?? false }]);
                        }
                      }}
                      className="h-8 rounded-md border border-civic-border bg-white px-2 text-xs font-medium text-civic-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-civic-sapphire"
                    >
                      <option value="">Default order</option>
                      {sortableCols.map((col) => {
                        const label =
                          typeof col.columnDef.header === 'string'
                            ? col.columnDef.header
                            : col.id;
                        return (
                          <option key={col.id} value={col.id}>
                            {label}
                          </option>
                        );
                      })}
                    </select>
                    {activeSort ? (
                      <button
                        type="button"
                        aria-label={`Toggle sort direction (${activeSort.desc ? 'descending' : 'ascending'})`}
                        onClick={() =>
                          setSorting([{ id: activeSort.id, desc: !activeSort.desc }])
                        }
                        className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-civic-border bg-white text-civic-ink hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-civic-sapphire"
                      >
                        {activeSort.desc ? (
                          <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}

            {rows.map((row) => (
              <div key={row.id}>
                {renderMobileCard(row.original, {
                  selected: row.getIsSelected(),
                  toggleSelect: () => row.toggleSelected(!row.getIsSelected()),
                })}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
