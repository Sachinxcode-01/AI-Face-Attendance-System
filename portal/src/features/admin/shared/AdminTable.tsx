'use client';

import React, { useState, useMemo } from 'react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Search, RotateCcw, Download } from 'lucide-react';

export interface AdminColumn<T> {
  key: string;
  header: string;
  render: (row: T) => React.ReactNode;
  sortable?: boolean;
  sortValue?: (row: T) => string | number;
  align?: 'left' | 'right';
}

export interface AdminFilterConfig {
  key: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: Array<{ label: string; value: string }>;
}

interface AdminTableProps<T> {
  columns: AdminColumn<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  loading?: boolean;
  error?: string;
  emptyText?: string;
  search?: string;
  onSearch?: (value: string) => void;
  searchPlaceholder?: string;
  filters?: AdminFilterConfig[];
  onResetFilters?: () => void;
  total?: number;
  page?: number;
  limit?: number;
  onPageChange?: (page: number) => void;
  onLimitChange?: (limit: number) => void;
  selectable?: boolean;
  selectedIds?: string[];
  onSelectionChange?: (ids: string[]) => void;
  bulkActions?: React.ReactNode;
  onExport?: () => void;
  exportLabel?: string;
}

export function AdminTable<T>({
  columns,
  rows,
  rowKey,
  loading = false,
  error = '',
  emptyText = 'No records found.',
  search,
  onSearch,
  searchPlaceholder = 'Search records...',
  filters = [],
  onResetFilters,
  total,
  page = 1,
  limit = 25,
  onPageChange,
  onLimitChange,
  selectable = false,
  selectedIds = [],
  onSelectionChange,
  bulkActions,
  onExport,
  exportLabel = 'Export CSV',
}: AdminTableProps<T>) {
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  const sortedRows = useMemo(() => {
    if (!sortKey) return rows;
    const col = columns.find((c) => c.key === sortKey);
    if (!col?.sortValue) return rows;
    return [...rows].sort((a, b) => {
      const va = col.sortValue!(a);
      const vb = col.sortValue!(b);
      if (va === vb) return 0;
      return sortDir === 'asc' ? (va > vb ? 1 : -1) : (va < vb ? 1 : -1);
    });
  }, [rows, columns, sortKey, sortDir]);

  const toggleSort = (key: string) => {
    if (sortKey === key) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortKey(key);
      setSortDir('asc');
    }
  };

  const allSelected = sortedRows.length > 0 && sortedRows.every((r) => selectedIds.includes(rowKey(r)));
  const toggleAll = (checked: boolean) => {
    if (!onSelectionChange) return;
    if (checked) {
      const keys = sortedRows.map(rowKey);
      onSelectionChange(Array.from(new Set([...selectedIds, ...keys])));
    } else {
      const pageKeys = new Set(sortedRows.map(rowKey));
      onSelectionChange(selectedIds.filter((id) => !pageKeys.has(id)));
    }
  };

  const totalRecords = total ?? rows.length;
  const totalPages = Math.max(1, Math.ceil(totalRecords / limit));

  return (
    <div className="space-y-4">
      {(onSearch || filters.length > 0 || onExport || (selectable && selectedIds.length > 0)) && (
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-3">
            {onSearch && (
              <div className="flex items-center gap-2 flex-1 min-w-[220px]">
                <Search className="h-4 w-4 text-faint shrink-0" />
                <input
                  value={search ?? ''}
                  onChange={(e) => {
                    onSearch(e.target.value);
                    onPageChange?.(1);
                  }}
                  placeholder={searchPlaceholder}
                  className="w-full rounded-[6px] border border-[var(--hairline)] bg-bg1 px-3 py-2 text-base sm:text-xs text-white focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent/40"
                />
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2">
              {filters.map((f) => (
                <select
                  key={f.key}
                  aria-label={f.label}
                  value={f.value}
                  onChange={(e) => {
                    f.onChange(e.target.value);
                    onPageChange?.(1);
                  }}
                  className="rounded-[6px] border border-[var(--hairline)] bg-bg1 px-3 py-2 text-base sm:text-xs text-white focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent/40"
                >
                  {f.options.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </select>
              ))}
              {onResetFilters && (
                <Button variant="ghost" onClick={onResetFilters} title="Reset Filters">
                  <RotateCcw className="h-3.5 w-3.5" /> Reset
                </Button>
              )}
              {onExport && (
                <Button variant="secondary" onClick={onExport}>
                  <Download className="h-3.5 w-3.5" /> {exportLabel}
                </Button>
              )}
            </div>
          </div>
          {selectable && selectedIds.length > 0 && bulkActions && (
            <div className="mt-3 pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-mono text-accent">{selectedIds.length} record(s) selected</span>
              <div className="flex flex-wrap items-center gap-2">{bulkActions}</div>
            </div>
          )}
        </Card>
      )}

      {error && (
        <div role="alert" className="rounded-[6px] border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-300">
          {error}
        </div>
      )}

      <Card>
        <div className="overflow-x-auto">
          <table className="min-w-[680px] w-full text-left text-xs">
            <thead>
              <tr className="border-b border-white/10 text-faint font-mono uppercase">
                {selectable && (
                  <th className="py-3 px-2 w-8">
                    <input
                      type="checkbox"
                      aria-label="Select all rows"
                      checked={allSelected}
                      onChange={(e) => toggleAll(e.target.checked)}
                    />
                  </th>
                )}
                {columns.map((c) => {
                  const isSorted = sortKey === c.key;
                  const ariaSort = c.sortable
                    ? (isSorted ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none')
                    : undefined;
                  return (
                    <th
                      key={c.key}
                      aria-sort={ariaSort}
                      className={`py-3 px-3 ${c.align === 'right' ? 'text-right' : ''}`}
                    >
                      {c.sortable ? (
                        <button
                          type="button"
                          onClick={() => toggleSort(c.key)}
                          className={`inline-flex items-center gap-1 uppercase font-mono select-none hover:text-white focus:outline-none focus-visible:underline ${c.align === 'right' ? 'justify-end w-full' : ''}`}
                        >
                          <span>{c.header}</span>
                          {isSorted && <span className="text-accent" aria-hidden="true">{sortDir === 'asc' ? '↑' : '↓'}</span>}
                        </button>
                      ) : (
                        c.header
                      )}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {loading ? (
                <tr>
                  <td colSpan={columns.length + (selectable ? 1 : 0)} className="py-8 text-center text-faint">
                    Loading records...
                  </td>
                </tr>
              ) : sortedRows.length === 0 ? (
                <tr>
                  <td colSpan={columns.length + (selectable ? 1 : 0)} className="py-8 text-center text-faint">
                    {emptyText}
                  </td>
                </tr>
              ) : (
                sortedRows.map((row) => {
                  const id = rowKey(row);
                  return (
                    <tr key={id} className="hover:bg-white/[0.02]">
                      {selectable && (
                        <td className="py-3 px-2">
                          <input
                            type="checkbox"
                            aria-label={`Select row ${id}`}
                            checked={selectedIds.includes(id)}
                            onChange={(e) => {
                              if (!onSelectionChange) return;
                              onSelectionChange(
                                e.target.checked ? [...selectedIds, id] : selectedIds.filter((x) => x !== id)
                              );
                            }}
                          />
                        </td>
                      )}
                      {columns.map((c) => (
                        <td key={c.key} className={`py-3 px-3 ${c.align === 'right' ? 'text-right' : ''}`}>
                          {c.render(row)}
                        </td>
                      ))}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-3 text-xs text-faint">
          <span>
            Showing {sortedRows.length} of {totalRecords} record(s) • Page {page} of {totalPages}
          </span>
          <div className="flex items-center gap-2">
            {onLimitChange && (
              <select
                aria-label="Page size"
                value={limit}
                onChange={(e) => {
                  onLimitChange(Number(e.target.value));
                  onPageChange?.(1);
                }}
                className="rounded-[6px] border border-[var(--hairline)] bg-bg1 px-2 py-1 text-xs text-white focus:border-accent focus:outline-none"
              >
                {[10, 25, 50, 100].map((n) => (
                  <option key={n} value={n}>{n} / page</option>
                ))}
              </select>
            )}
            {onPageChange && (
              <>
                <Button variant="secondary" disabled={page <= 1} onClick={() => onPageChange(Math.max(1, page - 1))}>
                  Previous
                </Button>
                <Button variant="secondary" disabled={page >= totalPages} onClick={() => onPageChange(page + 1)}>
                  Next
                </Button>
              </>
            )}
          </div>
        </div>
      </Card>
    </div>
  );
}
