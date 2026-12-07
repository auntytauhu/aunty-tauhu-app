-- Order form: separate note for the rider (sent to Lalamove) and note for the kitchen ("notes").
-- Applied on top of submit_order() from lalamove.sql (migration "order_form_rider_note").
do $mig$
declare d text := pg_get_functiondef('public.submit_order'::regproc); a text; b text;
begin
  if position('v_rnote' in d) > 0 then return; end if; -- already applied
  a := $x$  v_notes text := btrim(coalesce(p->>'notes', ''));$x$;
  d := replace(d, a, a || E'\n' || $x$  v_rnote text := btrim(coalesce(p->>'riderNote', ''));$x$);
  a := $x$  if char_length(v_notes) > 300 then raise exception 'notes' using errcode = 'P0001'; end if;$x$;
  d := replace(d, a, a || E'\n' || $x$  if char_length(v_rnote) > 200 then raise exception 'rider_note' using errcode = 'P0001'; end if;$x$);
  a := $x$    v_delivery := jsonb_build_object('fee', 0, 'address', v_addr, 'feeTbc', true);
  end if;$x$;
  d := replace(d, a, a || E'\n' || $x$  if v_del and v_rnote <> '' then v_delivery := v_delivery || jsonb_build_object('note', v_rnote); end if;$x$);
  execute d;
end $mig$;
