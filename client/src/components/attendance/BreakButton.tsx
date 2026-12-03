import React, { useState, useEffect, useCallback } from 'react';
import { Coffee } from 'lucide-react';
import { api } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { AttendanceBreak } from '../../types/attendance';
import { Button } from '../ui/Button';

interface BreakStatusState {
  attendance_id: string | null;
  total_minutes: number;
  limit_minutes: number;
  break_exceeded: boolean;
  open_break: AttendanceBreak | null;
  breaks: AttendanceBreak[];
  within_window: boolean;
}

function formatMMSS(startIso: string, nowMs: number): string {
  const elapsedSecs = Math.max(0, Math.floor((nowMs - new Date(startIso).getTime()) / 1000));
  const mins = Math.floor(elapsedSecs / 60);
  const secs = elapsedSecs % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const BreakButton: React.FC = () => {
  const { user } = useAuth();
  const { success, warning, error: showError } = useToast();

  const [status, setStatus] = useState<BreakStatusState | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [busy, setBusy] = useState<boolean>(false);
  const [tick, setTick] = useState<number>(() => Date.now());

  const fetchStatus = useCallback(async () => {
    if (!user) return;
    try {
      const res = await api.get<BreakStatusState>('/attendance/break/status');
      if (res.success && res.data) {
        setStatus(res.data);
      }
    } catch {
      // Silent background refresh failure
    } finally {
      setLoading(false);
    }
  }, [user]);

  // Fetch on mount and poll every 60s
  useEffect(() => {
    fetchStatus();
    const poll = setInterval(fetchStatus, 60000);
    return () => clearInterval(poll);
  }, [fetchStatus]);

  // Live 1s timer tick while a break is open
  useEffect(() => {
    if (!status?.open_break) return;
    setTick(Date.now());
    const timer = setInterval(() => {
      setTick(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, [status?.open_break]);

  const handleApiError = (err: any) => {
    if (err?.code === 'NOT_CHECKED_IN') {
      showError('Please check in first');
    } else if (err?.code === 'BREAK_IN_PROGRESS') {
      showError('Close current break first');
    } else {
      showError(err?.message || 'Break action failed');
    }
  };

  const handleStartBreak = async () => {
    setBusy(true);
    try {
      const res = await api.post('/attendance/break/start');
      if (res.success) {
        await fetchStatus();
      } else {
        handleApiError(res);
      }
    } catch (err: any) {
      handleApiError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleEndBreak = async () => {
    setBusy(true);
    try {
      const res = await api.post<{
        break: AttendanceBreak;
        total_minutes: number;
        break_exceeded: boolean;
        limit_minutes: number;
      }>('/attendance/break/end');
      if (res.success && res.data) {
        const { total_minutes, break_exceeded } = res.data;
        if (break_exceeded) {
          warning(`Daily break exceeded 60 min (total ${total_minutes} min)`);
        } else {
          success(`Break ended — total ${total_minutes} min today`);
        }
        await fetchStatus();
      } else {
        handleApiError(res);
      }
    } catch (err: any) {
      handleApiError(err);
    } finally {
      setBusy(false);
    }
  };

  const totalMinutes = status?.total_minutes ?? 0;
  const limitMinutes = status?.limit_minutes ?? 60;
  const breakExceeded = status?.break_exceeded ?? false;

  return (
    <div className="flex flex-col items-start gap-1">
      {loading && !status ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled
          leftIcon={<Coffee className="w-4 h-4" />}
          aria-label="Loading break status"
          title="Loading break status"
        >
          Break
        </Button>
      ) : !status || status.attendance_id === null ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled
          leftIcon={<Coffee className="w-4 h-4" />}
          aria-label="Break unavailable until checked in"
          title="Check in first"
        >
          Break
        </Button>
      ) : status.open_break ? (
        <Button
          type="button"
          variant="danger"
          size="sm"
          isLoading={busy}
          disabled={busy}
          onClick={handleEndBreak}
          leftIcon={<Coffee className="w-4 h-4" />}
          aria-label="End current break"
        >
          {`End Break (${formatMMSS(status.open_break.start_at, tick)})`}
        </Button>
      ) : !status.within_window ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled
          leftIcon={<Coffee className="w-4 h-4" />}
          aria-label="Break outside allowed window"
          title="Breaks allowed 10:15–17:30 IST"
        >
          Break (10:15–17:30)
        </Button>
      ) : (
        <Button
          type="button"
          variant="primary"
          size="sm"
          isLoading={busy}
          disabled={busy}
          onClick={handleStartBreak}
          leftIcon={<Coffee className="w-4 h-4" />}
          aria-label="Start break"
        >
          Start Break
        </Button>
      )}

      <span
        className={`text-[11px] font-mono leading-none ${
          breakExceeded ? 'text-rose-400 font-semibold' : 'text-slate-400'
        }`}
      >
        Used: {totalMinutes}/{limitMinutes} min
      </span>
    </div>
  );
};
