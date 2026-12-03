import React, { useState, useEffect, useCallback } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { PageHeader } from '../components/untitledui/PageHeader';
import { DataTable } from '../components/common/DataTable';
import { StatusBadge } from '../components/common/StatusBadge';
import { MaskedValue } from '../components/common/MaskedValue';
import { RowActionsMenu } from '../components/common/RowActionsMenu';
import { Button } from '../components/untitledui/Button';
import { ConfirmModal } from '../components/common/ConfirmModal';
import { useNotifications } from '../context/NotificationContext';
import { usePermissions } from '../hooks/usePermissions';
import { useAuditLog } from '../hooks/useAuditLog';
import { adminFetch } from '../lib/api';
import { Download01 } from '@untitledui/icons';
import type { Subscriber } from '../types';

export const SubscribersPage: React.FC = () => {
  const { toast } = useNotifications();
  const { isOwner, isCoordinator } = usePermissions();
  const { logAction } = useAuditLog();

  const [subscribers, setSubscribers] = useState<Subscriber[]>([]);
  const [loading, setLoading] = useState(true);
  const [subToDelete, setSubToDelete] = useState<Subscriber | null>(null);

  const fetchSubscribers = useCallback(async () => {
    try {
      const data = await adminFetch<{ subscribers: Subscriber[] }>('/api/admin/subscribers');
      setSubscribers(data.subscribers || []);
    } catch {
      toast('Load Failed', 'Could not load newsletter subscribers.', 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    fetchSubscribers();
  }, [fetchSubscribers]);

  const handleExportCsv = async () => {
    if (!isOwner && !isCoordinator) {
      toast('Unauthorized', 'Exporting subscriber records requires Owner or Coordinator role.', 'error');
      return;
    }

    await logAction({
      action: 'EXPORT_SUBSCRIBERS_CSV',
      tableName: 'subscribers',
      diff: { count: subscribers.length },
    });

    window.location.href = '/api/admin/subscribers/export';
    toast('Export Generated', 'Subscribers CSV downloaded and recorded in audit log.', 'success');
  };

  const handleUnsubscribe = async (id: string) => {
    try {
      await adminFetch(`/api/admin/subscribers/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'unsubscribed' }),
      });
      setSubscribers((prev) => prev.map((s) => (s.id === id ? { ...s, status: 'unsubscribed' } : s)));
      toast('Unsubscribed', 'Subscriber marked as unsubscribed.', 'info');
    } catch {
      toast('Update Failed', 'Could not update subscriber status.', 'error');
    }
  };

  const handleResendConfirm = async (id: string) => {
    try {
      await adminFetch(`/api/admin/subscribers/${id}/resend`, { method: 'POST' });
      toast('Sent', 'Confirmation email queued for delivery.', 'info');
    } catch {
      toast('Send Failed', 'Could not resend confirmation email.', 'error');
    }
  };

  const handleDelete = async () => {
    if (!subToDelete) return;
    try {
      await adminFetch(`/api/admin/subscribers/${subToDelete.id}`, { method: 'DELETE' });
      setSubscribers((prev) => prev.filter((s) => s.id !== subToDelete.id));
      toast('Deleted', 'Subscriber removed from database.', 'info');
    } catch {
      toast('Delete Failed', 'Could not delete subscriber.', 'error');
    } finally {
      setSubToDelete(null);
    }
  };

  const columns = React.useMemo<ColumnDef<Subscriber>[]>(
    () => [
      {
        id: 'select',
        header: ({ table }) => (
          <input
            type="checkbox"
            checked={table.getIsAllPageRowsSelected()}
            onChange={table.getToggleAllPageRowsSelectedHandler()}
            className="w-4 h-4 accent-[#17645F]"
            aria-label="Select all"
          />
        ),
        cell: ({ row }) => (
          <input
            type="checkbox"
            checked={row.getIsSelected()}
            onChange={row.getToggleSelectedHandler()}
            className="w-4 h-4 accent-[#17645F]"
            aria-label="Select row"
          />
        ),
      },
      {
        accessorKey: 'email',
        header: 'Subscriber Email',
        cell: ({ row }) => (
          <MaskedValue value={row.original.email} type="email" tableName="subscribers" recordId={row.original.id} />
        ),
      },
      {
        accessorKey: 'name',
        header: 'Name',
        cell: ({ row }) => (
          <span className="text-xs text-[#17191A] whitespace-nowrap">{row.original.name || <em className="text-[#969594]">None</em>}</span>
        ),
      },
      {
        accessorKey: 'status',
        header: 'Status',
        cell: ({ row }) => <StatusBadge status={row.original.status} />,
      },
      {
        accessorKey: 'source',
        header: 'Source',
        cell: ({ row }) => <span className="text-xs text-[#5D5E5F] whitespace-nowrap">{row.original.source || 'Website'}</span>,
      },
      {
        accessorKey: 'created_at',
        header: 'Subscribed Date',
        cell: ({ row }) => (
          <span className="font-mono text-[11px] text-[#5D5E5F] whitespace-nowrap">
            {new Date(row.original.created_at).toLocaleDateString('en-GB')}
          </span>
        ),
      },
      {
        id: 'actions',
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row }) => {
          const s = row.original;
          return (
            <div className="text-right">
              <RowActionsMenu
                rowLabel={`subscriber ${s.email}`}
                items={[
                  {
                    id: 'resend',
                    label: 'Resend confirmation email',
                    disabled: s.status === 'confirmed',
                    onClick: () => handleResendConfirm(s.id),
                  },
                  {
                    id: 'unsubscribe',
                    label: 'Unsubscribe',
                    disabled: s.status === 'unsubscribed',
                    onClick: () => handleUnsubscribe(s.id),
                  },
                  {
                    id: 'delete',
                    label: 'Delete subscriber',
                    destructive: true,
                    dividerAbove: true,
                    onClick: () => setSubToDelete(s),
                  },
                ]}
              />
            </div>
          );
        },
      },
    ],
    []
  );

  return (
    <div className="space-y-6 text-left">
      <PageHeader
        title="Newsletter Subscribers"
        description="Audience members subscribed to clinical newsletters and fertility updates."
        actions={
          (isOwner || isCoordinator) && (
            <Button
              onClick={handleExportCsv}
              variant="secondary"
              iconLeading={<Download01 className="w-4 h-4" />}
            >
              Export CSV
            </Button>
          )
        }
      />

      <DataTable
        data={subscribers}
        columns={columns}
        isLoading={loading}
        searchPlaceholder="Search subscribers..."
        emptyState={{
          title: 'No newsletter subscribers yet',
          description: 'Visitors who subscribe through your website footer will appear here.',
        }}
      />

      <ConfirmModal
        isOpen={Boolean(subToDelete)}
        onClose={() => setSubToDelete(null)}
        onConfirm={handleDelete}
        title="Delete Subscriber"
        description="Are you sure you want to delete this subscriber record?"
        confirmLabel="Delete Subscriber"
      />
    </div>
  );
};
