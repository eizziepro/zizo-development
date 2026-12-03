import { useAuth } from '../context/AuthContext';
import { adminFetch } from '../lib/api';

export function useAuditLog() {
  const { user } = useAuth();

  const logAction = async (params: {
    action: string;
    tableName: string;
    recordId?: string | null;
    diff?: any;
  }) => {
    try {
      await adminFetch('/api/admin/audit', {
        method: 'POST',
        body: JSON.stringify({
          actor: user?.email || user?.full_name || 'unknown_staff',
          action: params.action,
          table_name: params.tableName,
          record_id: params.recordId || null,
          diff: params.diff || null,
        }),
      });
    } catch {
      // Non-blocking audit telemetry
    }
  };

  const logRevealPii = async (tableName: string, recordId: string, field: string) => {
    await logAction({
      action: 'REVEAL_PII',
      tableName,
      recordId,
      diff: { field, timestamp: new Date().toISOString() },
    });
  };

  return {
    logAction,
    logRevealPii,
  };
}
