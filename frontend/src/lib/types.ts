/**
 * Shapes mirror exactly what the Apps Script backend returns. Some
 * endpoints return raw Sheet rows (snake_case, whatever the sheet's header
 * row says) and some return hand-built response objects (camelCase) — see
 * backend/README.md's API surface table. Kept as-is rather than
 * normalized here so this file stays an honest mirror of the backend.
 */

/** The Namma Habba module registry (backend/Modules.js) — which
 *  toggleable feature areas this festival deployment has turned on.
 *  Guests has no module built yet (always false today), kept here so the
 *  nav/settings UI already knows its name once it exists. */
export type ModuleKey =
  | "donations"
  | "sponsorships"
  | "events"
  | "meal"
  | "guests"
  | "volunteers"
  | "expenses";

export type EnabledModules = Record<ModuleKey, boolean>;

export type FestivalInfo = {
  festival_name: string;
  dates: string;
  venue: string;
  donation_goal: string;
  minimum_donation: string;
  maximum_donation: string;
  contact: string;
  upi_vpa: string;
  upi_payee_name: string;
  admin_whatsapp_number: string;
  community_dinner_counter_map: string;
  donations_open: string;
  festival_wrapped_up: string;
  future_costs_closed: string;
  community_name: string;
  modules: EnabledModules;
  tagline: string;
  hero_image_url: string;
  /** A full-width picture on the Home page (a calendar, a poster). Blank means none. */
  home_image_url?: string;
  meal_pricing_mode: string;
  meal_adult_price: string;
  meal_child_price: string;
  /** Absent on a backend that predates the key; empty when the festival has no album. */
  photo_album_url?: string;
  /** Sign-off line on the closing/wrap-up screens. Absent on a backend that predates the key. */
  closing_message?: string;
  theme_primary: string;
  theme_accent: string;
  /** Absent on a backend that predates the keys; empty when the festival has no theme banner. */
  theme_banner?: string;
  theme_banner_label?: string;
  /** Wrap-up page for festivals without donations: closing line, one highlight per line, and a poster image. */
  wrapup_message?: string;
  wrapup_days?: string;
  /** What the festival calls its meal; absent/empty means "Community Dinner". */
  meal_name?: string;
  /** Free-text day/time/place line for the meal, e.g. "Sunday 1 Nov, 8:30 AM · Central courtyard". */
  meal_when?: string;
  /** YYYY-MM-DD, inclusive; registration closes itself after this day. */
  meal_registration_deadline?: string;
  wrapup_highlights?: string;
  wrapup_image_url?: string;
  volunteer_areas: { label: string; note: string | null }[];
};

export type Block = {
  block_id: string;
  block_name: string;
  active: string;
};

export type EventRecord = {
  event_id: string;
  name: string;
  description: string;
  date: string;
  /** Extra days a multi-day event also runs on, comma-separated YYYY-MM-DD (see eventDays in date.ts). */
  more_dates?: string;
  start_time: string;
  end_time: string;
  location: string;
  category: string;
  age_group: string;
  capacity: number | string;
  registration_required: string;
  registration_deadline: string;
  fee: number | string;
  status: "DRAFT" | "OPEN" | "FULL" | "CLOSED" | "CANCELLED" | "COMPLETED";
  contact_volunteer: string;
  token_code: string;
  sub_categories?: string;
  rsvp_yes?: number | string;
  rsvp_no?: number | string;
  whatsapp_intro?: string;
  /** Flat Opt-in only: the organiser's own wording. Blank means neutral defaults (flatOptInCopy.ts). */
  optin_question?: string;
  optin_kids_question?: string;
  /** "TRUE" when each child's name, age and gender is asked instead of a count. */
  optin_kid_details?: string | boolean;
  /** One tip per line, printed on the route sheet. */
  optin_tips?: string;
  /** "TRUE"/true when the event is hidden from lists and reachable only by its direct link. */
  unlisted?: string | boolean;
  /** The event's own look, all optional (blank = the festival's look): link-card colours (#rrggbb),
   *  decoration ("balloons" | "pumpkin") and a ready-made share picture (a /path or https link). */
  look_primary?: string;
  look_accent?: string;
  look_decor?: string;
  look_image?: string;
  /** The coloured banner at the top of the event page. */
  banner_title?: string;
  banner_headline?: string;
  banner_line?: string;
  /** Choices on the after-event feedback form, comma-separated. */
  feedback_chips?: string;
};

