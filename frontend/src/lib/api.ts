import { CACHED_PUBLIC_ACTIONS, CACHED_PUBLIC_PARAM_ACTIONS } from "@/lib/publicCache";
import { isSessionExpiredError, SESSION_EXPIRED_EVENT } from "@/lib/sessionExpiry";
import type {
  Announcement,
  AuditLogEntry,
  BhogSponsor,
  BhogSponsorLookup,
  Block,
  BugReport,
  CancelResult,
  CommunityDinnerPublicCount,
  CommunityDinnerRegistration,
  CounterSheetScan,
  ConfigEntry,
  CreateDonationResult,
  DinnerDashboard,
  DinnerRegisterResult,
  DinnerSubmitReferenceResult,
  DinnerToken,
  DonationSummary,
  EnabledModules,
  EntitlementRow,
  EventRecord,
  EventRegistration,
  Expense,
  ExpenseSettlement,
  ExtractReferenceResult,
  FeedbackReport,
  FestivalInfo,
  FutureCost,
  Guest,
  MyDinnerToken,
  PublicStats,
  RedeemResult,
  ReportExport,
  ResidentLookup,
  ResidentPinStatus,
  SubmitReferenceResult,
  Transaction,
  Volunteer,
  VolunteerDashboard,
  VolunteerRegistration,
  VolunteerRoster,
  FlatChild,
  FlatKidsRow,
} from "./types";

export class ApiClientError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

function apiUrl() {
  const url = process.env.NEXT_PUBLIC_API_URL;
  if (!url) {
    throw new ApiClientError(
      "NEXT_PUBLIC_API_URL is not set — copy frontend/.env.example to .env.local and fill it in.",
      500
    );
  }
  return url;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Params = Record<string, any>;

function unwrap<T>(json: unknown): T {
  const res = json as { ok: boolean; data?: T; error?: string; status?: number };
  if (!res.ok) {
    const message = res.error || "Request failed";
    const status = res.status || 500;
    // An organiser whose Google sign-in has lapsed: tell the sign-in provider,
    // so it shows the sign-in screen instead of failing on every page.
    if (typeof window !== "undefined" && isSessionExpiredError(message, status)) {
      window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
    }
    throw new ApiClientError(message, status);
  }
  return res.data as T;
}

/** Apps Script Web Apps occasionally serve an HTML page (a timeout,
 *  a quota limit, an auth interstitial) instead of the script's actual
 *  JSON response — reading as text first and parsing ourselves lets us
 *  surface one friendly message for that case, instead of a raw
 *  "Unexpected token '<'" (or Safari's differently-worded equivalent)
 *  parse error leaking straight to the screen. */
async function parseJsonResponse<T>(res: Response): Promise<T> {
  const text = await res.text();
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new ApiClientError("Something went wrong — please try again in a moment.", 502);
  }
  return unwrap<T>(json);
}

/** Shares one in-flight request across simultaneous identical GETs —
 *  e.g. the announcements ticker (rendered on every page, in the root
 *  layout) and a page's own `announcements.list()` call both firing on
 *  the same load previously meant two separate Apps Script executions
 *  for the same read. Keyed by the full request URL, cleared once the
 *  request settles, so it only collapses truly-concurrent calls — a
 *  later page visit still fetches fresh data, never stale. */
const inFlightGets = new Map<string, Promise<unknown>>();

/** Resident pages read these public, parameterless numbers through the CDN
 *  cache (see /api/public). Volunteer pages go straight to the backend so
 *  what an admin has just changed shows immediately. */
function usesCdnCache(action: string, params: Params): boolean {
  const paramName = CACHED_PUBLIC_PARAM_ACTIONS[action];
  const keys = Object.keys(params);
  const plain = CACHED_PUBLIC_ACTIONS.has(action) && keys.length === 0;
  // A fixed-parameter read is cached only when that parameter is the whole query.
  const withParam = paramName !== undefined && keys.length === 1 && keys[0] === paramName;
  if (!plain && !withParam) return false;
  if (typeof window === "undefined") return false;
  return !window.location.pathname.startsWith("/volunteer");
}

/** Apps Script can hang (cold start, quota, a broken deploy). Without a
 *  limit the screen would sit on "Checking sign-in…" forever, so give up
 *  after a while and show a message the person can act on. */
const REQUEST_TIMEOUT_MS = 30_000;

