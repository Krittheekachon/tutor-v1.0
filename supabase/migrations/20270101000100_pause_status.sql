-- หยุดเรียนชั่วคราวได้ทั้งระดับนักเรียนและคอร์ส โดยไม่ต้องกำหนดวันสิ้นสุด
alter table public.students add column if not exists paused_at timestamptz;
alter table public.courses add column if not exists paused_at timestamptz;

comment on column public.students.paused_at is 'เวลาเริ่มหยุดเรียนชั่วคราว (null = กำลังเรียนอยู่)';
comment on column public.courses.paused_at is 'เวลาเริ่มหยุดเรียนชั่วคราวของคอร์ส (null = เรียนตามปกติ)';
