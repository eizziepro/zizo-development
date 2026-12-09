import React, { useState, useEffect, useCallback } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { PageHeader } from '../components/untitledui/PageHeader';
import { DataTable } from '../components/common/DataTable';
import { StatusBadge } from '../components/common/StatusBadge';
import { MaskedValue } from '../components/common/MaskedValue';
import { RowActionsMenu } from '../components/common/RowActionsMenu';
import { Avatar } from '../components/untitledui/Avatar';
import { Badge } from '../components/untitledui/Badge';
import { Button } from '../components/untitledui/Button';
import { Modal } from '../components/untitledui/Modal';
import { Drawer } from '../components/untitledui/Drawer';
import { Input } from '../components/untitledui/Input';
import { Textarea } from '../components/untitledui/Textarea';
import { Select } from '../components/untitledui/Select';
import { useNotifications } from '../context/NotificationContext';
import { usePermissions } from '../hooks/usePermissions';
import { adminFetch } from '../lib/api';
import { Plus, Calendar, List, Link01, Check, Edit01 } from '@untitledui/icons';
import type { Booking, BookingStatus } from '../types';

export const BookingsPage: React.FC = () => {
  const { toast } = useNotifications();
  const { isOwner } = usePermissions();

  const [bookings, setBookings] = useState<Booking[]>([]);
  const [consultationTypes, setConsultationTypes] = useState<Array<{ id: string; name: string; duration_min: number }>>([]);
  const [staffMembers, setStaffMembers] = useState<Array<{ id: string; full_name: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'upcoming' | 'past' | 'cancelled' | 'all'>('upcoming');
  const [viewMode, setViewMode] = useState<'list' | 'calendar'>('list');

  // Drawer & modal states
  const [selectedBooking, setSelectedBooking] = useState<Booking | null>(null);
  const [rescheduleModalOpen, setRescheduleModalOpen] = useState(false);
  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [actionReason, setActionReason] = useState('');
  const [notifyClient, setNotifyClient] = useState(true);
  const [newDate, setNewDate] = useState('');
  const [newTime, setNewTime] = useState('');

  // Editable fields inside Booking details drawer
  const [editMeetingUrl, setEditMeetingUrl] = useState('');
  const [editInternalNotes, setEditInternalNotes] = useState('');
  const [isEditingMeeting, setIsEditingMeeting] = useState(false);
  const [isEditingNotes, setIsEditingNotes] = useState(false);

  // Create booking drawer state
  const [createDrawerOpen, setCreateDrawerOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newAudience, setNewAudience] = useState('Intended Parent');
  const [newConsultationTypeId, setNewConsultationTypeId] = useState('');
  const [newCountry, setNewCountry] = useState('Nigeria');
  const [newAppointmentDate, setNewAppointmentDate] = useState(() => {
    const d = new Date(Date.now() + 86400000 * 2);
    return d.toISOString().split('T')[0];
  });
  const [newAppointmentTime, setNewAppointmentTime] = useState('10:00');
  const [newChannel, setNewChannel] = useState('Google Meet');
  const [newMeetingUrl, setNewMeetingUrl] = useState('');
  const [newStaffId, setNewStaffId] = useState('');
  const [newNote, setNewNote] = useState('');

  const fetchBookings = useCallback(async () => {
    try {
      const data = await adminFetch<{
        bookings: Booking[];
        consultationTypes?: Array<{ id: string; name: string; duration_min: number }>;
        staff?: Array<{ id: string; full_name: string }>;
      }>('/api/admin/bookings');
      setBookings(data.bookings || []);
      const cts = data.consultationTypes || [];
      setConsultationTypes(cts);
      if (cts.length > 0) {
        setNewConsultationTypeId((prev) => prev || cts[0].id);
      }
      const st = data.staff || [];
      setStaffMembers(st);
      if (st.length > 0) {
        setNewStaffId((prev) => prev || st[0].id);
      }
    } catch {
      toast('Load Failed', 'Could not load consultation bookings from database.', 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    fetchBookings();
  }, [fetchBookings]);

  const handleOpenBookingDetails = (b: Booking) => {
    setSelectedBooking(b);
    setEditMeetingUrl(b.meeting_url || '');
    setEditInternalNotes(b.internal_notes || '');
    setIsEditingMeeting(false);
    setIsEditingNotes(false);
  };

  const patchBooking = async (id: string, updates: Record<string, any>) => {
    await adminFetch(`/api/admin/bookings/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(updates),
    });
  };

  const handleSaveMeetingUrl = async () => {
    if (!selectedBooking) return;
    try {
      await patchBooking(selectedBooking.id, { meeting_url: editMeetingUrl.trim() || null });
      setBookings((prev) =>
        prev.map((b) => (b.id === selectedBooking.id ? { ...b, meeting_url: editMeetingUrl } : b))
      );
      setSelectedBooking((prev) => (prev ? { ...prev, meeting_url: editMeetingUrl } : null));
      setIsEditingMeeting(false);
      toast('Meeting Link Saved', 'Consultation meeting URL updated in database.', 'success');
    } catch {
      toast('Save Failed', 'Could not update meeting URL.', 'error');
    }
  };

  const handleSaveInternalNotes = async () => {
    if (!selectedBooking) return;
    try {
      await patchBooking(selectedBooking.id, { internal_notes: editInternalNotes });
      setBookings((prev) =>
        prev.map((b) => (b.id === selectedBooking.id ? { ...b, internal_notes: editInternalNotes } : b))
      );
      setSelectedBooking((prev) => (prev ? { ...prev, internal_notes: editInternalNotes } : null));
      setIsEditingNotes(false);
      toast('Notes Saved', 'Internal coordinator notes updated in database.', 'success');
    } catch {
      toast('Save Failed', 'Could not update internal notes.', 'error');
    }
  };

  // Filter bookings by active tab
  const now = new Date().toISOString();
  const tabCounts = {
    upcoming: bookings.filter((b) => b.status !== 'cancelled' && b.start_at >= now).length,
    past: bookings.filter((b) => b.status === 'completed' || (b.start_at < now && b.status !== 'cancelled')).length,
    cancelled: bookings.filter((b) => b.status === 'cancelled').length,
    all: bookings.length,
  };
  const filteredBookings = bookings.filter((b) => {
    if (activeTab === 'upcoming') return b.status !== 'cancelled' && b.start_at >= now;
    if (activeTab === 'past') return b.status === 'completed' || (b.start_at < now && b.status !== 'cancelled');
    if (activeTab === 'cancelled') return b.status === 'cancelled';
    return true;
  });

  const handleStatusChange = async (bookingId: string, newStatus: BookingStatus) => {
    try {
      await patchBooking(bookingId, { status: newStatus });
      setBookings((prev) =>
        prev.map((b) => (b.id === bookingId ? { ...b, status: newStatus } : b))
      );
      setSelectedBooking(null);
      toast('Status Updated', `Booking status changed to ${newStatus.replace('_', ' ')}.`, 'success');
    } catch {
      toast('Update Failed', 'Could not update booking status.', 'error');
    }
  };

  const handleReschedule = async () => {
    if (!selectedBooking || !newDate || !newTime) return;
    const startIso = new Date(`${newDate}T${newTime}:00Z`).toISOString();
    const durationMin = selectedBooking.consultation_type?.duration_min || 30;
    const endIso = new Date(new Date(startIso).getTime() + durationMin * 60000).toISOString();

    const conflict = bookings.find(
      (b) => b.id !== selectedBooking.id && b.start_at === startIso && b.status !== 'cancelled'
    );
    if (conflict) {
      toast('Booking Conflict (409)', 'The selected appointment slot is already reserved. Please select another time.', 'error');
      return;
    }

    try {
      await patchBooking(selectedBooking.id, { start_at: startIso, end_at: endIso });
      setBookings((prev) =>
        prev.map((b) => (b.id === selectedBooking.id ? { ...b, start_at: startIso, end_at: endIso } : b))
      );
      toast('Rescheduled', `Booking rescheduled to ${newDate} at ${newTime} (WAT).`, 'success');
      setRescheduleModalOpen(false);
      setSelectedBooking(null);
    } catch {
      toast('Reschedule Failed', 'Could not reschedule consultation.', 'error');
    }
  };

  const handleCancelBooking = async () => {
    if (!selectedBooking) return;
    await handleStatusChange(selectedBooking.id, 'cancelled');
    setCancelModalOpen(false);
  };

  const columns = React.useMemo<ColumnDef<Booking>[]>(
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
      accessorKey: 'name',
      header: 'Client',
      cell: ({ row }) => {
        const b = row.original;
        return (
          <div className="flex items-center gap-2.5 min-w-[170px]">
            <Avatar src={b.avatar_url} name={b.name} size="sm" />
            <div className="truncate max-w-[170px]">
              <p className="font-semibold text-sm text-[#17191A] truncate">{b.name}</p>
              <div className="space-y-0.5 whitespace-nowrap">
                <MaskedValue value={b.email} type="email" tableName="bookings" recordId={b.id} />
              </div>
            </div>
          </div>
        );
      },
    },
    {
      accessorKey: 'consultation_type',
      header: 'Consultation Type',
      cell: ({ row }) => (
        <div className="whitespace-nowrap">
          <span className="font-medium text-xs text-[#17191A] block">
            {row.original.consultation_type?.name || 'General Consultation'}
          </span>
          <span className="text-[11px] text-[#17645F] font-semibold">
            {row.original.consultation_type?.duration_min || 30} mins
          </span>
        </div>
      ),
    },
    {
      accessorKey: 'start_at',
      header: 'Date & Time',
      cell: ({ row }) => {
        const d = new Date(row.original.start_at);
        return (
          <div className="whitespace-nowrap" title="Time calculated in Africa/Lagos (WAT, UTC+1)">
            <p className="font-medium text-xs text-[#17191A]">
              {d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
            </p>
            <p className="text-[11px] font-mono text-[#5D5E5F]">
              {d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })} WAT
            </p>
          </div>
        );
      },
    },
    {
      accessorKey: 'channel',
      header: 'Channel',
      cell: ({ row }) => <Badge variant="gray" size="sm">{row.original.channel}</Badge>,
    },
    {
      accessorKey: 'status',
      header: 'Status',
      cell: ({ row }) => <StatusBadge status={row.original.status} />,
    },
    {
      accessorKey: 'assigned_staff',
      header: 'Assigned To',
      cell: ({ row }) => (
        <span className="text-xs text-[#5D5E5F] whitespace-nowrap">
          {row.original.assigned_staff?.full_name || 'Unassigned'}
        </span>
      ),
    },
    {
      id: 'actions',
      header: () => <span className="sr-only">Actions</span>,
      cell: ({ row }) => {
        const b = row.original;
        return (
          <div className="text-right">
            <RowActionsMenu
              rowLabel={`booking for ${b.name}`}
              items={[
                {
                  id: 'view',
                  label: 'View details',
                  onClick: () => handleOpenBookingDetails(b),
                },
                {
                  id: 'reschedule',
                  label: 'Reschedule',
                  onClick: () => {
                    setSelectedBooking(b);
                    setRescheduleModalOpen(true);
                  },
                },
                {
                  id: 'cancel',
                  label: 'Cancel booking',
                  onClick: () => {
                    setSelectedBooking(b);
                    setCancelModalOpen(true);
                  },
                },
                {
                  id: 'complete',
                  label: 'Mark completed',
                  onClick: () => handleStatusChange(b.id, 'completed'),
                },
                {
                  id: 'no-show',
                  label: 'Mark no-show',
                  onClick: () => handleStatusChange(b.id, 'no_show'),
                },
                {
                  id: 'copy-link',
                  label: 'Copy manage link',
                  onClick: () => {
                    navigator.clipboard.writeText(`https://zizo.com/book/manage/?token=sample-${b.id}`);
                    toast('Link Copied', 'Private booking manage URL copied to clipboard.', 'info');
                  },
                },
                ...(isOwner
                  ? [
                      {
                        id: 'delete',
                        label: 'Delete booking',
                        destructive: true,
                        dividerAbove: true,
                        onClick: async () => {
                          try {
                            await adminFetch(`/api/admin/bookings/${b.id}`, { method: 'DELETE' });
                            setBookings((prev) => prev.filter((item) => item.id !== b.id));
                            toast('Deleted', 'Booking record removed from database.', 'info');
                          } catch {
                            toast('Delete Failed', 'Could not delete booking.', 'error');
                          }
                        },
                      },
                    ]
                  : []),
              ]}
            />
          </div>
        );
      },
    },
  ], [isOwner]);

  return (
    <div className="space-y-6 text-left">
      <PageHeader
        title="Consultation Bookings"
        description="Review scheduled parent, surrogate, and donor conversations across global timezones."
        actions={
          <div className="flex items-center gap-3">
            <div className="flex items-center rounded-[8px] border border-[#E1E0DD] bg-white p-0.5 shadow-xs">
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={`p-1.5 rounded-[6px] text-xs font-medium transition-colors ${
                  viewMode === 'list'
                    ? 'bg-[#17645F] text-white'
                    : 'text-[#5D5E5F] hover:text-[#17191A]'
                }`}
                aria-label="List view"
              >
                <List className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('calendar')}
                className={`p-1.5 rounded-[6px] text-xs font-medium transition-colors ${
                  viewMode === 'calendar'
                    ? 'bg-[#17645F] text-white'
                    : 'text-[#5D5E5F] hover:text-[#17191A]'
                }`}
                aria-label="Calendar view"
              >
                <Calendar className="w-4 h-4" />
              </button>
            </div>

            <Button
              onClick={() => setCreateDrawerOpen(true)}
              iconLeading={<Plus className="w-4 h-4" />}
            >
              New Booking
            </Button>
          </div>
        }
      />

      {/* Tabs bar */}
      <div className="border-b border-[#E1E0DD] flex gap-4 text-sm font-medium">
        {(['upcoming', 'past', 'cancelled', 'all'] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setActiveTab(tab)}
            className={`pb-3 capitalize border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 ${
              activeTab === tab
                ? 'border-[#17645F] text-[#17645F] font-semibold'
                : 'border-transparent text-[#5D5E5F] hover:text-[#17191A]'
            }`}
          >
            <span>{tab}</span>
            <span
              className={`text-[11px] px-2 py-0.5 rounded-full font-semibold ${
                activeTab === tab
                  ? 'bg-[#17645F]/10 text-[#17645F]'
                  : 'bg-[#F2F1EE] text-[#5D5E5F]'
              }`}
            >
              {tabCounts[tab]}
            </span>
          </button>
        ))}
      </div>

      {viewMode === 'list' ? (
        <DataTable
          data={filteredBookings}
          columns={columns}
          isLoading={loading}
          searchPlaceholder="Search bookings by client, email, channel..."
          onRowClick={(row) => handleOpenBookingDetails(row)}
          emptyState={{
            title: 'No bookings found',
            description: `There are currently no ${activeTab} consultations.`,
            actionLabel: 'Schedule a booking',
            onAction: () => setCreateDrawerOpen(true),
          }}
        />
      ) : (
        /* Calendar view presentation */
        <div className="rounded-[10px] border border-[#E1E0DD] bg-white p-6 space-y-4 shadow-xs">
          <div className="flex items-center justify-between pb-4 border-b border-[#E1E0DD]">
            <h3 className="font-semibold text-base text-[#17191A]">Appointments Agenda</h3>
            <span className="text-xs text-[#5D5E5F] font-mono">Timezone: Africa/Lagos (WAT)</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredBookings.map((b) => (
              <div
                key={b.id}
                onClick={() => setSelectedBooking(b)}
                className="p-4 rounded-[8px] border border-[#E1E0DD] bg-[#FAF9F6] hover:border-[#17645F] transition-colors cursor-pointer space-y-2"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs text-[#17645F] font-semibold">
                    {new Date(b.start_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })} WAT
                  </span>
                  <StatusBadge status={b.status} />
                </div>
                <h4 className="font-semibold text-sm text-[#17191A]">{b.name}</h4>
                <p className="text-xs text-[#5D5E5F] line-clamp-1">{b.consultation_type?.name}</p>
                <div className="flex items-center justify-between pt-2 border-t border-[#E1E0DD] text-[11px] text-[#5D5E5F]">
                  <span>{b.channel}</span>
                  <span>{b.country}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Booking Details Drawer */}
      <Drawer
        isOpen={Boolean(selectedBooking && !rescheduleModalOpen && !cancelModalOpen)}
        onClose={() => setSelectedBooking(null)}
        title="Consultation Details"
        description={`Appointment record for ${selectedBooking?.name}`}
      >
        {selectedBooking && (
          <div className="space-y-6">
            <div className="p-4 rounded-[8px] bg-[#FAF9F6] border border-[#E1E0DD] space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs text-[#5D5E5F]">Status</span>
                <StatusBadge status={selectedBooking.status} />
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs text-[#5D5E5F]">Consultation</span>
                <span className="text-xs font-semibold text-[#17191A]">
                  {selectedBooking.consultation_type?.name}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs text-[#5D5E5F]">Date &amp; Time</span>
                <span className="text-xs font-mono font-medium text-[#17645F]">
                  {new Date(selectedBooking.start_at).toLocaleString('en-GB')} WAT
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs text-[#5D5E5F]">Channel</span>
                <Badge variant="gray" size="sm">{selectedBooking.channel}</Badge>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs text-[#5D5E5F]">Assigned Coordinator</span>
                <span className="text-xs font-semibold text-[#17191A]">
                  {selectedBooking.assigned_staff?.full_name || 'Chizaram Ata'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs text-[#5D5E5F]">Target Audience</span>
                <Badge variant="brand" size="sm">{selectedBooking.audience || 'Intended Parent'}</Badge>
              </div>
            </div>

            <div className="space-y-3">
              <h4 className="text-xs font-semibold text-[#8BB2AF] uppercase tracking-wider">
                Client Contact
              </h4>
              <div className="space-y-2">
                <div className="flex justify-between items-center text-xs">
                  <span className="text-[#5D5E5F]">Email</span>
                  <MaskedValue value={selectedBooking.email} type="email" tableName="bookings" recordId={selectedBooking.id} />
                </div>
                <div className="flex justify-between items-center text-xs">
                  <span className="text-[#5D5E5F]">Phone</span>
                  <MaskedValue value={selectedBooking.phone} type="phone" tableName="bookings" recordId={selectedBooking.id} />
                </div>
                <div className="flex justify-between items-center text-xs">
                  <span className="text-[#5D5E5F]">Location</span>
                  <span className="text-[#17191A] font-medium">{selectedBooking.country}</span>
                </div>
              </div>
            </div>

            {/* Virtual Meeting Link */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold text-[#8BB2AF] uppercase tracking-wider">
                  Virtual Meeting Link
                </h4>
                {!isEditingMeeting && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditMeetingUrl(selectedBooking.meeting_url || '');
                      setIsEditingMeeting(true);
                    }}
                    className="text-xs text-[#17645F] hover:underline font-medium inline-flex items-center gap-1"
                  >
                    <Edit01 className="w-3.5 h-3.5" />
                    <span>Edit Link</span>
                  </button>
                )}
              </div>

              {isEditingMeeting ? (
                <div className="space-y-2 p-3 bg-[#FAF9F6] rounded-[8px] border border-[#E1E0DD]">
                  <Input
                    label="Meeting URL or Room Access"
                    value={editMeetingUrl}
                    onChange={(e) => setEditMeetingUrl(e.target.value)}
                    placeholder="https://meet.google.com/..."
                  />
                  <div className="flex justify-end gap-2 pt-1">
                    <Button variant="secondary" size="sm" onClick={() => setIsEditingMeeting(false)}>
                      Cancel
                    </Button>
                    <Button variant="primary" size="sm" onClick={handleSaveMeetingUrl}>
                      Save Link
                    </Button>
                  </div>
                </div>
              ) : selectedBooking.meeting_url ? (
                <div className="p-3 rounded-[8px] bg-[#FAF9F6] border border-[#E1E0DD] flex items-center justify-between gap-2">
                  <a
                    href={selectedBooking.meeting_url}
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs text-[#17645F] font-mono hover:underline truncate"
                  >
                    {selectedBooking.meeting_url}
                  </a>
                  <div className="flex items-center gap-1 flex-shrink-0">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        navigator.clipboard.writeText(selectedBooking.meeting_url || '');
                        toast('Copied', 'Meeting URL copied to clipboard.', 'info');
                      }}
                    >
                      Copy
                    </Button>
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => window.open(selectedBooking.meeting_url || '', '_blank')}
                    >
                      Join Call
                    </Button>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-[#8E8F90] italic p-2.5 bg-[#FAF9F6] rounded-[8px] border border-dashed border-[#E1E0DD]">
                  No virtual meeting link attached yet. Click &quot;Edit Link&quot; above to set a Google Meet or Zoom link.
                </p>
              )}
            </div>

            {selectedBooking.note && (
              <div className="space-y-1.5">
                <h4 className="text-xs font-semibold text-[#8BB2AF] uppercase tracking-wider">
                  Client Intake Notes
                </h4>
                <p className="p-3 rounded-[8px] bg-[#FAF9F6] border border-[#E1E0DD] text-xs text-[#2E3031] leading-relaxed">
                  {selectedBooking.note}
                </p>
              </div>
            )}

            {/* Internal Staff Notes */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold text-[#8BB2AF] uppercase tracking-wider">
                  Internal Coordinator Notes
                </h4>
                {!isEditingNotes && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditInternalNotes(selectedBooking.internal_notes || '');
                      setIsEditingNotes(true);
                    }}
                    className="text-xs text-[#17645F] hover:underline font-medium inline-flex items-center gap-1"
                  >
                    <Edit01 className="w-3.5 h-3.5" />
                    <span>Edit Notes</span>
                  </button>
                )}
              </div>

              {isEditingNotes ? (
                <div className="space-y-2 p-3 bg-[#FAF9F6] rounded-[8px] border border-[#E1E0DD]">
                  <Textarea
                    label="Internal Clinical &amp; Scheduling Notes (Staff only)"
                    rows={3}
                    value={editInternalNotes}
                    onChange={(e) => setEditInternalNotes(e.target.value)}
                    placeholder="Candidate background, special requests, legal questions..."
                  />
                  <div className="flex justify-end gap-2 pt-1">
                    <Button variant="secondary" size="sm" onClick={() => setIsEditingNotes(false)}>
                      Cancel
                    </Button>
                    <Button variant="primary" size="sm" onClick={handleSaveInternalNotes}>
                      Save Notes
                    </Button>
                  </div>
                </div>
              ) : (
                <p className="p-3 rounded-[8px] bg-[#FAF9F6] border border-[#E1E0DD] text-xs text-[#2E3031] leading-relaxed">
                  {selectedBooking.internal_notes || 'No internal coordinator notes logged for this appointment.'}
                </p>
              )}
            </div>

            <div className="pt-4 border-t border-[#E1E0DD] flex flex-wrap gap-2">
              <Button
                variant="primary"
                size="sm"
                onClick={() => handleStatusChange(selectedBooking.id, 'completed')}
              >
                Mark Completed
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setRescheduleModalOpen(true)}
              >
                Reschedule
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => handleStatusChange(selectedBooking.id, 'no_show')}
              >
                Mark No-Show
              </Button>
              <Button
                variant="destructive"
                size="sm"
                onClick={() => setCancelModalOpen(true)}
              >
                Cancel Appointment
              </Button>
            </div>
          </div>
        )}
      </Drawer>

      {/* Reschedule Modal */}
      <Modal
        isOpen={rescheduleModalOpen}
        onClose={() => setRescheduleModalOpen(false)}
        title="Reschedule Consultation"
        description="Select a new available date and time slot in Africa/Lagos (WAT)."
        footer={
          <>
            <Button variant="secondary" onClick={() => setRescheduleModalOpen(false)}>
              Back
            </Button>
            <Button onClick={handleReschedule}>Confirm Reschedule</Button>
          </>
        }
      >
        <div className="space-y-4">
          <Input
            label="New Date"
            type="date"
            required
            value={newDate}
            onChange={(e) => setNewDate(e.target.value)}
          />
          <Input
            label="New Time (Africa/Lagos WAT)"
            type="time"
            required
            value={newTime}
            onChange={(e) => setNewTime(e.target.value)}
          />
          <Textarea
            label="Reason for Rescheduling"
            rows={2}
            value={actionReason}
            onChange={(e) => setActionReason(e.target.value)}
            placeholder="Clinical availability conflict..."
          />
          <label className="flex items-center gap-2 text-xs text-[#17191A] cursor-pointer">
            <input
              type="checkbox"
              checked={notifyClient}
              onChange={(e) => setNotifyClient(e.target.checked)}
              className="w-4 h-4 accent-[#17645F]"
            />
            <span>Dispatch automated update email to client</span>
          </label>
        </div>
      </Modal>

      {/* Cancel Modal */}
      <Modal
        isOpen={cancelModalOpen}
        onClose={() => setCancelModalOpen(false)}
        title="Cancel Consultation Appointment"
        description="Are you sure you want to cancel this booking?"
        footer={
          <>
            <Button variant="secondary" onClick={() => setCancelModalOpen(false)}>
              Keep Appointment
            </Button>
            <Button variant="destructive" onClick={handleCancelBooking}>
              Confirm Cancellation
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Textarea
            label="Cancellation Reason"
            rows={2}
            value={actionReason}
            onChange={(e) => setActionReason(e.target.value)}
            placeholder="Client request / medical conflict..."
          />
          <label className="flex items-center gap-2 text-xs text-[#17191A] cursor-pointer">
            <input
              type="checkbox"
              checked={notifyClient}
              onChange={(e) => setNotifyClient(e.target.checked)}
              className="w-4 h-4 accent-[#17645F]"
            />
            <span>Dispatch cancellation email to client</span>
          </label>
        </div>
      </Modal>

      {/* Create Booking Drawer */}
      <Drawer
        isOpen={createDrawerOpen}
        onClose={() => setCreateDrawerOpen(false)}
        title="Schedule Manual Consultation"
        description="Book a verified appointment for an intended parent, surrogate, or egg donor."
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const selType = consultationTypes.find((c) => c.id === newConsultationTypeId) || consultationTypes[0];
            if (!selType) {
              toast('Missing Consultation Type', 'Please add a consultation type first before creating a booking.', 'error');
              return;
            }
            const startIso = `${newAppointmentDate}T${newAppointmentTime}:00Z`;
            try {
              await adminFetch('/api/admin/bookings', {
                method: 'POST',
                body: JSON.stringify({
                  consultation_type_id: selType.id,
                  staff_id: newStaffId || undefined,
                  start_at: startIso,
                  name: newName,
                  email: newEmail,
                  phone: newPhone,
                  country: newCountry,
                  audience: newAudience,
                  channel: newChannel,
                  meeting_url: newMeetingUrl.trim() || null,
                  note: newNote.trim() || null,
                  internal_notes: 'Created manually by coordinator.',
                }),
              });
              toast('Booking Created', `Scheduled ${selType.name} for ${newName}.`, 'success');
              setCreateDrawerOpen(false);
              setNewName('');
              setNewEmail('');
              setNewPhone('');
              setNewMeetingUrl('');
              setNewNote('');
              fetchBookings();
            } catch (err: any) {
              toast('Save Failed', err.message || 'Could not schedule booking.', 'error');
            }
          }}
          className="space-y-4"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input label="Client Name" required value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Full Name" />
            <Select
              label="Audience Type"
              value={newAudience}
              onChange={(e) => setNewAudience(e.target.value)}
              options={[
                { value: 'Intended Parent', label: 'Intended Parent' },
                { value: 'Surrogate', label: 'Surrogate' },
                { value: 'Egg Donor', label: 'Egg Donor' },
                { value: 'General', label: 'General / Healthcare Partner' },
              ]}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input label="Client Email" type="email" required value={newEmail} onChange={(e) => setNewEmail(e.target.value)} placeholder="client@example.com" />
            <Input label="Phone Number" type="tel" required value={newPhone} onChange={(e) => setNewPhone(e.target.value)} placeholder="+234..." />
          </div>

          <Select
            label="Consultation Type"
            value={newConsultationTypeId}
            onChange={(e) => setNewConsultationTypeId(e.target.value)}
            options={
              consultationTypes.length > 0
                ? consultationTypes.map((c) => ({
                    value: c.id,
                    label: `${c.name} (${c.duration_min} min)`,
                  }))
                : [{ value: '', label: 'No active consultation types yet' }]
            }
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select
              label="Country / Region"
              value={newCountry}
              onChange={(e) => setNewCountry(e.target.value)}
              options={[
                { value: 'Nigeria', label: 'Nigeria (Domestic)' },
                { value: 'United Kingdom', label: 'United Kingdom' },
                { value: 'United States', label: 'United States' },
                { value: 'Canada', label: 'Canada' },
                { value: 'Ghana', label: 'Ghana' },
                { value: 'South Africa', label: 'South Africa' },
                { value: 'Germany', label: 'Germany' },
                { value: 'France', label: 'France' },
                { value: 'Ireland', label: 'Ireland' },
                { value: 'Netherlands', label: 'Netherlands' },
                { value: 'United Arab Emirates', label: 'United Arab Emirates' },
                { value: 'India', label: 'India' },
                { value: 'Singapore', label: 'Singapore' },
                { value: 'Australia', label: 'Australia' },
                { value: 'Other', label: 'Other Country' },
              ]}
            />
            <Select
              label="Assigned Coordinator"
              value={newStaffId}
              onChange={(e) => setNewStaffId(e.target.value)}
              options={staffMembers.map((s) => ({
                value: s.id,
                label: s.full_name,
              }))}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Appointment Date"
              type="date"
              required
              value={newAppointmentDate}
              onChange={(e) => setNewAppointmentDate(e.target.value)}
            />
            <Select
              label="Time Slot (WAT, UTC+1)"
              value={newAppointmentTime}
              onChange={(e) => setNewAppointmentTime(e.target.value)}
              options={[
                { value: '09:00', label: '09:00 AM WAT' },
                { value: '10:00', label: '10:00 AM WAT' },
                { value: '11:00', label: '11:00 AM WAT' },
                { value: '12:00', label: '12:00 PM WAT' },
                { value: '14:00', label: '02:00 PM WAT' },
                { value: '15:00', label: '03:00 PM WAT' },
                { value: '16:00', label: '04:00 PM WAT' },
                { value: '17:00', label: '05:00 PM WAT' },
              ]}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select
              label="Consultation Channel"
              value={newChannel}
              onChange={(e) => setNewChannel(e.target.value)}
              options={[
                { value: 'Google Meet', label: 'Google Meet' },
                { value: 'WhatsApp call', label: 'WhatsApp call' },
                { value: 'Phone call', label: 'Direct Phone call' },
              ]}
            />
            <Input
              label="Virtual Meeting Link (Optional)"
              value={newMeetingUrl}
              onChange={(e) => setNewMeetingUrl(e.target.value)}
              placeholder="https://meet.google.com/..."
            />
          </div>

          <Textarea
            label="Intake &amp; Clinical Background Notes"
            rows={2}
            value={newNote}
            onChange={(e) => setNewNote(e.target.value)}
            placeholder="Key discussion topics or medical history..."
          />

          <div className="pt-4 flex justify-end gap-3 border-t border-[#E1E0DD]">
            <Button variant="secondary" type="button" onClick={() => setCreateDrawerOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Confirm &amp; Schedule</Button>
          </div>
        </form>
      </Drawer>
    </div>
  );
};
