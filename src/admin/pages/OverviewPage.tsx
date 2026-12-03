import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { usePermissions } from '../hooks/usePermissions';
import { adminFetch } from '../lib/api';
import { Badge } from '../components/untitledui/Badge';
import { StatusBadge } from '../components/common/StatusBadge';
import {
  MessageDotsSquare,
  File02,
  Calendar,
  Star01,
  Clock,
  LayersThree01,
} from '@untitledui/icons';

interface OverviewData {
  counts: {
    bookings: number;
    newLeads: number;
    newInquiries: number;
    totalInquiries: number;
    pendingApplications: number;
    newApplications: number;
    pendingReviews: number;
    approvedReviews: number;
    posts: number;
    publishedPosts: number;
    subscribers: number;
    services: number;
  };
  upcomingBookings: Array<{
    id: string;
    name: string;
    type_name?: string;
    channel: string;
    start_at: string;
    status: string;
  }>;
  recentInquiries: Array<{
    id: string;
    name: string;
    type: string;
    country?: string;
    status: string;
    created_at: string;
  }>;
  recentApplications: Array<{
    id: string;
    name: string;
    kind: string;
    city?: string;
    status: string;
    created_at: string;
  }>;
}

export const OverviewPage: React.FC = () => {
  const { user } = useAuth();
  const { isEditor, isCoordinator } = usePermissions();
  const [data, setData] = useState<OverviewData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    adminFetch<OverviewData>('/api/admin/overview')
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => console.error('Failed to load overview:', err))
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const firstName = (user?.display_name || user?.full_name || 'Staff').split(' ')[0];

  const getTimeGreeting = () => {
    const hour = new Date().getHours();
    if (hour < 12) return 'Good morning';
    if (hour < 17) return 'Good afternoon';
    return 'Good evening';
  };

  const counts = data?.counts || {
    bookings: 0,
    newLeads: 0,
    newInquiries: 0,
    totalInquiries: 0,
    pendingApplications: 0,
    newApplications: 0,
    pendingReviews: 0,
    approvedReviews: 0,
    posts: 0,
    publishedPosts: 0,
    subscribers: 0,
    services: 0,
  };

  const recentActivity = [
    ...(data?.recentInquiries || []).map((i) => ({
      id: `inq-${i.id}`,
      action: `Inquiry (${i.type})`,
      detail: `${i.name}${i.country ? ` · ${i.country}` : ''}`,
      time: new Date(i.created_at).toLocaleDateString('en-GB'),
      ts: new Date(i.created_at).getTime(),
    })),
    ...(data?.recentApplications || []).map((a) => ({
      id: `app-${a.id}`,
      action: a.kind === 'egg_donor' ? 'Egg Donor Application' : 'Surrogate Application',
      detail: `${a.name}${a.city ? ` (${a.city})` : ''}`,
      time: new Date(a.created_at).toLocaleDateString('en-GB'),
      ts: new Date(a.created_at).getTime(),
    })),
  ]
    .sort((a, b) => b.ts - a.ts)
    .slice(0, 6);

  return (
    <div className="space-y-8 text-left">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-[#E1E0DD]">
        <div>
          <h1 className="greeting-title font-display text-3xl sm:text-4xl font-semibold text-[#17191A] tracking-tight">
            {getTimeGreeting()}, {firstName}
          </h1>
          <p className="text-sm text-[#5D5E5F] mt-1">
            Live clinical operations, content registry, and care coordination status.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="brand" size="md">
            Africa/Lagos (WAT, UTC+1)
          </Badge>
        </div>
      </div>

      {/* Metrics Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {!isEditor && (
          <Link
            to="/inquiries"
            className="p-5 rounded-[10px] border border-[#E1E0DD] bg-white hover:border-[#17645F] transition-all shadow-xs space-y-3 block"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#5D5E5F] uppercase tracking-wider">
                New Inquiries
              </span>
              <div className="w-8 h-8 rounded-full bg-[#E2ECEB] text-[#17645F] flex items-center justify-center">
                <MessageDotsSquare className="w-4 h-4" />
              </div>
            </div>
            <div className="flex items-baseline justify-between">
              <span className="text-3xl font-semibold text-[#17191A]">
                {loading ? '—' : counts.newInquiries}
              </span>
              <Badge variant="gray" size="sm">
                {counts.totalInquiries} total
              </Badge>
            </div>
          </Link>
        )}

        {!isEditor && (
          <Link
            to="/applications"
            className="p-5 rounded-[10px] border border-[#E1E0DD] bg-white hover:border-[#17645F] transition-all shadow-xs space-y-3 block"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#5D5E5F] uppercase tracking-wider">
                Pending Applications
              </span>
              <div className="w-8 h-8 rounded-full bg-[#E2ECEB] text-[#17645F] flex items-center justify-center">
                <File02 className="w-4 h-4" />
              </div>
            </div>
            <div className="flex items-baseline justify-between">
              <span className="text-3xl font-semibold text-[#17191A]">
                {loading ? '—' : counts.pendingApplications}
              </span>
              <Badge variant={counts.newApplications > 0 ? 'warning' : 'gray'} size="sm">
                {counts.newApplications} new
              </Badge>
            </div>
          </Link>
        )}

        {!isEditor && (
          <Link
            to="/bookings"
            className="p-5 rounded-[10px] border border-[#E1E0DD] bg-white hover:border-[#17645F] transition-all shadow-xs space-y-3 block"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#5D5E5F] uppercase tracking-wider">
                Active Bookings
              </span>
              <div className="w-8 h-8 rounded-full bg-[#E2ECEB] text-[#17645F] flex items-center justify-center">
                <Calendar className="w-4 h-4" />
              </div>
            </div>
            <div className="flex items-baseline justify-between">
              <span className="text-3xl font-semibold text-[#17191A]">
                {loading ? '—' : counts.bookings}
              </span>
              <span className="text-xs text-[#5D5E5F]">Scheduled</span>
            </div>
          </Link>
        )}

        {!isCoordinator ? (
          <Link
            to="/reviews"
            className="p-5 rounded-[10px] border border-[#E1E0DD] bg-white hover:border-[#17645F] transition-all shadow-xs space-y-3 block"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#5D5E5F] uppercase tracking-wider">
                Pending Reviews
              </span>
              <div className="w-8 h-8 rounded-full bg-[#E2ECEB] text-[#17645F] flex items-center justify-center">
                <Star01 className="w-4 h-4" />
              </div>
            </div>
            <div className="flex items-baseline justify-between">
              <span className="text-3xl font-semibold text-[#17191A]">
                {loading ? '—' : counts.pendingReviews}
              </span>
              <Badge variant={counts.pendingReviews > 0 ? 'warning' : 'success'} size="sm">
                {counts.approvedReviews} approved
              </Badge>
            </div>
          </Link>
        ) : (
          <Link
            to="/services"
            className="p-5 rounded-[10px] border border-[#E1E0DD] bg-white hover:border-[#17645F] transition-all shadow-xs space-y-3 block"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#5D5E5F] uppercase tracking-wider">
                Published Services
              </span>
              <div className="w-8 h-8 rounded-full bg-[#E2ECEB] text-[#17645F] flex items-center justify-center">
                <LayersThree01 className="w-4 h-4" />
              </div>
            </div>
            <div className="flex items-baseline justify-between">
              <span className="text-3xl font-semibold text-[#17191A]">
                {loading ? '—' : counts.services}
              </span>
              <span className="text-xs text-[#5D5E5F]">Live</span>
            </div>
          </Link>
        )}
      </div>

      {/* Upcoming Appointments & Recent Submissions */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 bg-white border border-[#E1E0DD] rounded-[10px] p-6 shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#17645F]" />
              <h3 className="font-semibold text-base text-[#17191A]">Upcoming Consultations</h3>
            </div>
            <Link to="/bookings" className="text-xs text-[#17645F] font-semibold hover:underline">
              View all
            </Link>
          </div>

          {loading ? (
            <p className="text-xs text-[#5D5E5F] py-6">Loading consultations...</p>
          ) : (data?.upcomingBookings || []).length === 0 ? (
            <div className="p-6 rounded-[8px] border border-dashed border-[#E1E0DD] text-center space-y-1">
              <p className="text-sm font-medium text-[#17191A]">No upcoming consultations yet</p>
              <p className="text-xs text-[#5D5E5F]">New bookings from your website will appear here automatically.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {data!.upcomingBookings.map((apt) => (
                <div
                  key={apt.id}
                  className="p-3.5 rounded-[8px] border border-[#E1E0DD] bg-[#FAF9F6] flex items-center justify-between"
                >
                  <div className="space-y-0.5">
                    <span className="font-mono text-xs font-semibold text-[#17645F]">
                      {new Date(apt.start_at).toLocaleString('en-GB', {
                        day: 'numeric',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}{' '}
                      WAT
                    </span>
                    <p className="text-sm font-semibold text-[#17191A]">{apt.name}</p>
                    <p className="text-xs text-[#5D5E5F]">
                      {apt.type_name || 'Consultation'} · {apt.channel}
                    </p>
                  </div>
                  <StatusBadge status={apt.status} />
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-6 bg-white border border-[#E1E0DD] rounded-[10px] p-6 shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold text-base text-[#17191A]">Recent Inquiries &amp; Applications</h3>
            <span className="text-xs text-[#5D5E5F]">{counts.subscribers} subscribers · {counts.publishedPosts} articles</span>
          </div>

          {loading ? (
            <p className="text-xs text-[#5D5E5F] py-6">Loading recent submissions...</p>
          ) : recentActivity.length === 0 ? (
            <div className="p-6 rounded-[8px] border border-dashed border-[#E1E0DD] text-center space-y-1">
              <p className="text-sm font-medium text-[#17191A]">No recent submissions yet</p>
              <p className="text-xs text-[#5D5E5F]">Website inquiries and surrogate/donor applications will stream here in real time.</p>
            </div>
          ) : (
            <div className="space-y-3.5">
              {recentActivity.map((act) => (
                <div key={act.id} className="flex items-start gap-3 text-xs pb-3 border-b border-[#E1E0DD] last:border-b-0">
                  <div className="w-2 h-2 rounded-full bg-[#17645F] mt-1.5 shrink-0" />
                  <div className="flex-1 space-y-0.5">
                    <p className="font-semibold text-[#17191A]">{act.action}</p>
                    <p className="text-[#5D5E5F]">{act.detail}</p>
                  </div>
                  <span className="font-mono text-[11px] text-[#969594]">{act.time}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