export type PublicStats = {
  totalCollected: number;
  donationCount: number;
  families: number;
  goal: number;
  byBlock: { block: string; amount: number }[];
  totalExpenses: number;
  futureCosts: number;
  donationsOpen: boolean;
  wrappedUp: boolean;
};

export type Guest = {
  guest_id: string;
  name: string;
  title: string;
  photo_url: string;
  sort_order: number;
  created_at: string;
};

export type Announcement = {
  announcement_id: string;
  title: string;
  message: string;
  published_at: string;
  expires_at: string;
  active: string;
  related_event_id: string;
};

export type CreateDonationResult = {
  transactionId: string;
  amount: number;
  currency: string;
};

export type SubmitReferenceResult = {
  transactionId: string;
  status: string;
};

export type CancelResult = {
  transactionId: string;
  status: string;
};

export type DonationSummary = {
  transactionId: string;
  amount: number;
  status: string;
  createdAt: string;
  receiptUrl: string;
};

export type EventRegistration = {
  registration_id: string;
  event_id: string;
  resident_id: string;
  participant_name: string;
  participant_age: string;
  block: string;
  flat_number: string;
  mobile: string;
  parent_name: string;
  parent_mobile: string;
  sub_category?: string;
  song_url?: string;
  comments?: string;
  status: string;
  reviewed_by?: string;
  reviewed_at?: string;
  rejection_reason?: string;
  check_in_at: string;
  created_at: string;
};

export type DinnerRegisterResult =
  | { entitlementId: string; tokenId: string; paymentRequired: false }
  | { entitlementId: string; paymentRequired: true; amount: number; currency: string };

export type DinnerSubmitReferenceResult = {
  entitlementId: string;
  status: string;
};

export type ExtractReferenceResult = {
  guess: string;
  rawText: string;
};

export type DinnerToken = {
  tokenId: string;
  flatNumber: string;
  block: string;
  allocated: number;
  served: number;
  remaining: number;
  status: string;
};

/** Raw Entitlements sheet row, as returned by listDinnerPaymentsForReview. */
export type EntitlementRow = {
  entitlement_id: string;
  event_id: string;
  resident_id: string;
  token_id: string;
  allocated_quantity: number;
  redeemed_quantity: number;
  remaining_quantity: number;
  source: string;
  status: string;
  block: string;
  flat_number: string;
  created_at: string;
  payment_screenshot_url?: string;
};

export type MyDinnerToken = {
  entitlementId: string;
  tokenId: string;
  eventId: string;
  allocated: number;
  served: number;
  remaining: number;
  status: string;
};

export type VolunteerRegistration = {
  volunteer_id: string;
  resident_id: string;
  name: string;
  mobile: string;
  block: string;
  flat_number: string;
  areas: string;
  availability: string;
  status: string;
  approved_areas?: string;
  created_at: string;
};

export type ApiErrorPayload = {
  ok: false;
  error: string;
  status: number;
};

// --- Volunteer-side ---

export type Volunteer = {
  email: string;
  name: string;
  permissions: string[];
  isSuperAdmin: boolean;
};

export type Transaction = {
  transaction_id: string;
  resident_id: string;
  created_at: string;
  resident_name: string;
  block: string;
  flat_number: string;
  mobile: string;
  email: string;
  amount: number;
  currency: string;
  payment_provider: string;
  payment_order_id: string;
  payment_id: string;
  payment_reference: string;
  status: string;
  verified_at: string;
  receipt_id: string;
  receipt_url: string;
  source: string;
  admin_notes: string;
  updated_at: string;
  payment_screenshot_url?: string;
};

export type VolunteerDashboard = {
  collected: number | null;
  donationCount: number | null;
  mealsRegistered: number;
  mealsServed: number;
  volunteerCount: number;
  alerts: string[];
  festivalSummary: {
    income: number;
    expenses: number;
    balance: number;
    futureCosts: number;
    projectedBalance: number;
  };
};

export type CounterSheetScan = {
  scan_id: string;
  counter: number;
  file_url: string;
  notes: string;
  uploaded_by: string;
  uploaded_at: string;
};

