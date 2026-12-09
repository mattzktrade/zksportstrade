-- When an enquiry expires (staff or the past-event job), clear the next-action
-- due date so it cannot stay on Calls due now / follow-ups. Expire even when a
-- linked event has no date, as long as every dated event is in the past. One
-- failed deal no longer rolls back the rest of the job.

create or replace function public.admin_update_enquiry_pipeline(
  p_deal_id uuid,
  p_enquiry_stage text,
  p_enquiry_temperature text default null,
  p_owner_profile_id uuid default null,
  p_next_action text default null,
  p_next_action_due_at timestamptz default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_deal public.deals%rowtype;
  v_stage text;
  v_temperature text;
  v_next_action text;
  v_next_action_due_at timestamptz;
begin
  if not public.has_cms_permission('deals.manage') and not public.is_admin() then
    raise exception 'forbidden';
  end if;

  select * into v_deal
  from public.deals
  where id = p_deal_id
  for update;
  if not found then raise exception 'deal_not_found'; end if;

  if v_deal.stage not in ('draft', 'sourcing', 'proposal') then
    raise exception 'enquiry_already_converted';
  end if;

  if p_enquiry_stage not in (
    'new',
    'contacted',
    'responded',
    'sourcing_required',
    'sourcing_complete',
    'price_sent',
    'follow_up',
    'not_interested',
    'expired'
  ) then
    raise exception 'invalid_enquiry_stage:%', p_enquiry_stage;
  end if;

  if p_enquiry_temperature is not null
     and p_enquiry_temperature not in ('warm', 'cold') then
    raise exception 'invalid_enquiry_temperature:%', p_enquiry_temperature;
  end if;

  if p_owner_profile_id is not null and not exists (
    select 1 from public.profiles p
    where p.id = p_owner_profile_id and p.role in ('admin', 'finance', 'sales')
  ) then
    raise exception 'owner_not_found';
  end if;

  v_stage := public.enquiry_crm_to_deal_stage(p_enquiry_stage, v_deal.stage);
  v_temperature := coalesce(p_enquiry_temperature, v_deal.enquiry_temperature, 'warm');
  if v_deal.source in ('website', 'portal', 'referral') then
    v_temperature := 'warm';
  elsif p_enquiry_stage in ('responded', 'sourcing_required', 'sourcing_complete') then
    v_temperature := 'warm';
  end if;

  if p_enquiry_stage in ('expired', 'not_interested') then
    v_next_action := 'No further action';
    v_next_action_due_at := null;
  else
    v_next_action := nullif(btrim(p_next_action), '');
    v_next_action_due_at := p_next_action_due_at;
  end if;

  if p_enquiry_stage = 'expired' and p_enquiry_stage is distinct from v_deal.enquiry_stage then
    perform public.admin_release_deal_reservations(
      p_deal_id,
      'expired',
      'Reservation released because the enquiry expired'
    );
  end if;

  update public.deals
  set stage = v_stage,
      enquiry_stage = p_enquiry_stage,
      enquiry_temperature = v_temperature,
      owner_profile_id = p_owner_profile_id,
      next_action = v_next_action,
      next_action_due_at = v_next_action_due_at,
      updated_at = timezone('utc', now())
  where id = p_deal_id;

  insert into public.deal_activities (
    deal_id, actor_profile_id, action, summary, metadata
  ) values (
    p_deal_id,
    auth.uid(),
    case
      when p_enquiry_stage is distinct from v_deal.enquiry_stage then 'enquiry_stage_changed'
      else 'workflow_updated'
    end,
    case
      when p_enquiry_stage is distinct from v_deal.enquiry_stage then
        'Enquiry stage changed from '
        || public.enquiry_crm_stage_label(coalesce(v_deal.enquiry_stage, 'new'))
        || ' to '
        || public.enquiry_crm_stage_label(p_enquiry_stage)
      when v_temperature is distinct from v_deal.enquiry_temperature then
        'Enquiry marked ' || initcap(v_temperature)
      else 'Enquiry workflow details updated'
    end,
    jsonb_build_object(
      'previous_enquiry_stage', v_deal.enquiry_stage,
      'enquiry_stage', p_enquiry_stage,
      'previous_enquiry_temperature', v_deal.enquiry_temperature,
      'enquiry_temperature', v_temperature,
      'previous_stage', v_deal.stage,
      'stage', v_stage,
      'owner_profile_id', p_owner_profile_id,
      'next_action', v_next_action,
      'next_action_due_at', v_next_action_due_at
    )
  );
end;
$$;

create or replace function public.expire_past_event_enquiries()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today date := (current_timestamp at time zone 'Europe/London')::date;
  v_deal record;
  v_count int := 0;
  v_packages text[] := '{}';
  v_deal_packages text[];
begin
  if auth.role() is distinct from 'service_role'
     and not public.has_cms_permission('deals.manage')
     and not public.is_admin() then
    raise exception 'forbidden';
  end if;

  for v_deal in
    with events as (
      select d.id as deal_id, r.event_date
      from public.deals d
      join public.races r on r.id = d.race_id
      where d.stage in ('draft', 'sourcing', 'proposal')
        and coalesce(d.enquiry_stage, 'new') not in ('expired', 'not_interested')
      union
      select d.id, r.event_date
      from public.deals d
      join public.deal_line_items li on li.deal_id = d.id
      join public.packages p on p.id = li.package_id
      join public.races r on r.id = p.race_id
      where d.stage in ('draft', 'sourcing', 'proposal')
        and coalesce(d.enquiry_stage, 'new') not in ('expired', 'not_interested')
    ),
    ready as (
      select events.deal_id
      from events
      group by events.deal_id
      having bool_or(events.event_date is not null)
         and bool_and(events.event_date is null or events.event_date < v_today)
    )
    select d.id, d.enquiry_stage, d.stage
    from public.deals d
    join ready on ready.deal_id = d.id
    order by d.id
    for update of d
  loop
    begin
      if v_deal.stage not in ('draft', 'sourcing', 'proposal') then
        continue;
      end if;
      if coalesce(v_deal.enquiry_stage, 'new') in ('expired', 'not_interested') then
        continue;
      end if;

      select coalesce(array_agg(distinct ir.package_id), '{}')
      into v_deal_packages
      from public.inventory_reservations ir
      where ir.deal_id = v_deal.id
        and ir.status = 'active';

      begin
        perform public.admin_release_deal_reservations(
          v_deal.id,
          'expired',
          'Reservation released because the enquiry expired'
        );
      exception when others then
        raise warning 'expire_past_event_enquiries reservation release failed for %: %', v_deal.id, sqlerrm;
      end;

      if v_deal_packages is not null then
        v_packages := v_packages || v_deal_packages;
      end if;

      update public.deals
      set enquiry_stage = 'expired',
          next_action = 'No further action',
          next_action_due_at = null,
          updated_at = timezone('utc', now())
      where id = v_deal.id;

      update public.marketing_outreach_enrollments
      set status = 'stopped',
          stop_reason = 'expired',
          stopped_at = timezone('utc', now()),
          next_stage_due_at = null,
          updated_at = timezone('utc', now())
      where deal_id = v_deal.id
        and status = 'active';

      insert into public.deal_activities (
        deal_id, actor_profile_id, action, summary, metadata
      ) values (
        v_deal.id,
        auth.uid(),
        'enquiry_stage_changed',
        'Enquiry moved to Expired because every event on it has taken place',
        jsonb_build_object(
          'previous_enquiry_stage', v_deal.enquiry_stage,
          'enquiry_stage', 'expired',
          'previous_stage', v_deal.stage,
          'stage', v_deal.stage
        )
      );

      v_count := v_count + 1;
    exception when others then
      raise warning 'expire_past_event_enquiries failed for %: %', v_deal.id, sqlerrm;
    end;
  end loop;

  return jsonb_build_object(
    'deals', v_count,
    'packages', to_jsonb(coalesce(v_packages, '{}'::text[]))
  );
end;
$$;

comment on function public.expire_past_event_enquiries() is
  'Moves enquiry-pipeline deals to enquiry_stage expired when every dated event is before today in Europe/London, clears next_action_due_at, and leaves a future event on its current stage.';
