import React, { useState, useEffect, useCallback } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { PageHeader } from '../components/untitledui/PageHeader';
import { DataTable } from '../components/common/DataTable';
import { Badge } from '../components/untitledui/Badge';
import { Modal } from '../components/untitledui/Modal';
import { RowActionsMenu } from '../components/common/RowActionsMenu';
import { usePermissions } from '../hooks/usePermissions';
import { ForbiddenPage } from './ForbiddenPage';
import { adminFetch } from '../lib/api';
import type { AuditLogEntry } from '../types';

export const AuditLogPage: React.FC = () => {
  const { isOwner } = usePermissions();
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedLog, setSelectedLog] = useState<AuditLogEntry | null>(null);

  const fetchLogs = useCallback(async () => {
    try {
      const data = await adminFetch<{ logs: AuditLogEntry[] }>('/api/admin/audit');
      setLogs(data.logs || []);
    } catch (err) {
      console.error('Failed to load audit log:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isOwner) {
      fetchLogs();
    }
  }, [isOwner, fetchLogs]);

  const columns = React.useMemo<ColumnDef<AuditLogEntry>[]>(
    () => [
      {
        accessorKey: 'created_at',
        header: 'Timestamp',
        cell: ({ row }) => (
          <span className="font-mono text-xs text-[#5D5E5F] whitespace-nowrap">
            {new Date(row.original.created_at).toLocaleString('en-GB')}
          </span>
        ),
      },
      {
        accessorKey: 'actor',
        header: 'Staff Actor',
        cell: ({ row }) => (
          <span className="font-semibold text-xs text-[#17191A] whitespace-nowrap">{row.original.actor}</span>
        ),
      },
      {
        accessorKey: 'action',
        header: 'Action',
        cell: ({ row }) => {
          const act = row.original.action;
          const isAlert = act.includes('REVEAL') || act.includes('EXPORT') || act.includes('DELETE');
          return (
            <Badge variant={isAlert ? 'warning' : 'brand'} size="sm">
              {act}
            </Badge>
          );
        },
      },
      {
        accessorKey: 'table_name',
        header: 'Entity / Table',
        cell: ({ row }) => (
          <span className="font-mono text-xs text-[#5D5E5F] whitespace-nowrap">{row.original.table_name}</span>
        ),
      },
      {
        accessorKey: 'record_id',
        header: 'Record ID',
        cell: ({ row }) => (
          <span className="font-mono text-xs text-[#5D5E5F] whitespace-nowrap">{row.original.record_id || '—'}</span>
        ),
      },
      {
        id: 'actions',
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row }) => (
          <div className="text-right">
            <RowActionsMenu
              rowLabel={`log ${row.original.id}`}
              items={[
                {
                  id: 'inspect',
                  label: 'Inspect diff payload',
                  onClick: () => setSelectedLog(row.original),
                },
              ]}
            />
          </div>
        ),
      },
    ],
    []
  );

  if (!isOwner) {
    return <ForbiddenPage />;
  }

  return (
    <div className="space-y-6 text-left">
      <PageHeader
        title="Audit & Compliance Log"
        description="Append-only security registry tracking all staff actions, PII access, and database mutations."
      />

      <DataTable
        data={logs}
        columns={columns}
        isLoading={loading}
        searchPlaceholder="Search audit log by actor, action, table..."
        onRowClick={(row) => setSelectedLog(row)}
        emptyState={{
          title: 'No audit events recorded yet',
          description: 'Staff logins, edits, and data exports are logged automatically.',
        }}
      />

      <Modal
        isOpen={Boolean(selectedLog)}
        onClose={() => setSelectedLog(null)}
        title="Audit Log Payload Inspection"
        description={`Event ID: ${selectedLog?.id}`}
      >
        {selectedLog && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-3 p-3 rounded-[8px] bg-[#FAF9F6] border border-[#E1E0DD]">
              <div>
                <span className="text-[#5D5E5F] block">Staff Actor</span>
                <span className="font-semibold text-[#17191A]">{selectedLog.actor}</span>
              </div>
              <div>
                <span className="text-[#5D5E5F] block">Timestamp</span>
                <span className="font-mono text-[#17191A]">{new Date(selectedLog.created_at).toLocaleString()}</span>
              </div>
              <div>
                <span className="text-[#5D5E5F] block">Action Type</span>
                <span className="font-mono font-semibold text-[#17645F]">{selectedLog.action}</span>
              </div>
              <div>
                <span className="text-[#5D5E5F] block">Target Record</span>
                <span className="font-mono text-[#17191A]">
                  {selectedLog.table_name} / {selectedLog.record_id || 'N/A'}
                </span>
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="font-semibold text-[#17191A] block">JSON Mutation Diff</span>
              <pre className="p-3 rounded-[8px] bg-[#17191A] text-[#FAF9F6] font-mono overflow-x-auto text-[11px] leading-relaxed">
                {JSON.stringify(selectedLog.diff || {}, null, 2)}
              </pre>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
