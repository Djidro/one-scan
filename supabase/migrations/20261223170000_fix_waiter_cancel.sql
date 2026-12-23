-- Fix waiter cancel (Djidro 2026-12-23): auth waiter/owner update only had
-- column grant UPDATE(status), so writing cancel_reason/cancelled_at failed.
GRANT UPDATE (cancel_reason, cancelled_at) ON public.orders TO authenticated;
-- PIN-device RPC: unqualified cancel_reason in UPDATE was ambiguous
-- (parameter vs column) and raised at runtime. Qualify the column.
CREATE OR REPLACE FUNCTION public.waiter_update_order_status(session_hash text,oid uuid,new_status text,cancel_reason text DEFAULT '')
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE s public.restaurant_staff; o public.orders;
BEGIN
 s:=public.waiter_device_staff(session_hash);
 IF new_status NOT IN ('Ready','Completed','Cancelled') THEN RAISE EXCEPTION 'Not allowed'; END IF;
 SELECT * INTO o FROM public.orders WHERE id=oid FOR UPDATE;
 IF NOT FOUND OR o.restaurant_id<>s.restaurant_id THEN RAISE EXCEPTION 'Order not found'; END IF;
 IF new_status='Cancelled' AND length(trim(coalesce(cancel_reason,'')))<3 THEN RAISE EXCEPTION 'Write a cancel reason'; END IF;
 UPDATE public.orders SET status=new_status,
  cancel_reason=CASE WHEN new_status='Cancelled' THEN left(trim(cancel_reason),300) ELSE public.orders.cancel_reason END,
  cancelled_at=CASE WHEN new_status='Cancelled' THEN now() ELSE public.orders.cancelled_at END
 WHERE id=oid;
END $$;
REVOKE ALL ON FUNCTION public.waiter_update_order_status(text,uuid,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.waiter_update_order_status(text,uuid,text,text) TO anon,authenticated;
