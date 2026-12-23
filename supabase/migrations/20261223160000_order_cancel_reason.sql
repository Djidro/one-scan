ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS cancel_reason text CHECK (cancel_reason IS NULL OR length(cancel_reason) BETWEEN 1 AND 300);
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS cancelled_at timestamptz;
DROP FUNCTION IF EXISTS public.get_order_status(uuid);
CREATE FUNCTION public.get_order_status(order_id uuid)
RETURNS TABLE(number bigint,status text,prep_minutes integer,accepted_at timestamptz,ready_at timestamptz,table_number text,total numeric,restaurant_name text,currency text,created_at timestamptz,cancel_reason text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT o.number,o.status,o.prep_minutes,o.accepted_at,o.ready_at,o.table_number,o.total,r.name,r.currency,o.created_at,o.cancel_reason
 FROM public.orders o JOIN public.restaurants r ON r.id=o.restaurant_id WHERE o.id=order_id; $$;
REVOKE ALL ON FUNCTION public.get_order_status(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_order_status(uuid) TO anon,authenticated,service_role;
DROP FUNCTION IF EXISTS public.waiter_update_order_status(text,uuid,text);
CREATE FUNCTION public.waiter_update_order_status(session_hash text,oid uuid,new_status text,cancel_reason text DEFAULT '')
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE s public.restaurant_staff; o public.orders;
BEGIN
 s:=public.waiter_device_staff(session_hash);
 IF new_status NOT IN ('Ready','Completed','Cancelled') THEN RAISE EXCEPTION 'Not allowed'; END IF;
 SELECT * INTO o FROM public.orders WHERE id=oid FOR UPDATE;
 IF NOT FOUND OR o.restaurant_id<>s.restaurant_id THEN RAISE EXCEPTION 'Order not found'; END IF;
 IF new_status='Cancelled' AND length(trim(coalesce(cancel_reason,'')))<3 THEN RAISE EXCEPTION 'Write a cancel reason'; END IF;
 UPDATE public.orders SET status=new_status,
  cancel_reason=CASE WHEN new_status='Cancelled' THEN left(trim(cancel_reason),300) ELSE cancel_reason END,
  cancelled_at=CASE WHEN new_status='Cancelled' THEN now() ELSE cancelled_at END
 WHERE id=oid;
END $$;
REVOKE ALL ON FUNCTION public.waiter_update_order_status(text,uuid,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.waiter_update_order_status(text,uuid,text,text) TO anon,authenticated;