async function fetchWithTimeout(input: string, init: RequestInit = {}, timeoutMs = REQUEST_TIMEOUT_MS): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } catch (e) {
    if (controller.signal.aborted) {
      throw new ApiClientError("The server is taking too long to answer. Please refresh and try again.", 504);
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

async function apiGet<T>(action: string, params: Params = {}): Promise<T> {
  if (usesCdnCache(action, params)) {
    const extra = Object.entries(params)
      .map(([k, v]) => `&${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
      .join("");
    const cachedKey = `/api/public?action=${encodeURIComponent(action)}${extra}`;
    const existing = inFlightGets.get(cachedKey);
    if (existing) return existing as Promise<T>;
    const promise = (async () => {
      try {
        return await parseJsonResponse<T>(await fetch(cachedKey));
      } finally {
        inFlightGets.delete(cachedKey);
      }
    })();
    inFlightGets.set(cachedKey, promise);
    return promise;
  }

  const url = new URL(apiUrl());
  url.searchParams.set("action", action);
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
  });
  const key = url.toString();
  const existing = inFlightGets.get(key);
  if (existing) return existing as Promise<T>;

  const promise = (async () => {
    try {
      const res = await fetchWithTimeout(key);
      return await parseJsonResponse<T>(res);
    } finally {
      inFlightGets.delete(key);
    }
  })();
  inFlightGets.set(key, promise);
  return promise;
}

/** `retries` re-sends the request after a timeout. Only for saves that are safe
 *  to repeat (the same answer replaces itself), never for ones that add a row
 *  each time. `timeoutMs` gives a slow save longer than the default. */
async function apiPost<T>(
  action: string,
  body: Params = {},
  { timeoutMs = REQUEST_TIMEOUT_MS, retries = 0 }: { timeoutMs?: number; retries?: number } = {}
): Promise<T> {
  const url = new URL(apiUrl());
  url.searchParams.set("action", action);
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetchWithTimeout(
        url.toString(),
        {
          method: "POST",
          // text/plain avoids a CORS preflight (OPTIONS), which Apps Script Web
          // Apps don't handle. The body is still JSON — the backend parses it
          // regardless of the declared content type.
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify(body),
        },
        timeoutMs
      );
      return await parseJsonResponse<T>(res);
    } catch (e) {
      const timedOut = e instanceof ApiClientError && e.status === 504;
      if (!timedOut || attempt >= retries) throw e;
    }
  }
}

export const api = {
  festival: {
    get: () => apiGet<FestivalInfo>("festival.get"),
  },
  blocks: {
    list: () => apiGet<Block[]>("blocks.list"),
  },
  events: {
    list: () => apiGet<EventRecord[]>("events.list"),
    register: (payload: {
      eventId: string;
      participantName: string;
      participantAge?: string;
      block: string;
      flatNumber: string;
      mobile: string;
      parentName?: string;
      parentMobile?: string;
      subCategory?: string;
      song?: string;
      songMimeType?: string;
      comments?: string;
      /** Lets the server recognise the same sign-up arriving twice. */
      requestId?: string;
    }) =>
      // Waits longer and tries once more, which is safe because the same
      // requestId is recognised by the server and answered, not stored twice.
      apiPost<EventRegistration>("events.register", payload, { timeoutMs: 60_000, retries: 1 }),
    updateSong: (registrationId: string, mobile: string, song: string, songMimeType: string) =>
      apiPost<{ registrationId: string; songUrl: string }>("events.registrations.updateSong", {
        registrationId,
        mobile,
        song,
        songMimeType,
      }),
    flatSet: (payload: {
      eventId: string;
      block: string;
      flatNumber: string;
      participating: boolean;
      kids: number;
      /** Only for events that ask for each child's details. */
      children?: FlatChild[];
      mobile?: string;
    }) =>
      apiPost<{ eventId: string; block: string; flatNumber: string; participating: boolean; kids: number }>(
        "events.flat.set",
        payload,
        // Answering again for the same flat replaces the answer, so a slow
        // save can safely be given longer and tried once more.
        { timeoutMs: 60_000, retries: 1 }
      ),
    /** `fresh` skips the shared cache, so a flat that has just answered sees itself in the list. */
    flatList: (eventId: string, fresh = false) =>
      apiGet<{
        participating: { block: string; flat_number: string }[];
        notParticipating: number;
        /** Absent on a backend that predates the kids count. */
        kidsTotal?: number;
        kidsFlats?: number;
      }>("events.flat.list", fresh ? { eventId, fresh: Date.now() } : { eventId }),
    rsvp: (eventId: string, response: "YES" | "NO", requestId?: string) =>
      apiPost<{ eventId: string; rsvpYes: number; rsvpNo: number }>(
        "events.rsvp",
        { eventId, response, requestId },
        { timeoutMs: 60_000, retries: 1 }
      ),
  },
  stats: {
    public: () => apiGet<PublicStats>("stats.public"),
  },
  announcements: {
    list: () => apiGet<Announcement[]>("announcements.list"),
  },
  guests: {
    list: () => apiGet<Guest[]>("guests.list"),
  },
  bugs: {
    report: (payload: {
      description: string;
      screenshot?: string;
      mimeType?: string;
      reporterName?: string;
      reporterMobile?: string;
      pageUrl?: string;
    }) => apiPost<BugReport>("bugs.report", payload),
  },
  feedback: {
    submit: (payload: { message: string; reporterName?: string; reporterMobile?: string; pageUrl?: string }) =>
      apiPost<FeedbackReport>("feedback.submit", payload),
    listPublished: () => apiGet<FeedbackReport[]>("feedback.listPublished"),
  },
  payments: {
    extractReference: (image: string, mimeType: string) =>
      apiPost<ExtractReferenceResult>("payments.extractReference", { image, mimeType }),
  },
  donations: {
    create: (payload: { name: string; mobile: string; email?: string; block: string; flatNumber: string; amount: number }) =>
      apiPost<CreateDonationResult>("donations.create", payload),
    createHundi: (payload: { amount: number }) => apiPost<CreateDonationResult>("donations.createHundi", payload),
    submitReference: (transactionId: string, reference: string, screenshot?: string, mimeType?: string) =>
      apiPost<SubmitReferenceResult>("donations.submitReference", { transactionId, reference, screenshot, mimeType }),
    cancel: (transactionId: string) => apiPost<CancelResult>("donations.cancel", { transactionId }),
    get: (transactionId: string) => apiGet<DonationSummary>("donations.get", { transactionId }),
    mine: (mobile: string) => apiGet<DonationSummary[]>("donations.mine", { mobile }),
  },
  registrations: {
    mine: (mobile: string) => apiGet<EventRegistration[]>("registrations.mine", { mobile }),
    addPaymentRef: (registrationId: string, mobile: string, reference: string) =>
      apiPost<{ registrationId: string; alreadyVerified: boolean }>("registrations.paymentRef", {
        registrationId,
        mobile,
        reference,
      }),
  },
  dinner: {
    register: (payload: {
      eventId: string;
      name: string;
      mobile: string;
      email?: string;
      block: string;
      flatNumber: string;
      adults: number;
      children: number;
    }) => apiPost<DinnerRegisterResult>("dinner.register", payload),
    submitReference: (entitlementId: string, reference: string, screenshot?: string, mimeType?: string) =>
      apiPost<DinnerSubmitReferenceResult>("dinner.submitReference", { entitlementId, reference, screenshot, mimeType }),
    cancel: (entitlementId: string) => apiPost<CancelResult>("dinner.cancel", { entitlementId }),
    token: (tokenId: string) => apiGet<DinnerToken>("dinner.token", { tokenId }),
    mine: (mobile: string) => apiGet<MyDinnerToken[]>("dinner.mine", { mobile }),
  },
  volunteers: {
    register: (payload: {
      name: string;
      mobile: string;
      email?: string;
      block: string;
      flatNumber: string;
      areas: string[];
      availability?: string;
    }) => apiPost<VolunteerRegistration>("volunteers.register", payload),
    mine: (mobile: string) => apiGet<VolunteerRegistration[]>("volunteers.mine", { mobile }),
  },
  expenses: {
    mine: (mobile: string) => apiGet<Expense[]>("expenses.mine", { mobile }),
  },
  residents: {
    lookup: (mobile: string) => apiGet<ResidentLookup | null>("residents.lookup", { mobile }),
    pinStatus: (mobile: string) => apiGet<ResidentPinStatus>("residents.pinStatus", { mobile }),
    setPin: (mobile: string, pin: string, block: string, flatNumber: string) =>
      apiPost<{ mobile: string }>("residents.setPin", { mobile, pin, block, flatNumber }),
    verifyPin: (mobile: string, pin: string) =>
      apiPost<{ mobile: string; verified: boolean }>("residents.verifyPin", { mobile, pin }),
  },
  communityDinner: {
    register: (payload: {
      residentName: string;
      mobile: string;
      block: string;
      flatNumber: string;
      adults: number;
      children: number;
      guestAdults?: number;
      guestChildren?: number;
    }) => apiPost<CommunityDinnerRegistration>("communityDinner.register", payload),
    submitPayment: (registrationId: string, reference: string, screenshot: string, mimeType: string) =>
      apiPost<{ registrationId: string; status: string }>("communityDinner.submitPayment", {
        registrationId,
        reference,
        screenshot,
        mimeType,
      }),
    cancel: (registrationId: string) =>
      apiPost<{ registrationId: string; status: string }>("communityDinner.cancel", { registrationId }),
    mine: (mobile: string) => apiGet<CommunityDinnerRegistration | null>("communityDinner.mine", { mobile }),
    publicCount: () => apiGet<CommunityDinnerPublicCount>("communityDinner.publicCount"),
  },
  volunteer: {
    authCheck: (idToken: string) => apiGet<Volunteer>("auth.check", { idToken }),
    dashboard: (idToken: string) => apiGet<VolunteerDashboard>("volunteer.dashboard", { idToken }),
    systemHealth: (idToken: string) =>
      apiGet<{ version: string; actions: string[] }>("volunteer.system.health", { idToken }),
    // Dedupes by transaction_id defensively — a duplicate row in the
    // Transactions sheet (e.g. from a manual edit) would otherwise
    // double-count into totals and break React's list keys everywhere
    // this feeds. Doesn't fix the underlying sheet, just the app's view.
    transactions: async (idToken: string) => {
      const rows = await apiGet<Transaction[]>("volunteer.transactions", { idToken });
      const seen = new Set<string>();
      return rows.filter((t) => {
        if (seen.has(t.transaction_id)) return false;
        seen.add(t.transaction_id);
        return true;
      });
    },
    verifyPayment: (idToken: string, transactionId: string, notes?: string) =>
      apiPost<{ transactionId: string; status: string; receiptUrl: string }>("volunteer.payment.verify", {
        idToken,
        transactionId,
        notes,
      }),
    rejectPayment: (idToken: string, transactionId: string, notes?: string) =>
      apiPost<{ transactionId: string; status: string }>("volunteer.payment.reject", {
        idToken,
        transactionId,
        notes,
      }),
    setFestivalWrappedUp: (idToken: string, wrapped: boolean) =>
      apiPost<{ wrappedUp: boolean }>("volunteer.festival.setWrappedUp", { idToken, wrapped }),
    setDonationsOpen: (idToken: string, open: boolean) =>
      apiPost<{ open: boolean }>("volunteer.donations.setOpen", { idToken, open }),
    recordSponsorship: (
      idToken: string,
      payload: {
        name: string;
        mobile?: string;
        amount: number;
        reference: string;
        notes?: string;
        screenshot?: string;
        mimeType?: string;
      }
    ) => apiPost<{ transactionId: string; status: string }>("volunteer.sponsorships.record", { idToken, ...payload }),
    attachPaymentScreenshot: (idToken: string, transactionId: string, screenshot: string, mimeType: string) =>
      apiPost<{ transactionId: string; screenshotUrl: string }>("volunteer.payment.attachScreenshot", {
        idToken,
        transactionId,
        screenshot,
        mimeType,
      }),
    createEvent: (
      idToken: string,
      payload: {
        name: string;
        description?: string;
        date: string;
        moreDates?: string[];
        startTime: string;
        endTime?: string;
        location: string;
        category: string;
        ageGroup?: string;
        capacity?: number;
        fee?: number;
        status?: string;
        tokenCode?: string;
        subCategories?: string[];
        whatsappIntro?: string;
        optinQuestion?: string;
        optinKidsQuestion?: string;
        optinKidDetails?: boolean;
        optinTips?: string;
        unlisted?: boolean;
        lookPrimary?: string;
        lookAccent?: string;
        lookDecor?: string;
        lookImage?: string;
        bannerTitle?: string;
        bannerHeadline?: string;
        bannerLine?: string;
        feedbackChips?: string;
      }
    ) => apiPost<EventRecord>("volunteer.events.create", { idToken, ...payload }),
    updateEvent: (
      idToken: string,
      eventId: string,
      payload: {
        name: string;
        description?: string;
        date: string;
        moreDates?: string[];
        startTime: string;
        endTime?: string;
        location: string;
        category: string;
        ageGroup?: string;
        capacity?: number;
        fee?: number;
        subCategories?: string[];
        whatsappIntro?: string;
        optinQuestion?: string;
        optinKidsQuestion?: string;
        optinKidDetails?: boolean;
        optinTips?: string;
        unlisted?: boolean;
        lookPrimary?: string;
        lookAccent?: string;
        lookDecor?: string;
        lookImage?: string;
        bannerTitle?: string;
        bannerHeadline?: string;
        bannerLine?: string;
        feedbackChips?: string;
      }
    ) => apiPost<EventRecord>("volunteer.events.update", { idToken, eventId, ...payload }),
    updateEventStatus: (idToken: string, eventId: string, status: string) =>
      apiPost<{ eventId: string; status: string }>("volunteer.events.updateStatus", { idToken, eventId, status }),
    eventRegistrations: (idToken: string, eventId: string) =>
      apiGet<EventRegistration[]>("volunteer.events.registrations", { idToken, eventId }),
    pendingRegistrations: (idToken: string) =>
      apiGet<EventRegistration[]>("volunteer.events.registrations.pending", { idToken }),
    flatKids: (idToken: string, eventId: string) =>
      apiGet<FlatKidsRow[]>("volunteer.events.flat.kids", { idToken, eventId }),
    allRegistrations: (idToken: string) =>
      apiGet<EventRegistration[]>("volunteer.events.registrations.all", { idToken }),
    approveRegistration: (idToken: string, registrationId: string) =>
      apiPost<EventRegistration>("volunteer.events.registrations.approve", { idToken, registrationId }),
    recordStallPayment: (idToken: string, registrationId: string, reference: string, amount?: number) =>
      apiPost<EventRegistration>("volunteer.events.registrations.recordPayment", {
        idToken,
        registrationId,
        reference,
        amount,
      }),
    updateStallDetails: (
      idToken: string,
      registrationId: string,
      details: {
        stallType: string;
        idea: string;
        kids: number;
        tables: number;
        chairs: number;
        power: boolean;
        powerDetails: string;
        other: string;
        fee?: number;
      }
    ) => apiPost<EventRegistration>("volunteer.events.registrations.stall", { idToken, registrationId, ...details }),
    rejectRegistration: (idToken: string, registrationId: string, reason?: string) =>
      apiPost<EventRegistration>("volunteer.events.registrations.reject", { idToken, registrationId, reason }),
    checkIn: (idToken: string, registrationId: string) =>
      apiPost<{ registrationId: string; alreadyCheckedIn: boolean; checkedInAt: string }>(
        "volunteer.events.checkin",
        { idToken, registrationId }
      ),
    dinnerDashboard: (idToken: string, eventId: string) =>
      apiGet<DinnerDashboard>("volunteer.dinner.dashboard", { idToken, eventId }),
    dinnerRedeem: (idToken: string, tokenId: string, quantity: number, counterId?: string) =>
      apiPost<RedeemResult>("volunteer.dinner.redeem", { idToken, tokenId, quantity, counterId }),
    dinnerWalkin: (
      idToken: string,
      payload: { eventId: string; block: string; flatNumber: string; meals: number }
    ) => apiPost<{ entitlementId: string; tokenId: string }>("volunteer.dinner.walkin", { idToken, ...payload }),
    dinnerPayments: (idToken: string) => apiGet<EntitlementRow[]>("volunteer.dinner.payments", { idToken }),
    approveDinnerPayment: (idToken: string, entitlementId: string) =>
      apiPost<{ entitlementId: string; tokenId: string; status: string }>("volunteer.dinner.payment.approve", {
        idToken,
        entitlementId,
      }),
    rejectDinnerPayment: (idToken: string, entitlementId: string, notes?: string) =>
      apiPost<{ entitlementId: string; status: string }>("volunteer.dinner.payment.reject", {
        idToken,
        entitlementId,
        notes,
      }),
    volunteersList: (idToken: string) => apiGet<VolunteerRoster>("volunteer.volunteers.list", { idToken }),
    activateVolunteer: (idToken: string, volunteerId: string) =>
      apiPost<{ volunteerId: string; status: string }>("volunteer.volunteers.activate", { idToken, volunteerId }),
    approveVolunteerArea: (idToken: string, volunteerId: string, area: string) =>
      apiPost<{ volunteerId: string; area: string; approvedAreas: string[]; status: string; guidelines: string }>(
        "volunteer.volunteers.approveArea",
        { idToken, volunteerId, area }
      ),
    declineVolunteerArea: (idToken: string, volunteerId: string, area: string) =>
      apiPost<{ volunteerId: string; area: string; remainingAreas: string[] }>(
        "volunteer.volunteers.declineArea",
        { idToken, volunteerId, area }
      ),
    createGuest: (
      idToken: string,
      payload: { name: string; title?: string; sortOrder?: number; photoImage?: string; mimeType?: string }
    ) => apiPost<Guest>("volunteer.guests.create", { idToken, ...payload }),
    updateGuest: (
      idToken: string,
      guestId: string,
      payload: { name?: string; title?: string; sortOrder?: number; photoImage?: string; mimeType?: string }
    ) => apiPost<Guest>("volunteer.guests.update", { idToken, guestId, ...payload }),
    deleteGuest: (idToken: string, guestId: string) =>
      apiPost<{ guestId: string }>("volunteer.guests.delete", { idToken, guestId }),
    createAnnouncement: (
      idToken: string,
      payload: { title: string; message: string; expiresAt?: string; relatedEventId?: string }
    ) => apiPost<Announcement>("volunteer.announcements.create", { idToken, ...payload }),
    updateAnnouncement: (
      idToken: string,
      announcementId: string,
      payload: { title: string; message: string; expiresAt?: string }
    ) =>
      apiPost<{ announcementId: string; title: string; message: string; expiresAt: string }>(
        "volunteer.announcements.update",
        { idToken, announcementId, ...payload }
      ),
    deactivateAnnouncement: (idToken: string, announcementId: string) =>
      apiPost<{ announcementId: string; active: boolean }>("volunteer.announcements.deactivate", {
        idToken,
        announcementId,
      }),
    exportReport: (idToken: string, reportKey: string) =>
      apiGet<ReportExport>("volunteer.reports.export", { idToken, reportKey }),
    listConfig: (idToken: string) => apiGet<ConfigEntry[]>("volunteer.config.list", { idToken }),
    updateConfig: (idToken: string, updates: Record<string, string>) =>
      apiPost<ConfigEntry[]>("volunteer.config.update", { idToken, updates }),
    listModules: (idToken: string) => apiGet<EnabledModules>("volunteer.modules.list", { idToken }),
    updateModules: (idToken: string, updates: Partial<EnabledModules>) =>
      apiPost<EnabledModules>("volunteer.modules.update", { idToken, updates }),
    /** The full-width picture on the Home page. Sending no picture removes it. */
    uploadHomeImage: (idToken: string, image: string, mimeType: string) =>
      apiPost<{ homeImageUrl: string }>("volunteer.branding.uploadHomeImage", { idToken, image, mimeType }, { timeoutMs: 60_000 }),
    /** A picture for an event, already fitted to the share card by the browser. */
    uploadEventImage: (idToken: string, image: string, mimeType: string) =>
      apiPost<{ url: string }>("volunteer.events.uploadImage", { idToken, image, mimeType }, { timeoutMs: 60_000 }),
    uploadHeroImage: (idToken: string, image: string, mimeType: string) =>
      apiPost<{ heroImageUrl: string }>("volunteer.branding.uploadHeroImage", { idToken, image, mimeType }),
    runBackup: (idToken: string) =>
      apiPost<{ name: string; url: string; created: boolean }>("volunteer.backup.run", { idToken }),
    auditLog: (idToken: string) => apiGet<AuditLogEntry[]>("volunteer.auditLog.list", { idToken }),
    archiveAuditLog: (idToken: string) =>
      apiPost<{ archivedCount: number; remainingCount: number }>("volunteer.auditLog.archive", { idToken }),
    archivedAuditLog: (idToken: string) => apiGet<AuditLogEntry[]>("volunteer.auditLog.archived", { idToken }),
    bugsList: (idToken: string) => apiGet<BugReport[]>("volunteer.bugs.list", { idToken }),
    updateBugStatus: (idToken: string, bugId: string, status: "OPEN" | "IN_PROGRESS" | "CLOSED") =>
      apiPost<{ bugId: string; status: string }>("volunteer.bugs.updateStatus", { idToken, bugId, status }),
    feedbackList: (idToken: string) => apiGet<FeedbackReport[]>("volunteer.feedback.list", { idToken }),
    updateFeedbackStatus: (idToken: string, feedbackId: string, status: "PENDING" | "PUBLISHED" | "DECLINED") =>
      apiPost<{ feedbackId: string; status: string }>("volunteer.feedback.updateStatus", {
        idToken,
        feedbackId,
        status,
      }),
    communityDinnerList: (idToken: string) =>
      apiGet<CommunityDinnerRegistration[]>("volunteer.communityDinner.list", { idToken }),
    communityDinnerPayments: (idToken: string) =>
      apiGet<CommunityDinnerRegistration[]>("volunteer.communityDinner.payments", { idToken }),
    addCommunityDinnerRegistration: (
      idToken: string,
      payload: {
        residentName: string;
        mobile: string;
        block: string;
        flatNumber: string;
        adults: number;
        children: number;
        guestAdults: number;
        guestChildren: number;
        reference?: string;
        screenshot?: string;
        mimeType?: string;
      }
    ) => apiPost<CommunityDinnerRegistration>("volunteer.communityDinner.add", { idToken, ...payload }),
    adminCancelCommunityDinnerRegistration: (idToken: string, registrationId: string, reason: string) =>
      apiPost<{ registrationId: string; status: string }>("volunteer.communityDinner.adminCancel", {
        idToken,
        registrationId,
        reason,
      }),
    getCommunityDinnerTally: (idToken: string) =>
      apiGet<{ counters: Record<string, number>; updatedBy: string; updatedAt: string }>(
        "volunteer.communityDinner.tally.get",
        { idToken }
      ),
    saveCommunityDinnerTally: (idToken: string, counters: Record<number, number>) =>
      apiPost<{ counters: Record<string, number>; updatedBy: string; updatedAt: string }>(
        "volunteer.communityDinner.tally.save",
        { idToken, counters }
      ),
    saveCommunityDinnerCounters: (idToken: string, map: Record<string, number>) =>
      apiPost<Record<string, number>>("volunteer.communityDinner.counters.save", { idToken, map }),
    uploadCounterSheetScan: (
      idToken: string,
      payload: { counter: number; image: string; mimeType: string; notes?: string }
    ) => apiPost<CounterSheetScan>("volunteer.communityDinner.sheetScans.upload", { idToken, ...payload }),
    listCounterSheetScans: (idToken: string) =>
      apiGet<CounterSheetScan[]>("volunteer.communityDinner.sheetScans.list", { idToken }),
    setCommunityDinnerRegistrationOpen: (idToken: string, open: boolean) =>
      apiPost<{ open: boolean }>("volunteer.communityDinner.setOpen", { idToken, open }),
    attachCommunityDinnerScreenshot: (idToken: string, registrationId: string, screenshot: string, mimeType: string) =>
      apiPost<{ registrationId: string; screenshotUrl: string }>("volunteer.communityDinner.attachScreenshot", {
        idToken,
        registrationId,
        screenshot,
        mimeType,
      }),
    approveCommunityDinnerPayment: (idToken: string, registrationId: string) =>
      apiPost<{ registrationId: string; status: string }>("volunteer.communityDinner.payment.approve", {
        idToken,
        registrationId,
      }),
    rejectCommunityDinnerPayment: (idToken: string, registrationId: string, notes?: string) =>
      apiPost<{ registrationId: string; status: string }>("volunteer.communityDinner.payment.reject", {
        idToken,
        registrationId,
        notes,
      }),
    editCommunityDinnerRegistration: (
      idToken: string,
      registrationId: string,
      fields: Partial<{
        resident_name: string;
        mobile: string;
        block: string;
        flat_number: string;
        adults: number;
        children: number;
        guest_adults: number;
        guest_children: number;
        status: string;
        admin_notes: string;
      }>
    ) => apiPost<CommunityDinnerRegistration>("volunteer.communityDinner.edit", { idToken, registrationId, ...fields }),
    lookupBhogSponsorDonations: (idToken: string, mobile: string) =>
      apiGet<BhogSponsorLookup>("volunteer.bhogSponsors.lookupDonations", { idToken, mobile }),
    recordBhogSponsor: (
      idToken: string,
      payload: { mobile: string; residentName: string; transactionIds?: string[]; amount: number; bhogDate: string }
    ) => apiPost<BhogSponsor>("volunteer.bhogSponsors.record", { idToken, ...payload }),
    bhogSponsorsList: (idToken: string) => apiGet<BhogSponsor[]>("volunteer.bhogSponsors.list", { idToken }),
    recordFutureCost: (
      idToken: string,
      payload: { date: string; amount: number; purpose: string; vendorChecked: boolean }
    ) => apiPost<FutureCost>("volunteer.futureCosts.record", { idToken, ...payload }),
    moveFutureCost: (idToken: string, estimateId: string) =>
      apiPost<{ estimateId: string; expenseId: string }>("volunteer.futureCosts.move", { idToken, estimateId }),
    discardFutureCost: (idToken: string, estimateId: string, reason: string) =>
      apiPost<{ estimateId: string; status: string }>("volunteer.futureCosts.discard", { idToken, estimateId, reason }),
    returnFutureCostDraft: (idToken: string, estimateId: string) =>
      apiPost<{ estimateId: string; status: string }>("volunteer.futureCosts.returnDraft", { idToken, estimateId }),
    setFutureCostsClosed: (idToken: string, closed: boolean) =>
      apiPost<{ closed: boolean }>("volunteer.futureCosts.setClosed", { idToken, closed }),
    deleteExpense: (idToken: string, expenseId: string, reason: string) =>
      apiPost<{ expenseId: string; status: string }>("volunteer.expenses.delete", { idToken, expenseId, reason }),
    attachExpenseReceipt: (idToken: string, expenseId: string, screenshot: string, mimeType: string) =>
      apiPost<{ expenseId: string; receiptUrl: string }>("volunteer.expenses.attachReceipt", {
        idToken,
        expenseId,
        screenshot,
        mimeType,
      }),
    updateDraftExpense: (
      idToken: string,
      expenseId: string,
      payload: {
        date: string;
        amount: number;
        purpose: string;
        spenderName?: string;
        spenderMobile?: string;
        upiId?: string;
        screenshot?: string;
        mimeType?: string;
      }
    ) => apiPost<unknown>("volunteer.expenses.updateDraft", { idToken, expenseId, ...payload }),
    submitDraftExpense: (idToken: string, expenseId: string) =>
      apiPost<{ expenseId: string; status: string }>("volunteer.expenses.submitDraft", { idToken, expenseId }),
    updateFutureCost: (
      idToken: string,
      estimateId: string,
      payload: { date: string; amount: number; purpose: string; vendorChecked: boolean }
    ) => apiPost<FutureCost>("volunteer.futureCosts.update", { idToken, estimateId, ...payload }),
    futureCostsList: (idToken: string) => apiGet<FutureCost[]>("volunteer.futureCosts.list", { idToken }),
    adminSetResidentPin: (idToken: string, mobile: string, pin: string) =>
      apiPost<{ mobile: string }>("volunteer.residents.setPin", { idToken, mobile, pin }),
    recordExpense: (
      idToken: string,
      payload: {
        date: string;
        amount: number;
        purpose: string;
        screenshot?: string;
        mimeType?: string;
        spenderName?: string;
        spenderMobile: string;
        upiId?: string;
      }
    ) => apiPost<Expense>("volunteer.expenses.record", { idToken, ...payload }),
    expensesList: (idToken: string) => apiGet<Expense[]>("volunteer.expenses.list", { idToken }),
    approveExpense: (idToken: string, expenseId: string) =>
      apiPost<{ expenseId: string; status: string }>("volunteer.expenses.approve", { idToken, expenseId }),
    rejectExpense: (idToken: string, expenseId: string, notes?: string) =>
      apiPost<{ expenseId: string; status: string }>("volunteer.expenses.reject", { idToken, expenseId, notes }),
    expensesSettlementSummary: (idToken: string) =>
      apiGet<ExpenseSettlement[]>("volunteer.expenses.settlementSummary", { idToken }),
    settleSpenderExpenses: (idToken: string, spenderMobile: string) =>
      apiPost<{ spenderMobile: string; settledCount: number; settledTotal: number }>(
        "volunteer.expenses.settle",
        { idToken, spenderMobile }
      ),
  },
};
