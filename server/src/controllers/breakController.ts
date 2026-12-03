import { Response } from 'express';
import { AuthenticatedRequest } from '../middleware/auth.js';
import { dbStore } from '../db/store.js';
import { AttendanceRecord } from '../types/attendance.js';
import { getKolkataDateString, getKolkataTimeString } from '../utils/timezone.js';

const BREAK_WINDOW_START = '10:15'; // IST
const BREAK_WINDOW_END = '17:30'; // IST
const DAILY_BREAK_LIMIT_MINUTES = 60;

function minutesBetween(startISO: string, endISO: string): number {
  return Math.max(
    0,
    Math.round((new Date(endISO).getTime() - new Date(startISO).getTime()) / 60000)
  );
}

function getNowIstHHMM(): string {
  return getKolkataTimeString().slice(0, 5);
}

function isWithinBreakWindow(nowIstHHMM: string): boolean {
  return nowIstHHMM >= BREAK_WINDOW_START && nowIstHHMM <= BREAK_WINDOW_END;
}

export async function startBreak(req: AuthenticatedRequest, res: Response): Promise<void> {
  try {
    const profile = req.profile;
    if (!profile) {
      res.status(401).json({
        success: false,
        code: 'UNAUTHENTICATED',
        message: 'Authentication required',
      });
      return;
    }

    const _today: string = getKolkataDateString();
    const record: AttendanceRecord | null = await dbStore.getTodayAttendance(profile.id);

    if (!record || record.attendance_date !== _today) {
      res.status(400).json({
        success: false,
        code: 'NOT_CHECKED_IN',
        message: 'Check in first',
      });
      return;
    }

    if (record.check_out_time) {
      res.status(400).json({
        success: false,
        code: 'ALREADY_CHECKED_OUT',
        message: 'Cannot start a break after checking out',
      });
      return;
    }

    const nowIstHHMM = getNowIstHHMM();
    if (!isWithinBreakWindow(nowIstHHMM)) {
      res.status(400).json({
        success: false,
        code: 'OUTSIDE_BREAK_WINDOW',
        message: 'Breaks allowed 10:15–17:30 IST',
      });
      return;
    }

    if (dbStore.getOpenBreak(record.id)) {
      res.status(409).json({
        success: false,
        code: 'BREAK_IN_PROGRESS',
        message: 'Close current break first',
      });
      return;
    }

    const breakRow = await dbStore.insertBreak({
      attendance_id: record.id,
      start_at: new Date().toISOString(),
    });

    if (!breakRow) {
      res.status(500).json({
        success: false,
        code: 'BREAK_CREATE_FAILED',
        message: 'Failed to start break',
      });
      return;
    }

    res.status(200).json({
      success: true,
      data: breakRow,
    });
  } catch (error: any) {
    console.error('startBreak error:', error);
    res.status(500).json({
      success: false,
      code: 'BREAK_START_ERROR',
      message: error?.message || 'Failed to start break',
    });
  }
}

export async function endBreak(req: AuthenticatedRequest, res: Response): Promise<void> {
  try {
    const profile = req.profile;
    if (!profile) {
      res.status(401).json({
        success: false,
        code: 'UNAUTHENTICATED',
        message: 'Authentication required',
      });
      return;
    }

    const record: AttendanceRecord | null = await dbStore.getTodayAttendance(profile.id);
    if (!record) {
      res.status(400).json({
        success: false,
        code: 'NOT_CHECKED_IN',
        message: 'Check in first',
      });
      return;
    }

    const open = dbStore.getOpenBreak(record.id);
    if (!open) {
      res.status(400).json({
        success: false,
        code: 'NO_OPEN_BREAK',
        message: 'No active break found',
      });
      return;
    }

    const endIso = new Date().toISOString();
    // Safety: if a break crosses midnight IST, cap at 60 min to avoid runaway totals.
    const startDate = getKolkataDateString(open.start_at);
    const endDate = getKolkataDateString(endIso);
    let minutes = minutesBetween(open.start_at, endIso);
    if (startDate !== endDate) minutes = Math.min(minutes, 60);

    await dbStore.closeBreak(open.id, endIso, minutes);
    if (startDate !== endDate) {
      console.warn('[break] cross-day break capped:', { openId: open.id, minutes });
    }

    const total = dbStore.getTotalBreakMinutes(record.id);
    const exceeded = total > DAILY_BREAK_LIMIT_MINUTES;

    await dbStore.updateAttendanceFields(record.id, {
      break_minutes: total,
      break_exceeded: exceeded,
    });

    res.status(200).json({
      success: true,
      data: {
        break: { ...open, end_at: endIso, minutes },
        total_minutes: total,
        break_exceeded: exceeded,
        limit_minutes: DAILY_BREAK_LIMIT_MINUTES,
      },
    });
  } catch (error: any) {
    console.error('endBreak error:', error);
    res.status(500).json({
      success: false,
      code: 'BREAK_END_ERROR',
      message: error?.message || 'Failed to end break',
    });
  }
}

export async function getBreakStatus(req: AuthenticatedRequest, res: Response): Promise<void> {
  try {
    const profile = req.profile;
    if (!profile) {
      res.status(401).json({
        success: false,
        code: 'UNAUTHENTICATED',
        message: 'Authentication required',
      });
      return;
    }

    const record: AttendanceRecord | null = await dbStore.getTodayAttendance(profile.id);
    if (!record) {
      res.status(200).json({
        success: true,
        data: {
          attendance_id: null,
          total_minutes: 0,
          limit_minutes: DAILY_BREAK_LIMIT_MINUTES,
          break_exceeded: false,
          open_break: null,
          breaks: [],
          within_window: false,
        },
      });
      return;
    }

    res.status(200).json({
      success: true,
      data: {
        attendance_id: record.id,
        total_minutes: dbStore.getTotalBreakMinutes(record.id),
        limit_minutes: DAILY_BREAK_LIMIT_MINUTES,
        break_exceeded: record.break_exceeded ?? false,
        open_break: dbStore.getOpenBreak(record.id),
        breaks: dbStore.getBreaksByAttendance(record.id),
        within_window: isWithinBreakWindow(getNowIstHHMM()),
      },
    });
  } catch (error: any) {
    console.error('getBreakStatus error:', error);
    res.status(500).json({
      success: false,
      code: 'BREAK_STATUS_ERROR',
      message: error?.message || 'Failed to get break status',
    });
  }
}
