-- Mark ready failed: cancel_reason parameter vs column ambiguous in UPDATE.
CREATE OR REPLACE FUNCTION public.waiter_update_order_status(session_hash text,oid uuid,new_status text,cancel_reason text DEFAULT '')
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
#variable_conflict use_variable
DECLARE s public.restaurant_staff; o public.orders; v_reason text:=trim(coalesce(cancel_reason,''));
BEGIN
 s:=public.waiter_device_staff(session_hash);
 IF new_status NOT IN ('Ready','Completed','Cancelled') THEN RAISE EXCEPTION 'Not allowed'; END IF;
 SELECT * INTO o FROM public.orders AS ord WHERE ord.id=oid FOR UPDATE;
 IF NOT FOUND OR o.restaurant_id<>s.restaurant_id THEN RAISE EXCEPTION 'Order not found'; END IF;
 IF new_status='Cancelled' AND length(v_reason)<3 THEN RAISE EXCEPTION 'Write a cancel reason'; END IF;
 UPDATE public.orders AS ord SET status=new_status,
  cancel_reason=CASE WHEN new_status='Cancelled' THEN left(v_reason,300) ELSE ord.cancel_reason END,
  cancelled_at=CASE WHEN new_status='Cancelled' THEN now() ELSE ord.cancelled_at END
 WHERE ord.id=oid;
END $$;
REVOKE ALL ON FUNCTION public.waiter_update_order_status(text,uuid,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.waiter_update_order_status(text,uuid,text,text) TO anon,authenticated;
