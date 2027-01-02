-- Explicitly isolate chat and unread cursors from shared database change feeds; DELETE events cannot be RLS-filtered.
alter publication supabase_realtime drop table public.trip_chat_messages, public.trip_chat_read_cursors;

