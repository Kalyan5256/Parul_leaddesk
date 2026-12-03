-- 006_break_and_halfday.sql
ALTER TABLE public.attendance_records
  ADD COLUMN IF NOT EXISTS break_minutes      integer     DEFAULT 0,
  ADD COLUMN IF NOT EXISTS break_exceeded     boolean     DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_half_day        boolean     DEFAULT false,
  ADD COLUMN IF NOT EXISTS half_day_reason    text,
  ADD COLUMN IF NOT EXISTS edit_count_login   integer     DEFAULT 0,
  ADD COLUMN IF NOT EXISTS edit_count_logout  integer     DEFAULT 0;

CREATE TABLE IF NOT EXISTS public.attendance_breaks (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  attendance_id  uuid NOT NULL REFERENCES public.attendance_records(id) ON DELETE CASCADE,
  start_at       timestamptz NOT NULL,
  end_at         timestamptz,
  minutes        integer DEFAULT 0,
  created_at     timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.attendance_edit_log (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  attendance_id  uuid NOT NULL REFERENCES public.attendance_records(id) ON DELETE CASCADE,
  field_changed  text NOT NULL,
  old_value      text,
  new_value      text,
  changed_by     uuid,
  outcome        text NOT NULL CHECK (outcome IN ('applied','blocked')),
  changed_at     timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_attendance_breaks_att
  ON public.attendance_breaks(attendance_id);
CREATE INDEX IF NOT EXISTS idx_edit_log_att
  ON public.attendance_edit_log(attendance_id);
