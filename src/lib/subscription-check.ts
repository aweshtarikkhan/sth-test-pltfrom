import { supabase } from '@/integrations/supabase/client';

export interface SubscriptionCheckResult {
  isExpired: boolean;
  message?: string;
  plan?: string;
  expiryDate?: string | null;
}

/**
 * Checks if the given organization's subscription has expired.
 * If expired, all employee access to the attendance portal is revoked.
 */
export async function checkOrgSubscriptionStatus(orgId: string): Promise<SubscriptionCheckResult> {
  if (!orgId) {
    return { isExpired: false };
  }

  try {
    // 1. Fetch organization subscription details
    const { data: orgData, error: orgErr } = await supabase
      .from('organizations')
      .select('id, name, subscription_plan, subscription_interval, subscription_end_date')
      .eq('id', orgId)
      .maybeSingle();

    if (orgErr) {
      console.warn('Failed to query organization for subscription check:', orgErr);
    }

    // 2. Fetch latest subscription record from subscriptions table (if accessible)
    let latestSub: any = null;
    try {
      const { data: subData } = await supabase
        .from('subscriptions')
        .select('id, status, current_period_end, plans(name)')
        .eq('org_id', orgId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      latestSub = subData;
    } catch {
      // Subscriptions table might have stricter RLS, fallback to organizations
    }

    const now = Date.now();
    const orgEndDate = orgData?.subscription_end_date ? new Date(orgData.subscription_end_date).getTime() : null;
    const subEndDate = latestSub?.current_period_end ? new Date(latestSub.current_period_end).getTime() : null;

    // Check if there is an active renewed subscription in subscriptions table
    if (latestSub && ['active', 'trial', 'courtesy'].includes(latestSub.status)) {
      if (!subEndDate || subEndDate > now) {
        // Active and not expired
        return { isExpired: false, plan: (latestSub.plans as any)?.name };
      }
    }

    // Check if subscription has expired
    let expired = false;

    // A. Check if organization subscription_end_date has passed
    if (orgEndDate && !isNaN(orgEndDate) && orgEndDate < now) {
      expired = true;
    }

    // B. Check if subscriptions table status is explicitly 'expired'
    if (latestSub && (latestSub.status === 'expired' || (subEndDate && subEndDate < now))) {
      expired = true;
    }

    if (expired) {
      return {
        isExpired: true,
        message: "Your organization's subscription has expired. Please contact your administrator to renew the plan.",
        plan: (latestSub?.plans as any)?.name || orgData?.subscription_plan,
        expiryDate: latestSub?.current_period_end || orgData?.subscription_end_date,
      };
    }

    return { isExpired: false };
  } catch (err) {
    console.error('Error checking organization subscription status:', err);
    return { isExpired: false };
  }
}
