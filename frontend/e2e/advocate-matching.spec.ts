import { expect, test, type Page, type Route } from "@playwright/test";

// A fake microphone, so voice mode can start (Chromium).
test.use({
  launchOptions: { args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] },
  permissions: ["microphone"],
});

const CITIZEN_USER = {
  user_id: "00000000-0000-4000-8000-000000000011",
  email: "citizen@legalos.in",
  full_name: "Citizen User",
  roles: ["citizen"],
  permissions: ["research:read", "search:read", "case:read", "document:read", "document:write"],
};

function mockAccessToken() {
  const payload = Buffer.from(
    JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 60 * 60 }),
  ).toString("base64url");
  return `eyJhbGciOiJub25lIn0.${payload}.x`;
}

async function loginCitizen(page: Page, lang: "en" | "hi" = "en") {
  await page.addInitScript(
    ({ user, accessToken, lang }) => {
      // Start clean once per test; a reload keeps the conversation.
      if (!sessionStorage.getItem("e2e.started")) {
        sessionStorage.setItem("e2e.started", "1");
        localStorage.removeItem("legalos.meravakil.conversations");
        localStorage.removeItem("legalos.meravakil.active-id");
        localStorage.removeItem("legalos.saarthi.booked-proposals");
      }
      localStorage.setItem("legalos.saarthi.disclaimer.dismissed", "1");
      localStorage.setItem("legalos.access_token", accessToken);
      localStorage.setItem("legalos.refresh_token", "mock-refresh");
      localStorage.setItem("legalos.user", JSON.stringify(user));
      localStorage.setItem("legalos.ui.locale", lang);
    },
    { user: CITIZEN_USER, accessToken: mockAccessToken(), lang },
  );
}

const MEHTA = {
  id: "lw-1",
  slug: "r-mehta",
  full_name: "R. Mehta",
  bar_council_id: "P/1234/2015",
  practice_areas: ["Property"],
  jurisdictions: ["District & sessions courts"],
  city: "Gurugram",
  location_state: "Haryana",
  languages: ["Hindi", "English"],
  years_experience: 9,
  hourly_rate: 1500,
  is_verified: true,
  photo_url: null,
  bio: "",
  location_match: "city",
  reasons: [
    { kind: "area", value: "Property", level: "exact" },
    { kind: "location", value: "Gurugram", level: "city" },
    { kind: "court", value: "District & sessions courts" },
    { kind: "language", value: "Hindi" },
  ],
  reasons_text: "handles Property; office in Gurugram; appears in District & sessions courts; speaks Hindi",
};

const KAPOOR = {
  ...MEHTA,
  id: "lw-2",
  slug: "a-kapoor",
  full_name: "A. Kapoor",
  city: "Mumbai",
  location_state: "Maharashtra",
  hourly_rate: 2500,
  location_match: "other",
  reasons: [
    { kind: "area", value: "Property", level: "exact" },
    { kind: "location", value: "Mumbai", level: "other" },
  ],
};

const CASE = {
  practice_area: "Property",
  sub_issue: "deposit not returned",
  state: "Haryana",
  city: "Gurugram",
  forum: null,
  language: "Hindi",
  urgency: null,
};

const PROPOSAL = {
  lawyer_id: "lw-1",
  lawyer_name: "R. Mehta",
  date: "2099-01-15",
  time_slot: "11:00 AM",
  matter_summary: "Landlord has not returned my security deposit of two months' rent.",
  citizen_name: "Citizen User",
  fee: 1500,
  first_free: true,
  amount_due: 0,
};

function researchDone(answer: string, specialist: Record<string, unknown>) {
  return {
    query: "",
    intent: "qa",
    jurisdiction: { country: "IN", level: "national", confidence: 1 },
    answer,
    sources: [],
    web_sources: [],
    web_images: [],
    suggestions: [],
    citations: [],
    confidence: { retrieval_strength: 0.8, source_agreement: 0.8, coverage: 0.8, overall: 0.8 },
    trace: [],
    specialist_payload: specialist,
    disclaimer: "Informational only.",
  };
}