export type FutureCostExpense = {
  expense_id: string;
  status: string;
  amount: number;
  purpose: string;
  date?: string;
  spender_name?: string;
  spender_mobile?: string;
  upi_id?: string;
  screenshot_url?: string;
};

export type FutureCost = {
  estimate_id: string;
  date: string;
  amount: number;
  purpose: string;
  vendor_checked: boolean;
  recorded_by: string;
  created_at: string;
  status: "OPEN" | "MOVED" | "DISCARDED";
  expense_id?: string;
  closed_note?: string;
  expense?: FutureCostExpense;
};

export type Expense = {
  expense_id: string;
  date: string;
  amount: number;
  purpose: string;
  screenshot_url: string;
  spender_name: string;
  spender_mobile: string;
  upi_id: string;
  status: string;
  admin_notes?: string;
  recorded_by: string;
  created_at: string;
  payment_status: "UNPAID" | "PAID";
  paid_at: string;
};

export type ExpenseSettlement = {
  spenderMobile: string;
  spenderName: string;
  upiId: string;
  total: number;
  count: number;
};

export type VolunteerRosterArea = { area: string; filled: number; required: number };

export type VolunteerRoster = {
  registered: number;
  required: number;
  byArea: VolunteerRosterArea[];
  volunteers: VolunteerRegistration[];
};

export type DinnerDashboard = {
  eventId: string;
  capacity: number;
  allocated: number;
  served: number;
  remaining: number;
  advance: number;
  walkIns: number;
  utilization: number;
};

export type RedeemResult = {
  tokenId: string;
  redeemed: number;
  remaining: number;
  status: string;
};

export type ReportExport = { filename: string; csv: string };

export type ConfigEntry = { key: string; value: string };

export type AuditLogEntry = {
  timestamp: string;
  volunteer_id: string;
  action: string;
  entity: string;
  entity_id: string;
  old_value: string;
  new_value: string;
};

export type BugReport = {
  bug_id: string;
  description: string;
  screenshot_url: string;
  status: "OPEN" | "IN_PROGRESS" | "CLOSED";
  reporter_name: string;
  reporter_mobile: string;
  page_url: string;
  reported_at: string;
  updated_at: string;
};

export type FeedbackReport = {
  feedback_id: string;
  message: string;
  reporter_name: string;
  reporter_mobile: string;
  page_url: string;
  status: "PENDING" | "PUBLISHED" | "DECLINED";
  reviewed_by: string;
  reviewed_at: string;
  created_at: string;
  updated_at: string;
};

export type ResidentLookup = {
  name: string;
  block: string;
  flatNumber: string;
};

export type ResidentPinStatus = {
  hasAccount: boolean;
  hasPin: boolean;
};

export type BhogSponsorLookup = {
  name: string;
  donations: DonationSummary[];
};

export type BhogSponsor = {
  sponsor_id: string;
  mobile: string;
  resident_name: string;
  transaction_id: string;
  amount: number;
  bhog_date: string;
  recorded_by: string;
  created_at: string;
};

export type CommunityDinnerPublicCount = {
  registered: number;
  open: boolean;
  counters: Record<string, number>;
  lateCounter: number;
  wrappedUp: boolean;
};

export type CommunityDinnerRegistration = {
  registration_id: string;
  resident_name: string;
  mobile: string;
  block: string;
  flat_number: string;
  adults: number;
  children: number;
  guest_adults: number;
  guest_children: number;
  guest_amount: number;
  payment_reference: string;
  payment_screenshot_url: string;
  status: "CONFIRMED" | "PAYMENT_PENDING" | "MANUAL_REVIEW" | "REJECTED" | "CANCELLED";
  reviewed_by: string;
  reviewed_at: string;
  admin_notes: string;
  counter_override: number | "";
  counter?: number | null;
  created_at: string;
  updated_at: string;
};

/** A child listed by a flat for a Flat Opt-in event that asks for details. */
export type FlatChild = { name: string; age: number; gender: "Boy" | "Girl" | "Other" };

/** One flat's children and contact number, for organisers only. */
export type FlatKidsRow = { block: string; flat_number: string; mobile: string; children: FlatChild[] };