async function mockServices(page: Page, specialist: Record<string, unknown>) {
  const calls: { match?: Record<string, unknown>; booking?: Record<string, unknown> } = {};
  // Nothing real is reachable: anything not mocked below fails fast.
  await page.route(/\/(api\/v1|svc)\//, (route) => route.fulfill({ status: 404, json: { detail: "not mocked" } }));
  const answer = "Here are advocates who handle deposit disputes in Gurugram.";
  const stream = async (route: Route) => {
    await route.fulfill({
      status: 200,
      headers: { "Content-Type": "text/event-stream" },
      body: [
        `event: token\ndata: ${JSON.stringify({ text: answer })}\n\n`,
        `event: done\ndata: ${JSON.stringify(researchDone(answer, specialist))}\n\n`,
      ].join(""),
    });
  };
  await page.route("**/api/v1/research/stream", stream);
  // Conversations are saved to the server; keep them in memory so a reload brings them back.
  const conversations = new Map<string, unknown>();
  await page.route("**/api/v1/conversations", async (route) => {
    if (route.request().method() === "POST") {
      const conv = route.request().postDataJSON() as { id: string };
      conversations.set(conv.id, conv);
      return route.fulfill({ json: conv });
    }
    return route.fulfill({ json: [...conversations.values()] });
  });
  await page.route("**/api/v1/lawyers/match", async (route) => {
    calls.match = route.request().postDataJSON();
    await route.fulfill({
      json: {
        case: { ...CASE, state: "Maharashtra", city: "Pune" },
        scope: "other",
        advocates: [KAPOOR],
      },
    });
  });
  await page.route("**/api/v1/appointments/quote**", (route) =>
    route.fulfill({ json: { lawyer_id: "lw-1", lawyer_name: "R. Mehta", fee: 1500, first_free: true, amount_due: 0 } }),
  );
  await page.route("**/api/v1/appointments", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    calls.booking = route.request().postDataJSON();
    await route.fulfill({ json: { id: "apt-1", status: "confirmed", lawyer_id: "lw-1" } });
  });
  return calls;
}

async function ask(page: Page, question: string) {
  await page.goto("/mera-vakil");
  const input = page.getByRole("textbox").first();
  await input.fill(question);
  await input.press("Enter");
}

test.describe("Advocates matched from the conversation", () => {
  test("shows facts and reasons — never a score or a recommendation", async ({ page }) => {
    await loginCitizen(page);
    await mockServices(page, { lawyers: [MEHTA], case: CASE, match_scope: "city" });
    await ask(page, "My landlord in Gurugram won't return my deposit");

    const card = page.getByRole("region", { name: "Advocates who handle cases like yours" });
    await expect(card).toBeVisible();
    await expect(card).toContainText("Matched for:");
    await expect(card).toContainText("Property · Gurugram, Haryana · Hindi");
    await expect(card).toContainText("Office in Gurugram");
    await expect(card).toContainText("Appears in District & sessions courts");
    await expect(card).toContainText("₹1,500 per consultation");
    await expect(card).toContainText("doesn't rank or endorse advocates");
    await expect(card).not.toContainText(/recommended|best match|% match|rating/i);
    await expect(page.getByText(/AI recommended|Recommended counsel/i)).toHaveCount(0);
  });

  test("Change refreshes the advocates for the new details", async ({ page }) => {
    await loginCitizen(page);
    const calls = await mockServices(page, { lawyers: [MEHTA], case: CASE, match_scope: "city" });
    await ask(page, "My landlord won't return my deposit");

    const card = page.getByRole("region", { name: "Advocates who handle cases like yours" });
    await card.getByRole("button", { name: "Change" }).click();
    const form = page.getByRole("form", { name: "Change the details" });
    await form.getByLabel("State").selectOption("Maharashtra");
    await form.getByLabel("City or district").fill("Pune");
    await form.getByRole("button", { name: "Show advocates" }).click();

    await expect(card).toContainText("A. Kapoor");
    await expect(card).toContainText("Nobody in Pune, Maharashtra handles this yet");
    await expect(card).toContainText("Not in your area — practises in Mumbai");
    await expect(card).not.toContainText("R. Mehta");
    expect(calls.match).toMatchObject({
      case: { practice_area: "Property", state: "Maharashtra", city: "Pune", language: "Hindi" },
    });
  });

  test("when nobody fits, points to free legal aid and keeps Change", async ({ page }) => {
    await loginCitizen(page);
    await mockServices(page, { lawyers: [], case: CASE, match_scope: "none" });
    await ask(page, "My landlord won't return my deposit");

    const card = page.getByRole("region", { name: "Advocates who handle cases like yours" });
    await expect(card).toContainText("No verified advocate here handles this yet");
    await expect(card).toContainText("15100");
    await expect(card.getByRole("button", { name: "Change" })).toBeVisible();
    await expect(card.getByRole("button", { name: "Book" })).toHaveCount(0);
    await expect(card).not.toContainText("Shown because their details match");
    await expect(card.getByRole("link", { name: "Browse all advocates" })).toBeVisible();
  });

  test("the booking card books only when the client taps Confirm", async ({ page }) => {
    await loginCitizen(page);
    const calls = await mockServices(page, {
      lawyers: [MEHTA],
      case: CASE,
      match_scope: "city",
      booking_proposal: PROPOSAL,
    });
    await ask(page, "Book R. Mehta for Thursday morning");

    const proposal = page.getByRole("region", { name: "Check and confirm your booking" });
    await expect(proposal).toContainText("R. Mehta");
    await expect(proposal).toContainText("11:00 AM");
    await expect(proposal).toContainText("Free — your first consultation");
    await expect(proposal).toContainText("Nothing is booked or charged until you tap Confirm.");
    expect(calls.booking).toBeUndefined();

    await proposal.getByRole("button", { name: "Confirm & book" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Booked — R. Mehta" })).toBeVisible();
    expect(calls.booking).toMatchObject({
      lawyer_id: "lw-1",
      date: "2099-01-15",
      time_slot: "11:00 AM",
      source: "ai_match",
    });

    // Coming back to the conversation never offers Confirm again.
    await page.reload();
    await expect(page.getByRole("status").filter({ hasText: "Booked — R. Mehta" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Confirm & book" })).toHaveCount(0);
  });

  test("Change on the booking card opens the booking form with the details and the fee", async ({ page }) => {
    await loginCitizen(page);
    await mockServices(page, { booking_proposal: PROPOSAL });
    await ask(page, "Book R. Mehta for Thursday morning");

    const proposal = page.getByRole("region", { name: "Check and confirm your booking" });
    await proposal.getByRole("button", { name: "Change" }).click();
    const dialog = page.getByRole("dialog", { name: "Book consultation" });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("R. Mehta");
    await dialog.getByRole("button", { name: "Continue" }).click();
    await expect(dialog.getByRole("textbox").last()).toHaveValue(/security deposit/);
    await dialog.getByRole("button", { name: "Continue" }).click();
    await expect(dialog).toContainText("11:00 AM");
    await expect(dialog).toContainText("Free — your first consultation");
  });

  test("Hindi", async ({ page }) => {
    await loginCitizen(page, "hi");
    await mockServices(page, { lawyers: [MEHTA], case: CASE, match_scope: "city", booking_proposal: PROPOSAL });
    await ask(page, "मकान मालिक डिपॉज़िट नहीं लौटा रहा");

    const card = page.getByRole("region", { name: "आपके जैसे मामलों पर काम करने वाले अधिवक्ता" });
    await expect(card).toContainText("प्रॉपर्टी और किराया · Gurugram, Haryana · हिंदी");
    await expect(card).toContainText("ऑफ़िस Gurugram में");
    await expect(card).toContainText("₹1,500 प्रति परामर्श");
    await expect(page.getByRole("region", { name: "अपनी बुकिंग जांचें और पुष्टि करें" })).toContainText(
      "मुफ़्त — आपका पहला परामर्श",
    );
  });
});

test.describe("Voice mode", () => {
  test("shows the advocates and the booking card above voice mode, then keeps them in the chat", async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== "chromium", "fake microphone is Chromium-only");
    await loginCitizen(page);
    const calls = await mockServices(page, {});
    await page.routeWebSocket(/\/research\/voice\/live/, (ws) => {
      ws.onMessage((message) => {
        if (typeof message !== "string" || !message.includes('"context"')) return;
        ws.send(JSON.stringify({ type: "state", value: "listening" }));
        ws.send(JSON.stringify({ type: "transcript", role: "user", text: "My landlord kept my deposit" }));
        ws.send(JSON.stringify({ type: "transcript", role: "assistant", text: "I've put the details on screen." }));
        ws.send(JSON.stringify({ type: "advocate_matches", case: CASE, scope: "city", advocates: [MEHTA] }));
        ws.send(JSON.stringify({ type: "booking_proposal", proposal: PROPOSAL }));
      });
      ws.send(JSON.stringify({ type: "ready" }));
    });

    await page.goto("/mera-vakil");
    await page.getByRole("button", { name: "Start voice mode" }).first().click();
    const voice = page.getByRole("dialog", { name: "Voice mode" });
    await expect(voice).toBeVisible();

    const proposal = voice.getByRole("region", { name: "Check and confirm your booking" });
    await expect(proposal).toContainText("Free — your first consultation");
    await expect(voice).toContainText("R. Mehta");
    await expect(voice).toContainText("Handles Property");
    expect(calls.booking).toBeUndefined();

    // Escape closes the booking card first, not voice mode.
    await page.keyboard.press("Escape");
    await expect(proposal).toHaveCount(0);
    await expect(voice).toBeVisible();

    // Booking from an advocate chip opens the booking form above voice mode.
    await voice.getByRole("button", { name: /R\. Mehta/ }).click();
    const dialog = page.getByRole("dialog", { name: "Book consultation" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Continue" }).click();
    await expect(dialog.getByRole("textbox").last()).toBeVisible();
    // Escape closes the booking form, and voice mode stays open.
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(voice).toBeVisible();

    await page.getByRole("button", { name: "End voice session" }).click();
    await expect(voice).toHaveCount(0);
    const card = page.getByRole("region", { name: "Advocates who handle cases like yours" });
    await expect(card).toContainText("Property · Gurugram, Haryana · Hindi");
  });
});

test.describe("Keyboard", () => {
  test("Change and Confirm work from the keyboard alone", async ({ page }) => {
    await loginCitizen(page);
    const calls = await mockServices(page, {
      lawyers: [MEHTA],
      case: CASE,
      match_scope: "city",
      booking_proposal: PROPOSAL,
    });
    await ask(page, "My landlord won't return my deposit");

    const card = page.getByRole("region", { name: "Advocates who handle cases like yours" });
    await card.getByRole("button", { name: "Change" }).focus();
    await page.keyboard.press("Enter");
    const form = page.getByRole("form", { name: "Change the details" });
    await form.getByLabel("City or district").focus();
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.type("Pune");
    await page.keyboard.press("Enter"); // submits the form
    await expect(card).toContainText("A. Kapoor");

    const proposal = page.getByRole("region", { name: "Check and confirm your booking" });
    await proposal.getByRole("button", { name: "Confirm & book" }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("status").filter({ hasText: "Booked — R. Mehta" })).toBeVisible();
    expect(calls.booking).toMatchObject({ lawyer_id: "lw-1", source: "ai_match" });
  });
});

test.describe("Voice mode booking", () => {
  test("a booking confirmed in voice mode shows as booked in the chat", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "fake microphone is Chromium-only");
    await loginCitizen(page);
    const calls = await mockServices(page, {});
    await page.routeWebSocket(/\/research\/voice\/live/, (ws) => {
      ws.onMessage((message) => {
        if (typeof message !== "string" || !message.includes('"context"')) return;
        ws.send(JSON.stringify({ type: "state", value: "listening" }));
        ws.send(JSON.stringify({ type: "transcript", role: "user", text: "Book R. Mehta on Thursday" }));
        ws.send(JSON.stringify({ type: "transcript", role: "assistant", text: "Tap Confirm to book." }));
        ws.send(JSON.stringify({ type: "booking_proposal", proposal: PROPOSAL }));
      });
      ws.send(JSON.stringify({ type: "ready" }));
    });

    await page.goto("/mera-vakil");
    await page.getByRole("button", { name: "Start voice mode" }).first().click();
    const voice = page.getByRole("dialog", { name: "Voice mode" });
    await voice.getByRole("button", { name: "Confirm & book" }).click();
    await expect(voice.getByRole("status").filter({ hasText: "Booked — R. Mehta" })).toBeVisible();
    expect(calls.booking).toMatchObject({ lawyer_id: "lw-1", source: "ai_match" });

    await page.getByRole("button", { name: "Exit voice mode" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Booked — R. Mehta" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Confirm & book" })).toHaveCount(0);
  });
});
